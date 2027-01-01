-- Keep public job-seeker listings in strict newest-publication-first order.
-- Promotion status remains available for display, but no longer changes chronology.
BEGIN;

DROP FUNCTION IF EXISTS public.get_public_seeker_requests();
DROP FUNCTION IF EXISTS private.get_public_seeker_requests();

CREATE FUNCTION private.get_public_seeker_requests()
RETURNS TABLE (
  id uuid,
  age smallint,
  work_capabilities text,
  profession text,
  experience_years numeric,
  is_promoted boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    r.id,
    sp.age,
    COALESCE(
      NULLIF(BTRIM(sp.profession_fields ->> 'work_capabilities'), ''),
      NULLIF(BTRIM(r.profession_name), ''),
      'غير محدد'
    ),
    COALESCE(NULLIF(BTRIM(sp.profession), ''), 'غير محددة'),
    COALESCE(sp.experience_years, r.experience_years),
    (COALESCE(r.is_promoted, false) AND r.promoted_until > now())
  FROM public.job_seeker_requests AS r
  LEFT JOIN public.job_seeker_profiles AS sp
    ON sp.user_id = r.user_id
  LEFT JOIN public.account_preferences AS ap
    ON ap.user_id = r.user_id
  WHERE r.status = 'published'
    AND COALESCE(
      ap.privacy_settings ->> 'hide_profile_from_directory',
      'false'
    ) <> 'true'
  ORDER BY
    r.published_at DESC NULLS LAST,
    r.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION private.get_public_seeker_requests()
  FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_public_seeker_requests()
RETURNS TABLE (
  id uuid,
  age smallint,
  work_capabilities text,
  profession text,
  experience_years numeric,
  is_promoted boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT * FROM private.get_public_seeker_requests();
$function$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests()
  TO anon, authenticated;

COMMIT;
