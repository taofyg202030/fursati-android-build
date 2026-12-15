-- Unlimited paid employer candidate searches: 200 YER per search, with no daily quota.
-- Preserve verification, payment confirmation, session ownership, and historical payment records.

CREATE OR REPLACE FUNCTION public.create_employer_search_session(p_filters jsonb DEFAULT '{}'::jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_session uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.employer_profiles ep ON ep.user_id = p.id
    WHERE p.id = v_user
      AND p.role = 'employer'
      AND ep.verification_status = 'verified'
  ) THEN
    RAISE EXCEPTION 'VERIFIED_EMPLOYER_REQUIRED';
  END IF;

  INSERT INTO public.employer_search_sessions (employer_id, filters)
  VALUES (v_user, COALESCE(p_filters, '{}'::jsonb))
  RETURNING id INTO v_session;

  RETURN v_session;
END;
$$;

-- Backward-compatible status RPC: remaining_today = -1 means unlimited.
-- New clients no longer need to call this function to gate searches.
CREATE OR REPLACE FUNCTION public.get_employer_search_status()
RETURNS TABLE (used_today integer, remaining_today integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $status$
DECLARE
  v_user uuid := auth.uid();
  v_count integer;
  v_day_start timestamptz;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.employer_profiles ep ON ep.user_id = p.id
    WHERE p.id = v_user
      AND p.role = 'employer'
      AND ep.verification_status = 'verified'
  ) THEN
    RAISE EXCEPTION 'VERIFIED_EMPLOYER_REQUIRED';
  END IF;

  v_day_start := date_trunc('day', now() AT TIME ZONE 'Asia/Sanaa') AT TIME ZONE 'Asia/Sanaa';

  SELECT count(*)::integer INTO v_count
  FROM public.employer_search_sessions s
  WHERE s.employer_id = v_user
    AND s.created_at >= v_day_start;

  RETURN QUERY SELECT v_count, -1;
END;
$status$;
