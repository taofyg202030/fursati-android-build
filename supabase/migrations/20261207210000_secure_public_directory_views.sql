CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO anon, authenticated;

CREATE OR REPLACE FUNCTION private.public_profiles_data()
RETURNS TABLE(id uuid, role public.account_role, display_name text, city text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT p.id,p.role,p.display_name,p.city,p.avatar_url
  FROM public.profiles p
  LEFT JOIN public.account_preferences ap ON ap.user_id=p.id
  WHERE p.is_active=true
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory','false') <> 'true';
$function$;

CREATE OR REPLACE FUNCTION private.public_employers_data()
RETURNS TABLE(user_id uuid, display_name text, city text, avatar_url text,
  organization_name text, organization_type text, description text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT p.id,p.display_name,p.city,p.avatar_url,ep.organization_name,ep.organization_type,ep.description
  FROM public.profiles p
  JOIN public.employer_profiles ep ON ep.user_id=p.id
  LEFT JOIN public.account_preferences ap ON ap.user_id=p.id
  WHERE p.is_active=true
    AND ep.verification_status='verified'
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory','false') <> 'true';
$function$;

CREATE OR REPLACE FUNCTION private.public_job_listings_data()
RETURNS TABLE(
  id uuid, employer_id uuid, title text, description text, city text, district text,
  employment_type text, work_shift text, salary_min numeric(12,2), salary_max numeric(12,2),
  requirements text[], published_at timestamptz, organization_name text,
  category_id uuid, category_name text, category_group text,
  profession_fields jsonb, profession_field_definitions jsonb,
  is_promoted boolean, promoted_at timestamptz, promoted_until timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT j.id,j.employer_id,j.title,j.description,j.city,j.district,
    j.employment_type,j.work_shift,j.salary_min,j.salary_max,j.requirements,j.published_at,
    COALESCE(NULLIF(ep.organization_name,''),'جهة عمل موثقة'),
    j.category_id,c.name_ar,parent.name_ar,j.profession_fields,c.profession_fields,
    (j.is_promoted AND j.promoted_until > now()),j.promoted_at,j.promoted_until
  FROM public.jobs j
  JOIN public.employer_profiles ep ON ep.user_id=j.employer_id
  LEFT JOIN public.job_categories c ON c.id=j.category_id
  LEFT JOIN public.job_categories parent ON parent.id=c.parent_id
  WHERE j.status='published' AND ep.verification_status='verified';
$function$;

REVOKE ALL ON FUNCTION private.public_profiles_data() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.public_employers_data() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.public_job_listings_data() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.public_profiles_data() TO anon,authenticated;
GRANT EXECUTE ON FUNCTION private.public_employers_data() TO anon,authenticated;
GRANT EXECUTE ON FUNCTION private.public_job_listings_data() TO anon,authenticated;

CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker=true,security_barrier=true)
AS SELECT * FROM private.public_profiles_data();
CREATE OR REPLACE VIEW public.public_employers
WITH (security_invoker=true,security_barrier=true)
AS SELECT * FROM private.public_employers_data();
CREATE OR REPLACE VIEW public.public_job_listings
WITH (security_invoker=true,security_barrier=true)
AS
SELECT id,employer_id,title,description,city,district,employment_type,work_shift,
  salary_min::numeric(12,2) AS salary_min,salary_max::numeric(12,2) AS salary_max,
  requirements,published_at,organization_name,category_id,category_name,category_group,
  profession_fields,profession_field_definitions,is_promoted,promoted_at,promoted_until
FROM private.public_job_listings_data();

GRANT SELECT ON public.public_profiles TO anon,authenticated;
GRANT SELECT ON public.public_employers TO anon,authenticated;
GRANT SELECT ON public.public_job_listings TO anon,authenticated;
