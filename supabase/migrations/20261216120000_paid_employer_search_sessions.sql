-- Paid employer candidate-search sessions: 200 YER per search, max 5 per Yemen calendar day.
-- This migration is intentionally additive; it preserves all historical payment rows.
ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS employer_search_session_id uuid;

ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_purpose_check;
ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_purpose_check
  CHECK (purpose = ANY (ARRAY['contact_unlock','job_publish','seeker_request_publish','job_promote','employer_search']));

CREATE TABLE IF NOT EXISTS public.employer_search_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment','paid','expired','cancelled')),
  payment_transaction_id uuid UNIQUE REFERENCES public.payment_transactions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);

CREATE INDEX IF NOT EXISTS employer_search_sessions_employer_day_idx
  ON public.employer_search_sessions (employer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_transactions_employer_search_session_idx
  ON public.payment_transactions (employer_search_session_id)
  WHERE employer_search_session_id IS NOT NULL;

ALTER TABLE public.employer_search_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "employers view own paid search sessions" ON public.employer_search_sessions;
CREATE POLICY "employers view own paid search sessions"
  ON public.employer_search_sessions FOR SELECT TO authenticated
  USING (employer_id = auth.uid() OR public.is_admin());
REVOKE ALL ON public.employer_search_sessions FROM anon, authenticated;
GRANT SELECT ON public.employer_search_sessions TO authenticated;

-- Remove public directory reads: seeker requests are not a free candidate-search directory.
DROP POLICY IF EXISTS "public can view published work requests" ON public.job_seeker_requests;
DROP POLICY IF EXISTS "employers view paid directory requests" ON public.job_seeker_requests;
CREATE POLICY "employers view paid directory requests"
  ON public.job_seeker_requests FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_admin()
    OR (
      status = 'published'
      AND EXISTS (
        SELECT 1 FROM public.employer_search_sessions s
        WHERE s.employer_id = auth.uid() AND s.status = 'paid'
          AND s.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Sanaa') AT TIME ZONE 'Asia/Sanaa'
      )
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        JOIN public.employer_profiles ep ON ep.user_id = p.id
        WHERE p.id = auth.uid() AND p.role = 'employer'
          AND ep.verification_status = 'verified'
      )
    )
  );

-- Create one paid search reservation. The daily quota counts successful payments and live reservations,
-- preventing parallel checkout sessions from exceeding five.
CREATE OR REPLACE FUNCTION public.create_employer_search_session(p_filters jsonb DEFAULT '{}'::jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_session uuid;
  v_count integer;
  v_day_start timestamptz := date_trunc('day', now() AT TIME ZONE 'Asia/Sanaa') AT TIME ZONE 'Asia/Sanaa';
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.employer_profiles ep ON ep.user_id = p.id
    WHERE p.id = v_user AND p.role = 'employer' AND ep.verification_status = 'verified'
  ) THEN RAISE EXCEPTION 'VERIFIED_EMPLOYER_REQUIRED'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':employer-search:' || v_day_start::text, 0));

  SELECT count(*) INTO v_count
  FROM public.employer_search_sessions s
  LEFT JOIN public.payment_transactions pt ON pt.employer_search_session_id = s.id
  WHERE s.employer_id = v_user AND s.created_at >= v_day_start
    AND (s.status = 'paid' OR (s.status = 'awaiting_payment' AND (pt.id IS NULL OR pt.status IN ('pending','under_review'))));
  IF v_count >= 5 THEN RAISE EXCEPTION 'DAILY_SEARCH_LIMIT_REACHED'; END IF;

  INSERT INTO public.employer_search_sessions(employer_id, filters)
  VALUES (v_user, COALESCE(p_filters, '{}'::jsonb))
  RETURNING id INTO v_session;
  RETURN v_session;
END;
$$;

-- Returns only non-sensitive candidate fields and only after this employer's session is paid.
CREATE OR REPLACE FUNCTION public.get_paid_seeker_search_results(p_session_id uuid)
RETURNS TABLE (
  id uuid, display_name text, age smallint, work_capabilities text, profession text,
  city text, education text, experience_summary text, experience_years numeric,
  previous_work text, published_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_filters jsonb;
  v_employer uuid := auth.uid();
BEGIN
  IF v_employer IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.employer_profiles ep
    WHERE ep.user_id = v_employer AND ep.verification_status = 'verified'
  ) THEN RAISE EXCEPTION 'VERIFIED_EMPLOYER_REQUIRED'; END IF;

  SELECT s.filters INTO v_filters
  FROM public.employer_search_sessions s
  WHERE s.id = p_session_id AND s.employer_id = v_employer AND s.status = 'paid';
  IF NOT FOUND THEN RAISE EXCEPTION 'PAID_SEARCH_REQUIRED'; END IF;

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
    COALESCE(sp.experience_years, r.experience_years),
    COALESCE(NULLIF(BTRIM(sp.previous_work),''), 'غير محدد'),
    r.published_at
  FROM public.job_seeker_requests r
  LEFT JOIN public.job_seeker_profiles sp ON sp.user_id = r.user_id
  LEFT JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN public.account_preferences ap ON ap.user_id = r.user_id
  WHERE r.status = 'published'
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory','false') <> 'true'
    AND (COALESCE(v_filters->>'profession','') = '' OR r.profession_name ILIKE '%' || (v_filters->>'profession') || '%')
    AND (COALESCE(v_filters->>'city','') = '' OR r.city ILIKE '%' || (v_filters->>'city') || '%')
    AND (COALESCE(v_filters->>'query','') = '' OR
      concat_ws(' ',r.profession_name,r.city,sp.profession,sp.previous_work,sp.bio,sp.profession_fields::text)
        ILIKE '%' || (v_filters->>'query') || '%')
    AND (COALESCE(v_filters->>'min_experience','') = '' OR
      COALESCE(sp.experience_years,r.experience_years,0) >= (v_filters->>'min_experience')::numeric)
  ORDER BY r.published_at DESC NULLS LAST;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_employer_search_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE v_session public.employer_search_sessions%rowtype;
BEGIN
  IF NEW.purpose <> 'employer_search' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.amount_yer <> 200 OR NEW.employer_search_session_id IS NULL
       OR NEW.job_id IS NOT NULL OR NEW.contact_unlock_id IS NOT NULL OR NEW.seeker_request_id IS NOT NULL
       OR NEW.provider <> 'esaalat' OR COALESCE(auth.role(),'') <> 'service_role' THEN
      RAISE EXCEPTION 'Employer search requires trusted Esaalat payment of exactly 200 YER';
    END IF;
    SELECT * INTO v_session FROM public.employer_search_sessions
      WHERE id = NEW.employer_search_session_id FOR UPDATE;
    IF NOT FOUND OR v_session.employer_id <> NEW.payer_id OR v_session.status <> 'awaiting_payment' THEN
      RAISE EXCEPTION 'Invalid employer search session';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.employer_profiles ep
      WHERE ep.user_id = NEW.payer_id AND ep.verification_status = 'verified') THEN
      RAISE EXCEPTION 'Verified employer required';
    END IF;
  ELSE
    IF NEW.employer_search_session_id IS DISTINCT FROM OLD.employer_search_session_id THEN
      RAISE EXCEPTION 'Employer search payment reference is immutable';
    END IF;
    IF NEW.status = 'verified' THEN
      UPDATE public.employer_search_sessions
      SET status='paid', paid_at=COALESCE(NEW.verified_at,now()), payment_transaction_id=NEW.id
      WHERE id=NEW.employer_search_session_id AND employer_id=NEW.payer_id
        AND status='awaiting_payment';
      IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM public.employer_search_sessions
        WHERE id=NEW.employer_search_session_id AND employer_id=NEW.payer_id AND status='paid'
          AND payment_transaction_id=NEW.id) THEN
        RAISE EXCEPTION 'Could not activate paid employer search';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_employer_search_payment_trigger ON public.payment_transactions;
CREATE TRIGGER guard_employer_search_payment_trigger
BEFORE INSERT OR UPDATE ON public.payment_transactions
FOR EACH ROW EXECUTE FUNCTION public.guard_employer_search_payment();

-- Existing validator also needs to recognize this purpose. This guard is run in addition to it;
-- the core validator's purpose allow-list is updated in the following migration step before deploy.
REVOKE ALL ON FUNCTION public.create_employer_search_session(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_paid_seeker_search_results(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_employer_search_session(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_paid_seeker_search_results(uuid) TO authenticated;
