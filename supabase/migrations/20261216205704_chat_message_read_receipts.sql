-- Message read receipts and unread counters for WhatsApp-style chat lists.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS read_at timestamptz;

CREATE INDEX IF NOT EXISTS messages_unread_by_conversation_idx
  ON public.messages (conversation_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE OR REPLACE FUNCTION public.mark_conversation_messages_read(p_conversation_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_updated integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.conversation_members cm
    WHERE cm.conversation_id = p_conversation_id
      AND cm.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION 'Only conversation participants may mark messages as read';
  END IF;

  UPDATE public.messages
  SET read_at = now()
  WHERE conversation_id = p_conversation_id
    AND sender_id <> v_user_id
    AND read_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_conversation_messages_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_conversation_messages_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_conversation_unread_counts(p_conversation_ids uuid[])
RETURNS TABLE(conversation_id uuid, unread_count integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    m.conversation_id,
    count(*)::integer
  FROM public.messages m
  JOIN public.conversation_members cm
    ON cm.conversation_id = m.conversation_id
   AND cm.user_id = auth.uid()
  WHERE m.conversation_id = ANY(COALESCE(p_conversation_ids, ARRAY[]::uuid[]))
    AND m.sender_id <> auth.uid()
    AND m.read_at IS NULL
  GROUP BY m.conversation_id;
$function$;

REVOKE ALL ON FUNCTION public.get_conversation_unread_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_conversation_unread_counts(uuid[]) TO authenticated;
