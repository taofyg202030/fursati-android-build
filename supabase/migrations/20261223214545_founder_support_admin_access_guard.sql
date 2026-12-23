CREATE OR REPLACE FUNCTION public.admin_get_founder_guest_support_messages(
  p_thread_id uuid
)
RETURNS TABLE(id uuid, sender_role text, body text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.founder_guest_support_conversations c
    WHERE c.id = p_thread_id
      AND c.admin_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Support conversation not found';
  END IF;

  RETURN QUERY
  SELECT m.id, m.sender_role, m.body, m.created_at
  FROM public.founder_guest_support_messages m
  WHERE m.conversation_id = p_thread_id
  ORDER BY m.created_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_founder_guest_support_messages(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_founder_guest_support_messages(uuid)
  TO authenticated;