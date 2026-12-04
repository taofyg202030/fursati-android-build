-- Restrict application status transitions to the correct participant.
create or replace function public.guard_application_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  is_job_owner boolean;
begin
  if coalesce(auth.role(), '') = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.job_id is distinct from old.job_id
     or new.applicant_id is distinct from old.applicant_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Application identity fields cannot be changed';
  end if;

  if old.applicant_id = auth.uid() then
    if new.cover_message is distinct from old.cover_message
       or new.status <> 'withdrawn'
       or old.status not in ('submitted', 'reviewing') then
      raise exception 'Applicants may only withdraw an active application';
    end if;
    return new;
  end if;

  select exists (
    select 1 from public.jobs j
    where j.id = old.job_id and j.employer_id = auth.uid()
  ) into is_job_owner;

  if is_job_owner then
    if new.cover_message is distinct from old.cover_message
       or old.status not in ('submitted', 'reviewing', 'shortlisted')
       or new.status not in ('reviewing', 'shortlisted', 'accepted', 'rejected') then
      raise exception 'Invalid employer application status transition';
    end if;
    return new;
  end if;

  raise exception 'Not authorized to update this application';
end;
$$;

drop trigger if exists guard_application_update_before_update on public.applications;
create trigger guard_application_update_before_update
  before update on public.applications
  for each row execute procedure public.guard_application_update();
