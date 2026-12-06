-- Allow verified employers to request interviews with published job seekers.
ALTER TABLE public.contact_unlocks
  ADD COLUMN IF NOT EXISTS related_seeker_request_id uuid
  REFERENCES public.job_seeker_requests(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS contact_unlocks_one_pair_per_seeker_request
  ON public.contact_unlocks (
    related_seeker_request_id,
    LEAST(requester_id, target_user_id),
    GREATEST(requester_id, target_user_id)
  )
  WHERE related_seeker_request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_contact_unlock_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.job_seeker_requests%rowtype;
BEGIN
  IF NEW.related_job_id IS NOT NULL AND NEW.related_seeker_request_id IS NOT NULL THEN
    RAISE EXCEPTION 'A contact request must reference either a job or a seeker request, not both';
  END IF;

  IF NEW.related_job_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.jobs j
      JOIN public.applications a ON a.job_id = j.id AND a.status = 'accepted'
      WHERE j.id = NEW.related_job_id
        AND (
          (j.employer_id = NEW.requester_id AND a.applicant_id = NEW.target_user_id)
          OR
          (j.employer_id = NEW.target_user_id AND a.applicant_id = NEW.requester_id)
        )
    ) THEN
      RAISE EXCEPTION 'Contact requests for a job require an accepted application between both participants';
    END IF;
  ELSIF NEW.related_seeker_request_id IS NOT NULL THEN
    SELECT * INTO v_request FROM public.job_seeker_requests
    WHERE id = NEW.related_seeker_request_id AND status = 'published';
    IF NOT FOUND OR v_request.user_id <> NEW.target_user_id THEN
      RAISE EXCEPTION 'The interview target must own the published seeker request';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = NEW.requester_id AND p.role = 'employer'
    ) OR NOT EXISTS (
      SELECT 1 FROM public.employer_profiles ep
      WHERE ep.user_id = NEW.requester_id AND ep.verification_status = 'verified'
    ) THEN
      RAISE EXCEPTION 'Only verified employers may request interviews from published job seekers';
    END IF;
  ELSE
    RAISE EXCEPTION 'A contact request must reference a job or a published seeker request';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_contact_unlock_request_before_insert ON public.contact_unlocks;
CREATE TRIGGER validate_contact_unlock_request_before_insert
  BEFORE INSERT ON public.contact_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.validate_contact_unlock_request();

-- Keep internal user UUIDs out of the public directory response. The trusted
-- RPC resolves the request owner and creates the interview link server-side.
CREATE OR REPLACE FUNCTION public.request_seeker_interview(p_request_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.job_seeker_requests%rowtype;
  v_user_id uuid := auth.uid();
  v_unlock_id uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = v_user_id AND p.role = 'employer'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.employer_profiles ep
    WHERE ep.user_id = v_user_id AND ep.verification_status = 'verified'
  ) THEN
    RAISE EXCEPTION 'Only verified employers may request interviews';
  END IF;

  SELECT * INTO v_request FROM public.job_seeker_requests
  WHERE id = p_request_id AND status = 'published';
  IF NOT FOUND THEN RAISE EXCEPTION 'Published seeker request not found'; END IF;
  IF v_request.user_id = v_user_id THEN RAISE EXCEPTION 'You cannot request an interview with your own profile'; END IF;

  INSERT INTO public.contact_unlocks(
    requester_id, target_user_id, related_job_id, related_seeker_request_id, status
  ) VALUES (
    v_user_id, v_request.user_id, NULL, v_request.id, 'locked'
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_unlock_id;

  IF v_unlock_id IS NULL THEN
    SELECT id INTO v_unlock_id FROM public.contact_unlocks
    WHERE related_seeker_request_id = p_request_id
      AND LEAST(requester_id, target_user_id) = LEAST(v_user_id, v_request.user_id)
      AND GREATEST(requester_id, target_user_id) = GREATEST(v_user_id, v_request.user_id)
    LIMIT 1;
  END IF;

  IF v_unlock_id IS NULL THEN RAISE EXCEPTION 'Could not create or find the interview request'; END IF;
  RETURN v_unlock_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_seeker_interview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_seeker_interview(uuid) TO authenticated;
