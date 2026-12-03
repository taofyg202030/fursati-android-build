-- Payment integrity hardening for Fursati.
-- Apply after 20261203210000_security_and_business_rules.sql.
-- This migration preserves existing payment rows and adds validation for new writes.

create or replace function public.validate_payment_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  unlock_request record;
  verified_total numeric(12,2);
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

  -- Only trusted service-role code or an administrator may update payment records.
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'Only trusted payment reviewers may update payment transactions';
  end if;

  -- Financial identity and submitted evidence are immutable after creation.
  if new.payer_id is distinct from old.payer_id
     or new.purpose is distinct from old.purpose
     or new.amount_yer is distinct from old.amount_yer
     or new.provider is distinct from old.provider
     or new.provider_reference is distinct from old.provider_reference
     or new.receipt_path is distinct from old.receipt_path
     or new.contact_unlock_id is distinct from old.contact_unlock_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Payment details cannot be changed after submission';
  end if;

  if new.status = 'verified' then
    if new.verified_by is null or new.verified_at is null then
      raise exception 'Verified payments require verified_by and verified_at';
    end if;

    if coalesce(auth.role(), '') <> 'service_role' and new.verified_by <> auth.uid() then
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

drop trigger if exists validate_payment_transaction_before_write
  on public.payment_transactions;

create trigger validate_payment_transaction_before_write
  before insert or update on public.payment_transactions
  for each row execute procedure public.validate_payment_transaction();

-- One active payment attempt per payer for each contact-unlock request.
-- A failed attempt may be retried; pending, under-review, and verified attempts may not duplicate.
create unique index if not exists one_active_contact_unlock_payment_per_payer
  on public.payment_transactions(contact_unlock_id, payer_id)
  where purpose = 'contact_unlock'
    and contact_unlock_id is not null
    and status in ('pending', 'under_review', 'verified');

-- Existing registration uniqueness index remains in force.
