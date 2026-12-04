-- Esaalat payment integration. Additive only; preserves all existing payment history.
alter table public.payment_transactions
  add column if not exists esaalat_intent_id uuid,
  add column if not exists esaalat_order_id uuid,
  add column if not exists esaalat_payment_code text,
  add column if not exists receipt_number text,
  add column if not exists verified_at timestamptz,
  add column if not exists esaalat_wallet_id uuid,
  add column if not exists esaalat_provider text;

-- Replace whichever existing CHECK constraint actually governs provider.
do $provider_check$
declare
  provider_check record;
begin
  for provider_check in
    select conname
    from pg_constraint
    where conrelid = 'public.payment_transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%provider%'
  loop
    execute format('alter table public.payment_transactions drop constraint %I', provider_check.conname);
  end loop;
end;
$provider_check$;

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
