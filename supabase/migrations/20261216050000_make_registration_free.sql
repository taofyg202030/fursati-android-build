-- Registration and account creation are free.
-- Keep historical payment transactions for audit/accounting; only remove the
-- registration gate and prevent any new registration-fee transaction.

create or replace function public.has_paid_registration(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select true;
$$;

revoke all on function public.has_paid_registration(uuid) from public, anon;
grant execute on function public.has_paid_registration(uuid) to authenticated, service_role;

drop trigger if exists protect_registration_paid_before_update on public.profiles;
drop function if exists public.protect_registration_paid();

drop trigger if exists mark_registration_payment_paid_after_verification on public.payment_transactions;
drop function if exists public.mark_registration_payment_paid();

alter table public.profiles
  drop column if exists registration_paid;

create or replace function public.reject_registration_payment_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.purpose = 'registration' then
    raise exception 'Registration is free. No registration payment is accepted.';
  end if;
  return new;
end;
$$;

drop trigger if exists reject_registration_payment_before_insert on public.payment_transactions;
create trigger reject_registration_payment_before_insert
  before insert on public.payment_transactions
  for each row execute function public.reject_registration_payment_insert();
