-- Free direct first-contact with verified employers. Existing paid unlocks and renewals remain unchanged.
ALTER TABLE public.contact_unlocks
  ADD COLUMN IF NOT EXISTS contact_mode text NOT NULL DEFAULT 'paid';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.contact_unlocks'::regclass
      AND conname = 'contact_unlocks_contact_mode_check'
  ) THEN
    ALTER TABLE public.contact_unlocks
      ADD CONSTRAINT contact_unlocks_contact_mode_check
      CHECK (contact_mode IN ('paid', 'free_direct'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.validate_contact_unlock_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_request public.job_seeker_requests%rowtype;
  v_original_unlock public.contact_unlocks%rowtype;
  v_is_service_role boolean := COALESCE(auth.role(), '') = 'service_role';
BEGIN
  IF NEW.renewal_for_conversation_id IS NOT NULL THEN
    SELECT cu.* INTO v_original_unlock
    FROM public.conversations c
    JOIN public.contact_unlocks cu ON cu.id = c.contact_unlock_id
    WHERE c.id = NEW.renewal_for_conversation_id
      AND c.is_open = false
      AND c.word_count_used >= c.word_limit;

    IF NOT FOUND
       OR NEW.requester_id <> v_original_unlock.requester_id
       OR NEW.target_user_id <> v_original_unlock.target_user_id
       OR v_original_unlock.status <> 'available' THEN
      RAISE EXCEPTION 'Invalid conversation renewal request';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.conversation_members cm
      WHERE cm.conversation_id = NEW.renewal_for_conversation_id
        AND cm.user_id = auth.uid()
    ) AND NOT v_is_service_role AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only an existing conversation participant may request renewal';
    END IF;

    IF NEW.related_job_id IS NOT NULL OR NEW.related_seeker_request_id IS NOT NULL THEN
      RAISE EXCEPTION 'Renewal requests cannot be linked to a new job or seeker request';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.contact_mode = 'free_direct' THEN
    IF NEW.related_job_id IS NOT NULL OR NEW.related_seeker_request_id IS NOT NULL THEN
      RAISE EXCEPTION 'Free direct contact cannot be linked to a job or seeker request';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles seeker
      WHERE seeker.id = NEW.requester_id
        AND seeker.role = 'job_seeker'
        AND seeker.is_active = true
        AND NULLIF(btrim(seeker.display_name), '') IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'A named active job seeker is required for free direct contact';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles employer
      JOIN public.employer_profiles ep ON ep.user_id = employer.id
      WHERE employer.id = NEW.target_user_id
        AND employer.role = 'employer'
        AND employer.is_active = true
        AND ep.verification_status = 'verified'
    ) THEN
      RAISE EXCEPTION 'Free direct contact is available only for verified active employers';
    END IF;
    RETURN NEW;
  END IF;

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
    RAISE EXCEPTION 'A contact request must reference a job, a published seeker request, or a valid renewal';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_verified_employer_directory()
RETURNS TABLE (
  employer_id uuid,
  organization_name text,
  organization_type text,
  description text,
  city text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    p.id,
    COALESCE(NULLIF(btrim(ep.organization_name), ''), NULLIF(btrim(p.display_name), ''), 'مؤسسة موثقة'),
    ep.organization_type,
    ep.description,
    p.city
  FROM public.employer_profiles ep
  JOIN public.profiles p ON p.id = ep.user_id
  WHERE ep.verification_status = 'verified'
    AND p.role = 'employer'
    AND p.is_active = true
  ORDER BY COALESCE(NULLIF(btrim(ep.organization_name), ''), p.display_name);
$function$;

REVOKE ALL ON FUNCTION public.get_verified_employer_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_verified_employer_directory() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.request_free_employer_contact(p_employer_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_requester_id uuid := auth.uid();
  v_requester_name text;
  v_employer_name text;
  v_unlock_id uuid;
  v_conversation_id uuid;
BEGIN
  IF v_requester_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT NULLIF(btrim(display_name), '')
  INTO v_requester_name
  FROM public.profiles
  WHERE id = v_requester_id
    AND role = 'job_seeker'
    AND is_active = true;

  IF v_requester_name IS NULL THEN
    RAISE EXCEPTION 'PROFILE_NAME_REQUIRED';
  END IF;

  SELECT COALESCE(NULLIF(btrim(ep.organization_name), ''), NULLIF(btrim(p.display_name), ''), 'المؤسسة')
  INTO v_employer_name
  FROM public.profiles p
  JOIN public.employer_profiles ep ON ep.user_id = p.id
  WHERE p.id = p_employer_id
    AND p.role = 'employer'
    AND p.is_active = true
    AND ep.verification_status = 'verified';

  IF v_employer_name IS NULL THEN
    RAISE EXCEPTION 'Verified employer not found';
  END IF;

  IF p_employer_id = v_requester_id THEN
    RAISE EXCEPTION 'You cannot start a conversation with yourself';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_requester_id::text || ':' || p_employer_id::text, 0)
  );

  -- Reuse an existing available conversation for this pair. In particular,
  -- do not create a second free conversation to bypass an exhausted paid chat.
  SELECT c.id INTO v_conversation_id
  FROM public.contact_unlocks cu
  JOIN public.conversations c ON c.contact_unlock_id = cu.id
  WHERE cu.status = 'available'
    AND cu.renewal_for_conversation_id IS NULL
    AND (
      (cu.requester_id = v_requester_id AND cu.target_user_id = p_employer_id)
      OR
      (cu.requester_id = p_employer_id AND cu.target_user_id = v_requester_id)
    )
  ORDER BY c.created_at DESC
  LIMIT 1;

  IF v_conversation_id IS NOT NULL THEN
    RETURN v_conversation_id;
  END IF;

  INSERT INTO public.contact_unlocks (
    requester_id, target_user_id, related_job_id, related_seeker_request_id,
    renewal_for_conversation_id, requester_paid, target_paid,
    requester_approved, target_approved, status, contact_mode
  ) VALUES (
    v_requester_id, p_employer_id, NULL, NULL,
    NULL, false, false, false, false, 'locked', 'free_direct'
  )
  RETURNING id INTO v_unlock_id;

  UPDATE public.contact_unlocks
  SET requester_approved = true,
      target_approved = true,
      status = 'available',
      updated_at = now()
  WHERE id = v_unlock_id;

  INSERT INTO public.conversations(contact_unlock_id, word_limit, is_open)
  VALUES (v_unlock_id, 1000, true)
  RETURNING id INTO v_conversation_id;

  INSERT INTO public.conversation_members(conversation_id, user_id)
  VALUES (v_conversation_id, v_requester_id),
         (v_conversation_id, p_employer_id)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  INSERT INTO public.notifications(user_id, title, body, kind, related_id)
  VALUES (
    p_employer_id,
    'رسالة تواصل جديدة',
    format('بدأ %s محادثة مباشرة مع مؤسستك. افتح المحادثات للرد عليه.', v_requester_name),
    'free_contact_started',
    v_unlock_id
  );

  RETURN v_conversation_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_free_employer_contact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_free_employer_contact(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_conversation_participant_profiles(p_conversation_ids uuid[])
RETURNS TABLE(conversation_id uuid, user_id uuid, display_name text, avatar_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    cm.conversation_id,
    p.id,
    COALESCE(NULLIF(btrim(p.display_name), ''), 'مستخدم'),
    p.avatar_url
  FROM public.conversation_members AS mine
  JOIN public.conversation_members AS cm
    ON cm.conversation_id = mine.conversation_id
   AND cm.user_id <> auth.uid()
  JOIN public.profiles AS p ON p.id = cm.user_id
  WHERE mine.user_id = auth.uid()
    AND mine.conversation_id = ANY(COALESCE(p_conversation_ids, ARRAY[]::uuid[]));
$function$;

REVOKE ALL ON FUNCTION public.get_conversation_participant_profiles(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_conversation_participant_profiles(uuid[]) TO authenticated;
