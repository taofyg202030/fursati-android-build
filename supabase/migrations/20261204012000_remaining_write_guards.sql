-- Additional write guards for employer verification, reports, and applications.
-- Apply after 20261204011000_business_state_guards.sql.
-- Client-side RLS remains in place; these triggers validate protected columns and invariants.

create or replace function public.guard_employer_profile_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.user_id <> auth.uid()
       or new.verification_status <> 'not_submitted'
       or new.verification_notes is not null
       or new.submitted_at is not null
       or new.verified_at is not null then
      raise exception 'Employer verification metadata is controlled by reviewers';
    end if;
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.verification_status is distinct from old.verification_status
     or new.verification_notes is distinct from old.verification_notes
     or new.submitted_at is distinct from old.submitted_at
     or new.verified_at is distinct from old.verified_at then
    raise exception 'Employer verification state can only be changed by trusted reviewers';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_employer_profile_write_before_write
  on public.employer_profiles;

create trigger guard_employer_profile_write_before_write
  before insert or update on public.employer_profiles
  for each row execute procedure public.guard_employer_profile_write();

-- A report submitted by a normal account always starts in the open state.
-- Review metadata and resolution are reserved for administrators/trusted backend.
create or replace function public.guard_report_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.reporter_id <> auth.uid()
     or new.status <> 'open'
     or new.reviewed_by is not null
     or new.resolved_at is not null
     or (new.target_user_id is null and new.job_id is null)
     or new.target_user_id = auth.uid() then
    raise exception 'Invalid report submission';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_report_insert_before_insert
  on public.reports;

create trigger guard_report_insert_before_insert
  before insert on public.reports
  for each row execute procedure public.guard_report_insert();

-- Only active job-seeker accounts may submit applications.
create or replace function public.guard_application_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.applicant_id <> auth.uid()
     or not exists (
       select 1
       from public.profiles p
       where p.id = auth.uid()
         and p.role = 'job_seeker'
         and p.is_active = true
     ) then
    raise exception 'Only active job seekers may submit applications';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_application_insert_before_insert
  on public.applications;

create trigger guard_application_insert_before_insert
  before insert on public.applications
  for each row execute procedure public.guard_application_insert();
