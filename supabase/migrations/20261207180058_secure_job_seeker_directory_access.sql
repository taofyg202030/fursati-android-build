
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.public_job_seekers_data()
RETURNS TABLE(
  user_id uuid, display_name text, city text, avatar_url text, profession text,
  age smallint, experience_years numeric, work_shift text[], employment_type text[],
  skills text[], bio text, profession_fields jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT p.id,
    CASE WHEN jsp.hide_name THEN 'باحث عن عمل'::text ELSE p.display_name END,
    p.city, p.avatar_url, jsp.profession, jsp.age, jsp.experience_years::numeric,
    jsp.work_shift, jsp.employment_type, jsp.skills, jsp.bio, jsp.profession_fields
  FROM public.profiles p
  JOIN public.job_seeker_profiles jsp ON jsp.user_id = p.id
  LEFT JOIN public.account_preferences ap ON ap.user_id = p.id
  WHERE p.is_active = true
    AND p.role = 'job_seeker'
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles me
        JOIN public.employer_profiles ep ON ep.user_id = me.id
        WHERE me.id = auth.uid() AND me.role = 'employer'
          AND me.is_active = true AND ep.verification_status = 'verified'
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles me
        WHERE me.id = auth.uid() AND me.role = 'admin' AND me.is_active = true
      )
    )
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory', 'false') <> 'true';
$function$;

REVOKE ALL ON FUNCTION private.public_job_seekers_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.public_job_seekers_data() TO authenticated;

CREATE OR REPLACE VIEW public.public_job_seekers
WITH (security_invoker = true, security_barrier = true)
AS
SELECT user_id, display_name, city, avatar_url, profession, age,
       experience_years::numeric(4,1) AS experience_years,
       work_shift, employment_type, skills, bio, profession_fields
FROM private.public_job_seekers_data();

REVOKE ALL ON public.public_job_seekers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.public_job_seekers TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.is_verified_employer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_verified_employer(uuid) TO authenticated;
