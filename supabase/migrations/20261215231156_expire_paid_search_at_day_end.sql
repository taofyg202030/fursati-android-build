-- A paid search session is valid only for the Yemen calendar day on which it was created.
CREATE OR REPLACE FUNCTION public.get_paid_seeker_search_results(p_session_id uuid)
RETURNS TABLE (
  id uuid, display_name text, age smallint, work_capabilities text, profession text,
  city text, education text, experience_summary text, experience_years numeric,
  previous_work text, status text, published_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $paid_results$
DECLARE
  v_filters jsonb;
  v_employer uuid := auth.uid();
  v_day_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Asia/Sanaa') AT TIME ZONE 'Asia/Sanaa';
BEGIN
  IF v_employer IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.employer_profiles ep
    WHERE ep.user_id = v_employer AND ep.verification_status = 'verified'
  ) THEN RAISE EXCEPTION 'VERIFIED_EMPLOYER_REQUIRED'; END IF;

  SELECT s.filters INTO v_filters
  FROM public.employer_search_sessions s
  WHERE s.id = p_session_id AND s.employer_id = v_employer
    AND s.status = 'paid' AND s.created_at >= v_day_start;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAID_SEARCH_REQUIRED_OR_EXPIRED'; END IF;

  RETURN QUERY
  SELECT r.id,
    CASE WHEN COALESCE(sp.hide_name, true) THEN 'مخفي'
      ELSE COALESCE(NULLIF(BTRIM(p.display_name), ''), 'مخفي') END,
    sp.age,
    COALESCE(NULLIF(BTRIM(sp.profession_fields ->> 'work_capabilities'),''), NULLIF(BTRIM(r.profession_name),''), 'غير محدد'),
    COALESCE(NULLIF(BTRIM(sp.profession),''), 'غير محددة'),
    r.city,
    COALESCE(NULLIF(BTRIM(sp.profession_fields ->> 'education'),''), NULLIF(BTRIM(sp.profession_fields ->> 'qualification'),''), 'غير محدد'),
    COALESCE(NULLIF(BTRIM(sp.profession_fields ->> 'experience_summary'),''), NULLIF(BTRIM(sp.profession_fields ->> 'experience'),''), 'غير محددة'),
    COALESCE(sp.experience_years,r.experience_years),
    COALESCE(NULLIF(BTRIM(sp.previous_work),''),'غير محدد'),
    r.status,
    r.published_at
  FROM public.job_seeker_requests r
  LEFT JOIN public.job_seeker_profiles sp ON sp.user_id=r.user_id
  LEFT JOIN public.profiles p ON p.id=r.user_id
  LEFT JOIN public.account_preferences ap ON ap.user_id=r.user_id
  WHERE r.status='published'
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory','false') <> 'true'
    AND (COALESCE(v_filters->>'profession','')='' OR r.profession_name ILIKE '%' || (v_filters->>'profession') || '%')
    AND (COALESCE(v_filters->>'city','')='' OR r.city ILIKE '%' || (v_filters->>'city') || '%')
    AND (COALESCE(v_filters->>'query','')='' OR concat_ws(' ',r.profession_name,r.city,sp.profession,sp.previous_work,sp.bio,sp.profession_fields::text) ILIKE '%' || (v_filters->>'query') || '%')
    AND (COALESCE(v_filters->>'min_experience','')='' OR COALESCE(sp.experience_years,r.experience_years,0) >= (v_filters->>'min_experience')::numeric)
    AND (COALESCE(v_filters->>'qualification','')='' OR COALESCE(sp.profession_fields->>'education',sp.profession_fields->>'qualification','') ILIKE '%' || (v_filters->>'qualification') || '%')
  ORDER BY r.published_at DESC NULLS LAST;
END;
$paid_results$;

REVOKE ALL ON FUNCTION public.get_paid_seeker_search_results(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_paid_seeker_search_results(uuid) TO authenticated;
