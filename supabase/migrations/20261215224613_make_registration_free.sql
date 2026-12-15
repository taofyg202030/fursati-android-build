-- Registration and account creation are free.
-- Keep historical payment transactions for audit/accounting; only remove the
-- registration gate and prevent new registration or seeker-publication fees.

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

create or replace function public.reject_nonbillable_publication_payment_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.purpose in ('registration', 'seeker_request_publish') then
    raise exception 'Account registration and seeker work-request publication are free. No payment is accepted.';
  end if;
  return new;
end;
$$;

drop trigger if exists reject_registration_payment_before_insert on public.payment_transactions;
drop trigger if exists reject_nonbillable_publication_payment_before_insert on public.payment_transactions;
create trigger reject_nonbillable_publication_payment_before_insert
  before insert on public.payment_transactions
  for each row execute function public.reject_nonbillable_publication_payment_insert();

-- Job seekers can publish their own work request for free. This RPC is the
-- only path that moves a request from draft to published for its owner.
create or replace function public.publish_my_seeker_request_free(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_published_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'job_seeker'
  ) then
    raise exception 'Only job seekers can publish a work request';
  end if;

  update public.job_seeker_requests
  set status = 'published', published_at = now(), updated_at = now()
  where id = p_request_id
    and user_id = auth.uid()
    and status = 'draft'
  returning id into v_published_id;

  if v_published_id is null then
    raise exception 'Draft not found or it is no longer publishable';
  end if;

  return v_published_id;
end;
$func$;

revoke all on function public.publish_my_seeker_request_free(uuid) from public, anon;
grant execute on function public.publish_my_seeker_request_free(uuid) to authenticated;
