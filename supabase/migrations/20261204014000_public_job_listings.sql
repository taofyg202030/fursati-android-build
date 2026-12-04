-- Public, privacy-limited listing view. It exposes only published job fields and the
-- verified organization's public name; it never exposes employer contact details.
create or replace view public.public_job_listings
with (security_barrier = true)
as
select
  j.id,
  j.employer_id,
  j.title,
  j.description,
  j.city,
  j.district,
  j.employment_type,
  j.work_shift,
  j.salary_min,
  j.salary_max,
  j.requirements,
  j.published_at,
  coalesce(nullif(ep.organization_name, ''), 'جهة عمل موثقة') as organization_name
from public.jobs j
left join public.employer_profiles ep on ep.user_id = j.employer_id
where j.status = 'published'
  and ep.verification_status = 'verified';

grant select on public.public_job_listings to anon, authenticated;

-- Enforce seeker-only applications at the database boundary, not just in the UI.
drop policy if exists "seekers apply to published jobs" on public.applications;
create policy "seekers apply to published jobs"
  on public.applications for insert to authenticated
  with check (
    applicant_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.role = 'job_seeker'
        and p.is_active = true
    )
    and exists (
      select 1 from public.jobs j
      where j.id = job_id and j.status = 'published'
    )
  );
