-- Esaalat payment integration. Additive only; preserves all existing payment history.
alter table public.payment_transactions
  add column if not exists esaalat_intent_id uuid,
  add column if not exists esaalat_order_id uuid,
  add column if not exists esaalat_payment_code text,
  add column if not exists receipt_number text,
  add column if not exists verified_at timestamptz,
  add column if not exists esaalat_wallet_id uuid,
  add column if not exists esaalat_provider text;

-- The initial schema names this inline provider CHECK constraint
-- payment_transactions_provider_check. Replace only that constraint.
alter table public.payment_transactions
  drop constraint if exists payment_transactions_provider_check;

alter table public.payment_transactions
  add constraint payment_transactions_provider_check
  check (provider in ('jeeb', 'alkuraimi', 'jawali', 'one_cash', 'floosak', 'manual', 'esaalat'));

create unique index if not exists payment_transactions_esaalat_intent_unique
  on public.payment_transactions(esaalat_intent_id)
  where esaalat_intent_id is not null;

create unique index if not exists payment_transactions_receipt_number_unique
  on public.payment_transactions(receipt_number)
  where receipt_number is not null;

create index if not exists payment_transactions_payer_created_idx
  on public.payment_transactions(payer_id, created_at desc);

comment on column public.payment_transactions.esaalat_intent_id is
  'Esaalat payment intent identifier; set only by trusted Edge Functions.';
comment on column public.payment_transactions.receipt_number is
  'Unique receipt number issued after verified payment only.';


-- The existing payment guard originally required an administrator ID for every
-- verified payment and made provider_reference immutable. Esaalat verification is
-- server-authenticated, so service_role may verify without impersonating a profile
-- and may attach the provider reference during the one-way verification transition.
create or replace function public.validate_payment_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  unlock_request record;
  verified_total numeric(12,2);
  is_service_role boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending'
       or new.verified_by is not null
       or new.verified_at is not null then
      raise exception 'New payment transactions must start as pending and unverified';
    end if;

    if new.purpose = 'registration' then
      if new.amount_yer <> 200 or new.contact_unlock_id is not null then
        raise exception 'Registration payment must be exactly 200 YER and cannot reference a contact unlock';
      end if;
    elsif new.purpose = 'contact_unlock' then
      if new.contact_unlock_id is null then
        raise exception 'Contact unlock payment requires a contact_unlock_id';
      end if;
      if new.amount_yer not in (200, 400) then
        raise exception 'Contact unlock payment must be 200 or 400 YER';
      end if;

      select id, requester_id, target_user_id, status
        into unlock_request
      from public.contact_unlocks
      where id = new.contact_unlock_id
      for update;

      if not found then
        raise exception 'Contact unlock request does not exist';
      end if;
      if unlock_request.status <> 'locked' then
        raise exception 'Contact unlock request is not awaiting payment';
      end if;
      if new.payer_id not in (unlock_request.requester_id, unlock_request.target_user_id) then
        raise exception 'Payer must be a participant in the contact unlock request';
      end if;

      select coalesce(sum(amount_yer), 0)
        into verified_total
      from public.payment_transactions
      where contact_unlock_id = new.contact_unlock_id
        and purpose = 'contact_unlock'
        and status = 'verified';

      if verified_total + new.amount_yer > 400 then
        raise exception 'Contact unlock payments cannot exceed 400 YER';
      end if;
    else
      raise exception 'Unsupported payment purpose';
    end if;
    return new;
  end if;

  if not is_service_role and not public.is_admin() then
    raise exception 'Only trusted payment reviewers may update payment transactions';
  end if;

  if new.payer_id is distinct from old.payer_id
     or new.purpose is distinct from old.purpose
     or new.amount_yer is distinct from old.amount_yer
     or new.provider is distinct from old.provider
     or new.receipt_path is distinct from old.receipt_path
     or new.contact_unlock_id is distinct from old.contact_unlock_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Payment details cannot be changed after submission';
  end if;

  if new.provider_reference is distinct from old.provider_reference then
    if not (
      is_service_role
      and old.provider_reference is null
      and new.provider_reference is not null
      and old.status in ('pending', 'under_review')
      and new.status = 'verified'
    ) then
      raise exception 'Provider reference may only be attached during trusted verification';
    end if;
  end if;

  if new.status = 'verified' then
    if new.verified_at is null then
      raise exception 'Verified payments require verified_at';
    end if;
    if not is_service_role and new.verified_by is null then
      raise exception 'Administrator-verified payments require verified_by';
    end if;
    if not is_service_role and new.verified_by <> auth.uid() then
      raise exception 'verified_by must be the current administrator';
    end if;

    if new.purpose = 'contact_unlock' then
      select id
        into unlock_request
      from public.contact_unlocks
      where id = new.contact_unlock_id
      for update;

      if not found then
        raise exception 'Contact unlock request does not exist';
      end if;

      select coalesce(sum(amount_yer), 0)
        into verified_total
      from public.payment_transactions
      where contact_unlock_id = new.contact_unlock_id
        and purpose = 'contact_unlock'
        and status = 'verified'
        and id <> new.id;

      if verified_total + new.amount_yer > 400 then
        raise exception 'Verified contact unlock payments cannot exceed 400 YER';
      end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- Finalize payment and its contact-payment flag in one transaction.
-- Only the service role may invoke this function from the verified webhook.
create or replace function public.finalize_esaalat_payment(
  p_payment_id uuid,
  p_provider_reference text,
  p_receipt_number text,
  p_verified_at timestamptz
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payment_transactions%rowtype;
begin
  update public.payment_transactions
  set status = 'verified',
      provider_reference = p_provider_reference,
      receipt_number = p_receipt_number,
      verified_at = p_verified_at,
      updated_at = p_verified_at,
      review_note = null
  where id = p_payment_id
    and status in ('pending', 'under_review')
  returning * into v_payment;

  if not found then
    return false;
  end if;

  if v_payment.purpose = 'contact_unlock' then
    if v_payment.contact_unlock_id is null then
      raise exception 'Contact unlock payment has no request id';
    end if;

    if exists (
      select 1 from public.contact_unlocks
      where id = v_payment.contact_unlock_id
        and requester_id = v_payment.payer_id
    ) then
      update public.contact_unlocks
      set requester_paid = true, updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    elsif exists (
      select 1 from public.contact_unlocks
      where id = v_payment.contact_unlock_id
        and target_user_id = v_payment.payer_id
    ) then
      update public.contact_unlocks
      set target_paid = true, updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    else
      raise exception 'Payment payer is not a participant in the contact request';
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.finalize_esaalat_payment(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.finalize_esaalat_payment(uuid, text, text, timestamptz) to service_role;


-- A single 400 YER payment may cover both participants; two 200 YER
-- payments continue to set only the paying participant's flag each.
create or replace function public.finalize_esaalat_payment(
  p_payment_id uuid,
  p_provider_reference text,
  p_receipt_number text,
  p_verified_at timestamptz
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payment_transactions%rowtype;
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
begin
  update public.payment_transactions
  set status = 'verified',
      provider_reference = p_provider_reference,
      receipt_number = p_receipt_number,
      verified_at = p_verified_at,
      updated_at = p_verified_at,
      review_note = null
  where id = p_payment_id
    and status in ('pending', 'under_review')
  returning * into v_payment;

  if not found then
    return false;
  end if;

  if v_payment.purpose = 'contact_unlock' then
    if v_payment.contact_unlock_id is null then
      raise exception 'Contact unlock payment has no request id';
    end if;

    if v_payment.amount_yer = 400 then
      update public.contact_unlocks
      set requester_paid = true,
          target_paid = true,
          updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    elsif exists (
      select 1 from public.contact_unlocks
      where id = v_payment.contact_unlock_id
        and requester_id = v_payment.payer_id
    ) then
      update public.contact_unlocks
      set requester_paid = true, updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    elsif exists (
      select 1 from public.contact_unlocks
      where id = v_payment.contact_unlock_id
        and target_user_id = v_payment.payer_id
    ) then
      update public.contact_unlocks
      set target_paid = true, updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    else
      raise exception 'Payment payer is not a participant in the contact request';
    end if;
  end if;

  if v_payment.purpose = 'contact_unlock' then
    select * into v_unlock
    from public.contact_unlocks
    where id = v_payment.contact_unlock_id
    for update;

    if v_unlock.requester_paid and v_unlock.target_paid
       and v_unlock.requester_approved and v_unlock.target_approved then
      insert into public.conversations(contact_unlock_id, word_limit, is_open)
        values (v_unlock.id, 1000, true)
        on conflict (contact_unlock_id) do update set is_open = true
        returning id into v_conversation_id;

      insert into public.conversation_members(conversation_id, user_id)
        values (v_conversation_id, v_unlock.requester_id),
               (v_conversation_id, v_unlock.target_user_id)
        on conflict (conversation_id, user_id) do nothing;

      update public.contact_unlocks
        set status = 'available', updated_at = p_verified_at
        where id = v_unlock.id;
    end if;
  end if;

  return true;
end;
$$;

revoke all on function public.finalize_esaalat_payment(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.finalize_esaalat_payment(uuid, text, text, timestamptz) to service_role;
