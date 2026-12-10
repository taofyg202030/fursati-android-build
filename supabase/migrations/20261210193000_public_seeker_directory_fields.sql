-- Public seeker directory: return only the fields explicitly approved for public display.
-- Phone, email, bio, skills, avatar, documents and profession-specific private fields are not returned.
-- Existing profile and request rows are preserved.

DROP FUNCTION IF EXISTS public.get_public_seeker_requests();

CREATE FUNCTION public.get_public_seeker_requests()
RETURNS TABLE (
  id uuid,
  display_name text,
  age smallint,
  work_capabilities text,
  profession text,
  city text,
  education text,
  experience_years numeric,
  previous_work text,
  status text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT
    r.id,
    CASE
      WHEN COALESCE(sp.hide_name, true) THEN 'مخفي'
      ELSE COALESCE(NULLIF(BTRIM(p.display_name), ''), 'مخفي')
    END AS display_name,
    sp.age,
    COALESCE(
      NULLIF(BTRIM(sp.profession_fields ->> 'work_capabilities'), ''),
      NULLIF(BTRIM(r.profession_name), ''),
      'غير محدد'
    ) AS work_capabilities,
    COALESCE(NULLIF(BTRIM(sp.profession), ''), 'غير محددة') AS profession,
    r.city,
    COALESCE(
      NULLIF(BTRIM(sp.profession_fields ->> 'education'), ''),
      NULLIF(BTRIM(sp.profession_fields ->> 'qualification'), ''),
      NULLIF(BTRIM(sp.profession_fields ->> 'education_required'), ''),
      'غير محدد'
    ) AS education,
    COALESCE(sp.experience_years, r.experience_years) AS experience_years,
    COALESCE(NULLIF(BTRIM(sp.previous_work), ''), 'غير محدد') AS previous_work,
    r.status,
    r.published_at
  FROM public.job_seeker_requests AS r
  LEFT JOIN public.job_seeker_profiles AS sp ON sp.user_id = r.user_id
  LEFT JOIN public.profiles AS p ON p.id = r.user_id
  WHERE r.status = 'published'
  ORDER BY r.published_at DESC NULLS LAST, r.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM anon;
REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests() TO anon, authenticated;
