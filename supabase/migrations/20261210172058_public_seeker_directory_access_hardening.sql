-- Harden the seeker directory: private implementation, invoker wrapper, and no direct rich-profile view.
-- The public RPC returns only the agreed public fields. Private biography, skills, contact data,
-- avatar and profession-specific JSON remain unavailable through the public directory.
CREATE OR REPLACE FUNCTION private.get_public_seeker_requests()
RETURNS TABLE (
  id uuid,
  display_name text,
  age smallint,
  work_capabilities text,
  profession text,
  city text,
  education text,
  experience_summary text,
  experience_years numeric,
  previous_work text,
  status text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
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
    COALESCE(
      NULLIF(BTRIM(sp.profession_fields ->> 'experience_summary'), ''),
      NULLIF(BTRIM(sp.profession_fields ->> 'experience'), ''),
      'غير محددة'
    ) AS experience_summary,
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

REVOKE ALL ON FUNCTION private.get_public_seeker_requests() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO anon, authenticated;
GRANT EXECUTE ON FUNCTION private.get_public_seeker_requests() TO anon, authenticated;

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
  experience_summary text,
  experience_years numeric,
  previous_work text,
  status text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT * FROM private.get_public_seeker_requests();
$function$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests() TO anon, authenticated;

-- The old authenticated-only view exposed bio, skills and profession_fields to every signed-in account.
-- No current client component reads this view; all directory reads use the safe RPC above.
REVOKE ALL ON TABLE public.public_job_seekers FROM PUBLIC, anon, authenticated;
