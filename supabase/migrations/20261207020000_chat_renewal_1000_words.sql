-- Additive chat renewal workflow. Existing messages and payment history are retained.
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS word_count_used integer NOT NULL DEFAULT 0
  CHECK (word_count_used BETWEEN 0 AND word_limit);

-- Backfill the already-consumed quota before enabling the counter.
UPDATE public.conversations c
SET word_count_used = LEAST(c.word_limit, COALESCE((
  SELECT SUM(cardinality(regexp_split_to_array(btrim(m.body), E'\\s+')))
  FROM public.messages m
  WHERE m.conversation_id = c.id
    AND COALESCE(m.message_type, 'text') = 'text'
    AND btrim(m.body) <> ''
), 0)::integer);

CREATE TABLE IF NOT EXISTS public.conversation_renewals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  payment_unlock_id uuid NOT NULL UNIQUE REFERENCES public.contact_unlocks(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_renewal_per_conversation
  ON public.conversation_renewals(conversation_id) WHERE status = 'pending';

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
        AND cm.user_id = auth.uid()
    ) OR public.is_admin()
  );

-- When a renewal's synthetic contact-unlock reaches the existing trusted
-- payment finalizer, reopen the original conversation and reset only its quota.
CREATE OR REPLACE FUNCTION public.complete_conversation_renewal_from_contact_unlock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  IF NOT FOUND THEN RETURN NEW; END IF;

  SELECT id INTO v_new_conversation
  FROM public.conversations
  WHERE contact_unlock_id = NEW.id;

  UPDATE public.conversations
  SET is_open = true, word_count_used = 0
  WHERE id = v_renewal.conversation_id;

  -- The existing payment finalizer creates a conversation for every contact
  -- unlock. Renewal payments reuse that trusted flow, but the original thread
  -- remains the only visible conversation.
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
         'تم تأكيد رسوم التجديد. عاد رصيد المحادثة إلى 1000 كلمة ويمكنكما متابعة التواصل.',
         'chat_renewal_completed',
         v_renewal.conversation_id
  FROM public.conversation_members cm
  WHERE cm.conversation_id = v_renewal.conversation_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS complete_conversation_renewal_after_unlock ON public.contact_unlocks;
CREATE TRIGGER complete_conversation_renewal_after_unlock
  AFTER UPDATE OF status ON public.contact_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.complete_conversation_renewal_from_contact_unlock();

-- A single 400 YER payment or two separate 200 YER payments are handled by
-- the existing contact_unlock payment validation and signed Esaalat webhook.
CREATE OR REPLACE FUNCTION public.start_conversation_renewal(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unlock public.contact_unlocks%rowtype;
  v_payment_unlock_id uuid;
BEGIN
  UPDATE public.conversations SET is_open = false
  WHERE id = p_conversation_id AND is_open = true;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT cu.* INTO v_unlock
  FROM public.conversations c
  JOIN public.contact_unlocks cu ON cu.id = c.contact_unlock_id
  WHERE c.id = p_conversation_id;

  INSERT INTO public.contact_unlocks(
    requester_id, target_user_id, related_job_id,
    requester_paid, target_paid, requester_approved, target_approved, status
  )
  VALUES (
    v_unlock.requester_id, v_unlock.target_user_id, NULL,
    false, false, true, true, 'locked'
  )
  RETURNING id INTO v_payment_unlock_id;

  INSERT INTO public.conversation_renewals(conversation_id, payment_unlock_id)
  VALUES (p_conversation_id, v_payment_unlock_id)
  ON CONFLICT (conversation_id) WHERE status = 'pending' DO NOTHING;

  INSERT INTO public.notifications(user_id, title, body, kind, related_id)
  SELECT cm.user_id,
    'انتهى رصيد المحادثة',
    'اكتمل حد 1000 كلمة. لتجديد المحادثة ادفع 200 ريال عن حصتك، أو 400 ريال لتغطية رسوم الطرفين وفتح المحادثة لكليكما.',
    'chat_renewal_required',
    p_conversation_id
  FROM public.conversation_members cm
  WHERE cm.conversation_id = p_conversation_id;
END;
$;

-- If any legacy conversation already consumed its full quota, lock it and
-- create its first renewal request during migration rather than allowing bypass.
DO $
DECLARE v_row record;
BEGIN
  FOR v_row IN SELECT id FROM public.conversations WHERE is_open = true AND word_count_used >= word_limit LOOP
    PERFORM public.start_conversation_renewal(v_row.id);
  END LOOP;
END;
$;

CREATE OR REPLACE FUNCTION public.enforce_conversation_message_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
  ) THEN
    RAISE EXCEPTION 'Sender is not a member of this conversation';
  END IF;

  IF COALESCE(NEW.message_type, 'text') = 'text' AND btrim(NEW.body) <> '' THEN
    v_count := cardinality(regexp_split_to_array(btrim(NEW.body), E'\\s+'));
  END IF;

  IF v_count > 0 AND v_used + v_count > v_limit THEN
    PERFORM public.start_conversation_renewal(NEW.conversation_id);
    RETURN NULL;
  END IF;

  UPDATE public.conversations
  SET word_count_used = word_count_used + v_count
  WHERE id = NEW.conversation_id;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_conversation_when_quota_reached()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used integer;
  v_limit integer;
BEGIN
  IF COALESCE(NEW.message_type, 'text') <> 'text' THEN RETURN NEW; END IF;
  SELECT word_count_used, word_limit INTO v_used, v_limit
  FROM public.conversations WHERE id = NEW.conversation_id;
  IF v_used >= v_limit THEN
    PERFORM public.start_conversation_renewal(NEW.conversation_id);
  END IF;
  RETURN NEW;
END;
$$;

-- Retire the original cumulative trigger; it counts historical messages forever and
-- would block every message after a successful renewal.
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
  'One pending renewal per existing conversation; uses the trusted contact-unlock payment flow without deleting messages.';
