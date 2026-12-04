-- Fix employer verification workflow after the later write-guard migration.
-- Admins may read submitted employer profiles; private documents remain in the
-- non-public employer-verification bucket and retain their storage RLS policies.

drop policy if exists "admins read employer verification profiles" on public.employer_profiles;
create policy "admins read employer verification profiles"
  on public.employer_profiles
  for select
  to authenticated
  using (public.is_admin());

-- The 20261204012000 migration replaced this trigger function and accidentally
-- removed the transaction-local workflow flag used by submit_employer_verification().
-- Restore that trusted workflow exception without allowing employers to edit
-- verification state directly.
create or replace function public.guard_employer_profile_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or public.is_admin()
     or current_setting('app.employer_verification_workflow', true) = 'on' then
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

-- Keep the trigger definition explicit in case a previous deployment is missing it.
drop trigger if exists guard_employer_profile_write_before_write
  on public.employer_profiles;
create trigger guard_employer_profile_write_before_write
  before insert or update on public.employer_profiles
  for each row execute procedure public.guard_employer_profile_write();
