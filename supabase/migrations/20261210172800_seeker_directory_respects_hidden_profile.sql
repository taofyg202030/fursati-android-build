-- Honor the existing hide-profile-from-directory preference in the seeker directory RPC.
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
  LEFT JOIN public.account_preferences AS ap ON ap.user_id = r.user_id
  WHERE r.status = 'published'
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory', 'false') <> 'true'
  ORDER BY r.published_at DESC NULLS LAST, r.created_at DESC;
$function$;
