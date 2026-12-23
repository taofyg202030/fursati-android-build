-- Restrict public seeker preview to the four approved profile fields.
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
    (COALESCE(r.is_promoted, false) AND r.promoted_until > now()) DESC,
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

-- Return only the signed-in owner's drafts, including city for local matching.
DROP FUNCTION IF EXISTS public.get_my_seeker_request_drafts();

CREATE FUNCTION public.get_my_seeker_request_drafts()
RETURNS TABLE (
  id uuid,
  profession_name text,
  city text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT r.id, r.profession_name, r.city, r.created_at
  FROM public.job_seeker_requests AS r
  WHERE r.user_id = auth.uid()
    AND r.status = 'draft'
  ORDER BY r.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.get_my_seeker_request_drafts()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_seeker_request_drafts()
  TO authenticated;

-- Reveal a request title only to a participant in its contact-unlock record.
CREATE OR REPLACE FUNCTION public.get_contact_seeker_request_titles(
  p_request_ids uuid[]
)
RETURNS TABLE (
  id uuid,
  profession_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT DISTINCT r.id, r.profession_name
  FROM public.contact_unlocks AS cu
  JOIN public.job_seeker_requests AS r
    ON r.id = cu.related_seeker_request_id
  WHERE p_request_ids IS NOT NULL
    AND r.id = ANY(p_request_ids)
    AND (
      cu.requester_id = auth.uid()
      OR cu.target_user_id = auth.uid()
      OR public.is_admin()
    );
$function$;

REVOKE ALL ON FUNCTION public.get_contact_seeker_request_titles(uuid[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_contact_seeker_request_titles(uuid[])
  TO authenticated;

-- Remove broad table grants. Draft creation remains available through
-- the existing INSERT RLS policy and only the columns used by the app.
REVOKE ALL ON TABLE public.job_seeker_requests
  FROM PUBLIC, anon, authenticated;

GRANT INSERT (
  user_id,
  profession_name,
  profession_slug,
  city,
  experience_years,
  work_shift,
  employment_type,
  skills,
  bio,
  profession_fields,
  status
) ON public.job_seeker_requests TO authenticated;

-- Required by INSERT ... RETURNING id in the application.
GRANT SELECT (id) ON public.job_seeker_requests TO authenticated;
