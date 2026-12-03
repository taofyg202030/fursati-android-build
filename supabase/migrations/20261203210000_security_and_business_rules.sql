-- Security hardening and business invariants for Fursati.
-- Run after 20261203200000_initial_schema.sql.

-- Contact details must never be exposed by the general profile directory.
drop policy if exists "profiles are visible to authenticated users" on public.profiles;
drop policy if exists "users create own profile" on public.profiles;
create policy "users read their own profile"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- Public directory exposes only non-sensitive profile fields. The view owner bypasses
-- the underlying table RLS, but the projection deliberately excludes phone and email.
create or replace view public.public_profiles
with (security_barrier = true)
as
  select id, role, display_name, city, avatar_url
  from public.profiles
  where is_active = true;

grant select on public.public_profiles to anon, authenticated;

create or replace view public.public_employers
with (security_barrier = true)
as
  select p.id as user_id, p.display_name, p.city, p.avatar_url,
         ep.organization_name, ep.organization_type, ep.description
  from public.profiles p
  join public.employer_profiles ep on ep.user_id = p.id
  where p.is_active = true and ep.verification_status = 'verified';

grant select on public.public_employers to anon, authenticated;

-- Employers may submit a profile only in the initial unverified state.
-- Verification status transitions must be performed by trusted backend/admin.
drop policy if exists "employers submit own verification profile" on public.employer_profiles;
create policy "employers submit own verification profile"
  on public.employer_profiles for insert to authenticated
  with check (
    user_id = auth.uid()
    and verification_status = 'not_submitted'
    and verified_at is null
  );

-- Prevent employers from setting their own verification status to pending/verified.
-- Submission and approval status changes must be performed by trusted backend/admin.
drop policy if exists "employers update own unverified profile" on public.employer_profiles;
create policy "employers update own unverified profile"
  on public.employer_profiles for update
  using (
    (user_id = auth.uid() and verification_status in ('not_submitted', 'rejected'))
    or public.is_admin()
  )
  with check (
    (user_id = auth.uid() and verification_status in ('not_submitted', 'rejected'))
    or public.is_admin()
  );

-- Users may edit their own profile but cannot promote themselves to admin or change role.
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Account role changes require administrator approval';
  end if;
  if new.is_active is distinct from old.is_active and not public.is_admin() then
    raise exception 'Account status changes require administrator approval';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role_before_update on public.profiles;
create trigger protect_profile_role_before_update
  before update on public.profiles
  for each row execute procedure public.protect_profile_role();

-- One registration charge may be pending/under review/verified per account.
create unique index if not exists one_registration_charge_per_account
  on public.payment_transactions(payer_id)
  where purpose = 'registration' and status in ('pending', 'under_review', 'verified');

-- Link contact-unlock payments to the unlock request. Verification remains server/admin-only.
alter table public.payment_transactions
  add column if not exists contact_unlock_id uuid
  references public.contact_unlocks(id) on delete restrict;

create index if not exists payment_contact_unlock_idx
  on public.payment_transactions(contact_unlock_id)
  where contact_unlock_id is not null;

-- Enforce the conversation word budget in the database, not only in the app UI.
create or replace function public.enforce_conversation_word_limit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  allowed_words integer;
  existing_words bigint;
  incoming_words integer;
begin
  select c.word_limit into allowed_words
  from public.conversations c
  where c.id = new.conversation_id and c.is_open = true
  for update;

  if allowed_words is null then
    raise exception 'Conversation is not open';
  end if;

  select coalesce(sum(array_length(regexp_split_to_array(trim(body), '\s+'), 1)), 0)
    into existing_words
  from public.messages
  where conversation_id = new.conversation_id;

  incoming_words := array_length(regexp_split_to_array(trim(new.body), '\s+'), 1);
  if existing_words + coalesce(incoming_words, 0) > allowed_words then
    raise exception 'Conversation word limit exceeded';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_conversation_word_limit_before_insert on public.messages;
create trigger enforce_conversation_word_limit_before_insert
  before insert on public.messages
  for each row execute procedure public.enforce_conversation_word_limit();

-- Applicants may withdraw their own application; employers may update applications
-- for jobs they own. Server-side logic should validate each allowed status transition.
drop policy if exists "applicants withdraw own applications" on public.applications;
create policy "applicants withdraw or employers review applications"
  on public.applications for update to authenticated
  using (
    applicant_id = auth.uid()
    or exists (select 1 from public.jobs j where j.id = job_id and j.employer_id = auth.uid())
    or public.is_admin()
  )
  with check (
    applicant_id = auth.uid()
    or exists (select 1 from public.jobs j where j.id = job_id and j.employer_id = auth.uid())
    or public.is_admin()
  );

create or replace function public.validate_application_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  job_owner uuid;
  actor_id uuid;
begin
  -- Application ownership and job association are immutable after submission.
  if new.job_id is distinct from old.job_id
     or new.applicant_id is distinct from old.applicant_id then
    raise exception 'Application owner and job cannot be changed';
  end if;

  -- Trusted Edge Functions using the service-role key may perform validated server-side transitions.
  if auth.role() = 'service_role' then
    return new;
  end if;

  if new.status is distinct from old.status then
    actor_id := auth.uid();
    select employer_id into job_owner from public.jobs where id = old.job_id;

    if actor_id = old.applicant_id then
      if new.status <> 'withdrawn' then
        raise exception 'Applicants may only withdraw their own applications';
      end if;
    elsif actor_id = job_owner then
      if new.status not in ('reviewing', 'shortlisted', 'accepted', 'rejected') then
        raise exception 'Employers may only review applications';
      end if;
    elsif not public.is_admin() then
      raise exception 'Not authorized to change application status';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists validate_application_status_change_before_update on public.applications;
create trigger validate_application_status_change_before_update
  before update on public.applications
  for each row execute procedure public.validate_application_status_change();

-- Contact unlocks and conversation membership are created/updated by trusted backend
-- functions only; clients cannot mark a payment or mutual approval as complete.
