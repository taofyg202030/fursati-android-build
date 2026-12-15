-- Give the administrator a narrowly scoped, server-side view of seeker requests.
-- The public client intentionally has column-level SELECT grants that exclude user_id and created_at.
-- This RPC exposes the complete request card only after an explicit administrator check.
create or replace function public.admin_list_job_seeker_requests()
returns table (
  id uuid,
  user_id uuid,
  display_name text,
  profession_name text,
  profession_slug text,
  city text,
  experience_years numeric,
  work_shift text[],
  employment_type text[],
  skills text[],
  bio text,
  profession_fields jsonb,
  status text,
  created_at timestamptz,
  published_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  return query
  select
    r.id,
    r.user_id,
    coalesce(p.display_name, 'اسم غير متوفر')::text,
    r.profession_name,
    r.profession_slug,
    r.city,
    r.experience_years,
    r.work_shift,
    r.employment_type,
    r.skills,
    r.bio,
    r.profession_fields,
    r.status,
    r.created_at,
    r.published_at
  from public.job_seeker_requests r
  left join public.profiles p on p.id = r.user_id
  order by r.created_at desc
  limit 100;
end;
$function$;

revoke all on function public.admin_list_job_seeker_requests() from public, anon;
grant execute on function public.admin_list_job_seeker_requests() to authenticated;

comment on function public.admin_list_job_seeker_requests() is
  'Returns up to 100 job-seeker work requests and owner display names to active administrators only.';
