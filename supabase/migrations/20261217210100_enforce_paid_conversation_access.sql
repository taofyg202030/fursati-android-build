-- Disable new free-direct employer conversations without deleting legacy records.
CREATE OR REPLACE FUNCTION public.block_free_direct_contact_unlock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.contact_mode IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Free direct employer contact is disabled; paid contact is required';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.block_free_direct_contact_unlock()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS block_free_direct_contact_unlock_before_write
ON public.contact_unlocks;

CREATE TRIGGER block_free_direct_contact_unlock_before_write
BEFORE INSERT OR UPDATE OF contact_mode
ON public.contact_unlocks
FOR EACH ROW
EXECUTE FUNCTION public.block_free_direct_contact_unlock();

-- Keep the old RPC signature for compatibility, but disable its behavior.
CREATE OR REPLACE FUNCTION public.request_free_employer_contact(p_employer_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Free direct employer contact is disabled; use the paid contact flow';
END;
$function$;

REVOKE ALL ON FUNCTION public.request_free_employer_contact(uuid)
FROM PUBLIC, anon, authenticated;

-- Enforce paid access for every inserted message while preserving
-- the existing 1000-word quota and renewal behavior.
CREATE OR REPLACE FUNCTION public.enforce_conversation_message_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_limit integer;
  v_used integer;
  v_open boolean;
  v_unlock_id uuid;
  v_contact_mode text;
  v_status text;
  v_requester_paid boolean;
  v_target_paid boolean;
  v_requester_approved boolean;
  v_target_approved boolean;
  v_count integer := 0;
BEGIN
  SELECT word_limit, word_count_used, is_open, contact_unlock_id
  INTO v_limit, v_used, v_open, v_unlock_id
  FROM public.conversations
  WHERE id = NEW.conversation_id
  FOR UPDATE;

  IF NOT FOUND OR NOT v_open THEN
    RAISE EXCEPTION 'This conversation is not open';
  END IF;

  SELECT contact_mode, status, requester_paid, target_paid,
         requester_approved, target_approved
  INTO v_contact_mode, v_status, v_requester_paid, v_target_paid,
       v_requester_approved, v_target_approved
  FROM public.contact_unlocks
  WHERE id = v_unlock_id;

  IF NOT FOUND
     OR v_contact_mode IS DISTINCT FROM 'paid'
     OR v_status IS DISTINCT FROM 'available'
     OR v_requester_paid IS DISTINCT FROM true
     OR v_target_paid IS DISTINCT FROM true
     OR v_requester_approved IS DISTINCT FROM true
     OR v_target_approved IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Paid contact and approval from both participants are required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members
    WHERE conversation_id = NEW.conversation_id
      AND user_id = NEW.sender_id
  ) OR NEW.sender_id <> auth.uid() THEN
    RAISE EXCEPTION 'Sender is not an authenticated member of this conversation';
  END IF;

  IF COALESCE(NEW.message_type, 'text') = 'text'
     AND btrim(NEW.body) <> '' THEN
    v_count := cardinality(regexp_split_to_array(btrim(NEW.body), '\s+'));
  END IF;

  IF v_count > 0 AND v_used + v_count > v_limit THEN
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

-- Replace the permissive message insert policy with paid-access checks.
DROP POLICY IF EXISTS "open conversation members send messages"
ON public.messages;

CREATE POLICY "open conversation members send messages" ON public.messages
FOR INSERT
TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND EXISTS (
    SELECT 1
    FROM public.conversations c
    JOIN public.conversation_members cm
      ON cm.conversation_id = c.id
    JOIN public.contact_unlocks cu
      ON cu.id = c.contact_unlock_id
    WHERE c.id = messages.conversation_id
      AND c.is_open = true
      AND cm.user_id = auth.uid()
      AND cu.contact_mode = 'paid'
      AND cu.status = 'available'
      AND cu.requester_paid = true
      AND cu.target_paid = true
      AND cu.requester_approved = true
      AND cu.target_approved = true
  )
);