-- Require the one-time registration fee for new accounts while preserving existing accounts.
alter table public.profiles
  add column if not exists registration_paid boolean not null default false;

-- Existing accounts predate this fee gate; do not lock them out.
update public.profiles
set registration_paid = true
where registration_paid = false;

create or replace function public.has_paid_registration(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select registration_paid
    from public.profiles
    where id = p_user_id
  ), false);
$$;

revoke all on function public.has_paid_registration(uuid) from public, anon;
grant execute on function public.has_paid_registration(uuid) to authenticated, service_role;

create or replace function public.protect_registration_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.registration_paid is distinct from old.registration_paid
     and coalesce(auth.role(), '') <> 'service_role'
     and not public.is_admin() then
    raise exception 'Registration payment status is managed by the trusted payment service';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_registration_paid_before_update on public.profiles;
create trigger protect_registration_paid_before_update
  before update on public.profiles
  for each row execute function public.protect_registration_paid();

create or replace function public.mark_registration_payment_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.purpose = 'registration'
     and new.status = 'verified'
     and old.status is distinct from 'verified' then
    update public.profiles
      set registration_paid = true, updated_at = now()
      where id = new.payer_id;
  end if;
  return new;
end;
$$;

drop trigger if exists mark_registration_payment_paid_after_verification on public.payment_transactions;
create trigger mark_registration_payment_paid_after_verification
  after update of status on public.payment_transactions
  for each row execute function public.mark_registration_payment_paid();

-- Enforce the registration gate server-side for account actions that create or change work data.
drop policy if exists "users update own profile" on public.profiles;
create policy "paid users update own profile"
  on public.profiles for update to authenticated
  using ((id = auth.uid() and public.has_paid_registration()) or public.is_admin())
  with check ((id = auth.uid() and public.has_paid_registration()) or public.is_admin());

drop policy if exists "seekers manage own professional profile" on public.job_seeker_profiles;
create policy "paid seekers manage own professional profile"
  on public.job_seeker_profiles for all to authenticated
  using ((user_id = auth.uid() and public.has_paid_registration()) or public.is_admin())
  with check ((user_id = auth.uid() and public.has_paid_registration()) or public.is_admin());

drop policy if exists "employers submit own verification profile" on public.employer_profiles;
create policy "paid employers submit own verification profile"
  on public.employer_profiles for insert to authenticated
  with check (user_id = auth.uid() and public.has_paid_registration());

drop policy if exists "employers update own unverified profile" on public.employer_profiles;
create policy "paid employers update own unverified profile"
  on public.employer_profiles for update to authenticated
  using ((user_id = auth.uid() and public.has_paid_registration() and verification_status in ('not_submitted', 'rejected')) or public.is_admin())
  with check ((user_id = auth.uid() and public.has_paid_registration()) or public.is_admin());

drop policy if exists "verified employers create jobs" on public.jobs;
create policy "paid verified employers create jobs"
  on public.jobs for insert to authenticated
  with check (
    employer_id = auth.uid()
    and public.has_paid_registration()
    and exists (
      select 1 from public.employer_profiles ep
      where ep.user_id = auth.uid() and ep.verification_status = 'verified'
    )
  );

drop policy if exists "seekers apply to published jobs" on public.applications;
create policy "paid seekers apply to published jobs"
  on public.applications for insert to authenticated
  with check (
    applicant_id = auth.uid()
    and public.has_paid_registration()
    and exists (select 1 from public.jobs j where j.id = job_id and j.status = 'published')
  );

drop policy if exists "applicants withdraw or employers review applications" on public.applications;
create policy "paid participants update applications"
  on public.applications for update to authenticated
  using (
    public.has_paid_registration()
    and (
      applicant_id = auth.uid()
      or exists (select 1 from public.jobs j where j.id = job_id and j.employer_id = auth.uid())
      or public.is_admin()
    )
  )
  with check (
    public.has_paid_registration()
    and (
      applicant_id = auth.uid()
      or exists (select 1 from public.jobs j where j.id = job_id and j.employer_id = auth.uid())
      or public.is_admin()
    )
  );

drop policy if exists "users manage saved jobs" on public.saved_jobs;
create policy "paid users manage saved jobs"
  on public.saved_jobs for all to authenticated
  using ((user_id = auth.uid() and public.has_paid_registration()) or public.is_admin())
  with check ((user_id = auth.uid() and public.has_paid_registration()) or public.is_admin());

drop policy if exists "requesters create contact unlocks" on public.contact_unlocks;
create policy "paid requesters create contact unlocks"
  on public.contact_unlocks for insert to authenticated
  with check (requester_id = auth.uid() and status = 'locked' and public.has_paid_registration());
