-- Business-state integrity guards for Fursati.
-- Apply after 20261204010000_payment_integrity.sql.

-- A contact-unlock request must begin with both parties unpaid and unapproved.
-- Payment and approval flags are controlled by trusted backend/admin workflows.
create or replace function public.guard_contact_unlock_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status <> 'locked'
     or new.requester_paid
     or new.target_paid
     or new.requester_approved
     or new.target_approved then
    raise exception 'Contact unlock requests must start locked, unpaid, and unapproved';
  end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and not public.is_admin()
     and new.requester_id <> auth.uid() then
    raise exception 'Only the requester may create a contact unlock request';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_contact_unlock_insert_before_insert
  on public.contact_unlocks;

create trigger guard_contact_unlock_insert_before_insert
  before insert on public.contact_unlocks
  for each row execute procedure public.guard_contact_unlock_insert();

-- The UPDATE policy already limits notification updates to the owner/admin.
-- This trigger further limits ordinary users to marking their own notification read.
create or replace function public.guard_notification_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if public.is_admin() or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.kind is distinct from old.kind
     or new.related_id is distinct from old.related_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Users may not modify notification content or ownership';
  end if;

  if new.read_at is null then
    raise exception 'Users may only mark notifications as read';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_notification_update_before_update
  on public.notifications;

create trigger guard_notification_update_before_update
  before update on public.notifications
  for each row execute procedure public.guard_notification_update();

-- An employer must be verified before a job can be published, including via UPDATE.
create or replace function public.guard_job_publication()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'published'
     and coalesce(auth.role(), '') <> 'service_role'
     and not public.is_admin()
     and not exists (
       select 1
       from public.employer_profiles ep
       where ep.user_id = new.employer_id
         and ep.verification_status = 'verified'
     ) then
    raise exception 'Only verified employers may publish jobs';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_job_publication_before_write
  on public.jobs;

create trigger guard_job_publication_before_write
  before insert or update of status, employer_id on public.jobs
  for each row execute procedure public.guard_job_publication();

-- Restrict the employer profile update policy to authenticated users explicitly.
drop policy if exists "employers update own unverified profile"
  on public.employer_profiles;

create policy "employers update own unverified profile"
  on public.employer_profiles
  for update to authenticated
  using (
    (user_id = auth.uid()
     and verification_status in ('not_submitted', 'rejected'))
    or public.is_admin()
  )
  with check (
    (user_id = auth.uid()
     and verification_status in ('not_submitted', 'rejected'))
    or public.is_admin()
  );
