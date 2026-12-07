-- Additive chat renewal workflow. Existing messages and payment history are retained.
-- Renewal contact-unlocks are explicitly tied to an existing conversation and
-- are accepted only for its two existing members.

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS word_count_used integer NOT NULL DEFAULT 0;

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.conversations'::regclass
      AND conname = 'conversations_word_count_used_range'
  ) THEN
    ALTER TABLE public.conversations
      ADD CONSTRAINT conversations_word_count_used_range
      CHECK (word_count_used >= 0 AND word_count_used <= word_limit);
  END IF;
END;
$block$;

UPDATE public.conversations c
SET word_count_used = LEAST(
  c.word_limit,
  COALESCE((
    SELECT SUM(cardinality(regexp_split_to_array(btrim(m.body), '\s+')))
    FROM public.messages m
    WHERE m.conversation_id = c.id
      AND COALESCE(m.message_type, 'text') = 'text'
      AND btrim(m.body) <> ''
  ), 0)::integer
);

ALTER TABLE public.contact_unlocks
  ADD COLUMN IF NOT EXISTS renewal_for_conversation_id uuid
  REFERENCES public.conversations(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS public.conversation_renewals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  payment_unlock_id uuid NOT NULL UNIQUE REFERENCES public.contact_unlocks(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS one_pending_renewal_per_conversation
  ON public.conversation_renewals(conversation_id)
  WHERE status = 'pending';

ALTER TABLE public.conversation_renewals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conversation_renewals FROM anon;
GRANT SELECT ON public.conversation_renewals TO authenticated;

DROP POLICY IF EXISTS "participants view conversation renewals" ON public.conversation_renewals;
CREATE POLICY "participants view conversation renewals"
  ON public.conversation_renewals FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.conversation_members cm
      WHERE cm.conversation_id = conversation_renewals.conversation_id
        AND cm.user_id = (SELECT auth.uid())
    ) OR public.is_admin()
  );

CREATE OR REPLACE FUNCTION public.guard_contact_unlock_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NEW.status <> 'locked' OR NEW.requester_paid OR NEW.target_paid THEN
    RAISE EXCEPTION 'Contact unlock requests must start locked and unpaid';
  END IF;

  IF NEW.renewal_for_conversation_id IS NULL THEN
    IF NEW.requester_approved OR NEW.target_approved THEN
      RAISE EXCEPTION 'New contact requests must start unapproved';
    END IF;
  ELSE
    IF NOT (NEW.requester_approved AND NEW.target_approved) OR NOT EXISTS (
      SELECT 1
      FROM public.conversations c
      JOIN public.contact_unlocks original ON original.id = c.contact_unlock_id
      JOIN public.conversation_members cm ON cm.conversation_id = c.id
      WHERE c.id = NEW.renewal_for_conversation_id
        AND c.is_open = false
        AND c.word_count_used >= c.word_limit
        AND original.status = 'available'
        AND original.requester_id = NEW.requester_id
        AND original.target_user_id = NEW.target_user_id
        AND cm.user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'Renewal consent requires an exhausted conversation and an existing participant';
    END IF;
  END IF;

  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin()
     AND NEW.requester_id <> auth.uid() THEN
    RAISE EXCEPTION 'Only the requester may create a contact unlock request';
  END IF;

  RETURN NEW;
END;
$function$;

-- Preserve the normal job/seeker-request validation. A renewal is the only
-- exception, and must point to a closed conversation owned by the same pair.
CREATE OR REPLACE FUNCTION public.validate_contact_unlock_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

DROP TRIGGER IF EXISTS validate_contact_unlock_request_before_insert ON public.contact_unlocks;
CREATE TRIGGER validate_contact_unlock_request_before_insert
  BEFORE INSERT ON public.contact_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.validate_contact_unlock_request();

CREATE OR REPLACE FUNCTION public.start_conversation_renewal(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_conversation public.conversations%rowtype;
  v_original_unlock public.contact_unlocks%rowtype;
  v_payment_unlock_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_conversation
  FROM public.conversations
  WHERE id = p_conversation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.conversation_members cm
    WHERE cm.conversation_id = p_conversation_id
      AND cm.user_id = auth.uid()
  ) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only conversation participants may renew this conversation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.conversation_renewals
    WHERE conversation_id = p_conversation_id AND status = 'pending'
  ) THEN
    RETURN;
  END IF;

  IF v_conversation.word_count_used < v_conversation.word_limit THEN
    RAISE EXCEPTION 'Conversation word quota has not been exhausted';
  END IF;

  SELECT * INTO v_original_unlock
  FROM public.contact_unlocks
  WHERE id = v_conversation.contact_unlock_id
    AND status = 'available'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Original contact unlock is not available';
  END IF;

  UPDATE public.conversations SET is_open = false
  WHERE id = p_conversation_id;

  INSERT INTO public.contact_unlocks(
    requester_id, target_user_id, related_job_id, related_seeker_request_id,
    requester_paid, target_paid, requester_approved, target_approved,
    status, renewal_for_conversation_id
  )
  VALUES (
    v_original_unlock.requester_id, v_original_unlock.target_user_id,
    NULL, NULL, false, false, true, true, 'locked', p_conversation_id
  )
  RETURNING id INTO v_payment_unlock_id;

  INSERT INTO public.conversation_renewals(conversation_id, payment_unlock_id)
  VALUES (p_conversation_id, v_payment_unlock_id)
  ON CONFLICT (conversation_id) WHERE status = 'pending' DO NOTHING;

  INSERT INTO public.notifications(user_id, title, body, kind, related_id)
  SELECT cm.user_id,
    'انتهى رصيد المحادثة',
    'اكتمل حد 1000 كلمة. لتجديد المحادثة ادفع 200 ريال عن حصتك، أو 400 ريال لتغطية رسوم الطرفين.',
    'chat_renewal_required',
    p_conversation_id
  FROM public.conversation_members cm
  WHERE cm.conversation_id = p_conversation_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.start_conversation_renewal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_conversation_renewal(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.complete_conversation_renewal_from_contact_unlock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_renewal public.conversation_renewals%rowtype;
  v_new_conversation uuid;
BEGIN
  IF NEW.status <> 'available' OR OLD.status = 'available' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_renewal
  FROM public.conversation_renewals
  WHERE payment_unlock_id = NEW.id AND status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_new_conversation
  FROM public.conversations
  WHERE contact_unlock_id = NEW.id;

  UPDATE public.conversations
  SET is_open = true, word_count_used = 0
  WHERE id = v_renewal.conversation_id;

  -- The payment finalizer creates a conversation for each contact unlock.
  -- Retire only this renewal shell; preserve the original thread and messages.
  IF v_new_conversation IS NOT NULL THEN
    DELETE FROM public.conversation_members
    WHERE conversation_id = v_new_conversation;
    UPDATE public.conversations SET is_open = false
    WHERE id = v_new_conversation;
  END IF;

  UPDATE public.conversation_renewals
  SET status = 'completed', completed_at = now()
  WHERE id = v_renewal.id;

  INSERT INTO public.notifications(user_id, title, body, kind, related_id)
  SELECT cm.user_id,
    'تم تجديد المحادثة',
    'تم تأكيد رسوم التجديد وعاد رصيد المحادثة إلى 1000 كلمة.',
    'chat_renewal_completed',
    v_renewal.conversation_id
  FROM public.conversation_members cm
  WHERE cm.conversation_id = v_renewal.conversation_id;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_conversation_renewal_from_contact_unlock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS complete_conversation_renewal_after_unlock ON public.contact_unlocks;
CREATE TRIGGER complete_conversation_renewal_after_unlock
  AFTER UPDATE OF status ON public.contact_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.complete_conversation_renewal_from_contact_unlock();

CREATE OR REPLACE FUNCTION public.enforce_conversation_message_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_limit integer;
  v_used integer;
  v_open boolean;
  v_count integer := 0;
BEGIN
  SELECT word_limit, word_count_used, is_open
  INTO v_limit, v_used, v_open
  FROM public.conversations
  WHERE id = NEW.conversation_id
  FOR UPDATE;

  IF NOT FOUND OR NOT v_open THEN
    RAISE EXCEPTION 'This conversation is not open';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.conversation_members
    WHERE conversation_id = NEW.conversation_id AND user_id = NEW.sender_id
  ) OR NEW.sender_id <> auth.uid() THEN
    RAISE EXCEPTION 'Sender is not an authenticated member of this conversation';
  END IF;

  IF COALESCE(NEW.message_type, 'text') = 'text' AND btrim(NEW.body) <> '' THEN
    v_count := cardinality(regexp_split_to_array(btrim(NEW.body), '\s+'));
  END IF;

  IF v_count > 0 AND v_used + v_count > v_limit THEN
    -- The attempted text would exceed the remaining quota. Mark the quota
    -- exhausted before opening the renewal request; the rejected message is
    -- not inserted and the counter remains capped at the configured limit.
    UPDATE public.conversations
    SET word_count_used = v_limit
    WHERE id = NEW.conversation_id;
    PERFORM public.start_conversation_renewal(NEW.conversation_id);
    RETURN NULL;
  END IF;

  UPDATE public.conversations
  SET word_count_used = word_count_used + v_count
  WHERE id = NEW.conversation_id;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.close_conversation_when_quota_reached()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_used integer;
  v_limit integer;
BEGIN
  IF COALESCE(NEW.message_type, 'text') <> 'text' THEN
    RETURN NEW;
  END IF;

  SELECT word_count_used, word_limit INTO v_used, v_limit
  FROM public.conversations WHERE id = NEW.conversation_id;

  IF v_used >= v_limit THEN
    PERFORM public.start_conversation_renewal(NEW.conversation_id);
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_conversation_message_rules() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.close_conversation_when_quota_reached() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_conversation_word_limit_before_insert ON public.messages;
DROP TRIGGER IF EXISTS enforce_conversation_message_rules_before_insert ON public.messages;
CREATE TRIGGER enforce_conversation_message_rules_before_insert
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.enforce_conversation_message_rules();

DROP TRIGGER IF EXISTS close_conversation_when_quota_reached_after_insert ON public.messages;
CREATE TRIGGER close_conversation_when_quota_reached_after_insert
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.close_conversation_when_quota_reached();

COMMENT ON TABLE public.conversation_renewals IS
  'One pending renewal per existing conversation; verified payment reopens the original thread without deleting messages.';
