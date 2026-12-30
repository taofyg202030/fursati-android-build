-- Participant approval flags are no longer a prerequisite for sending paid chat messages.
-- Keep all other guards: open conversation, paid mode, available status, both paid shares,
-- and authenticated conversation membership.
DO $migration$
DECLARE
  v_def text;
  v_old text := E'     OR v_requester_approved IS DISTINCT FROM true\n     OR v_target_approved IS DISTINCT FROM true';
BEGIN
  SELECT pg_get_functiondef('public.enforce_conversation_message_rules()'::regprocedure)
  INTO v_def;

  IF position(v_old IN v_def) > 0 THEN
    v_def := replace(v_def, v_old, '');
  ELSIF position('v_requester_approved IS DISTINCT FROM true' IN v_def) = 0
    AND position('v_target_approved IS DISTINCT FROM true' IN v_def) = 0 THEN
    RAISE NOTICE 'Message guard already has no participant-approval gate';
  ELSE
    RAISE EXCEPTION 'Unexpected message guard approval conditions; migration aborted';
  END IF;

  v_def := replace(
    v_def,
    'Paid contact and approval from both participants are required',
    'Both participant shares must be paid before messaging'
  );

  EXECUTE v_def;
END;
$migration$;

-- Contact details must also require a live open conversation and both verified shares.
-- Preserve participant authorization, name/email privacy, and never expose phone automatically.
CREATE OR REPLACE FUNCTION public.get_unlocked_contact_details(p_unlock_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_unlock public.contact_unlocks%rowtype;
  v_other_user_id uuid;
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_unlock
  FROM public.contact_unlocks
  WHERE id = p_unlock_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contact request not found';
  END IF;

  IF v_user_id NOT IN (v_unlock.requester_id, v_unlock.target_user_id) THEN
    RAISE EXCEPTION 'Only contact request participants may view contact details';
  END IF;

  IF v_unlock.status IS DISTINCT FROM 'available'
     OR v_unlock.admin_review_status = 'rejected'
     OR v_unlock.requester_paid IS DISTINCT FROM true
     OR v_unlock.target_paid IS DISTINCT FROM true
     OR NOT EXISTS (
       SELECT 1
       FROM public.conversations c
       JOIN public.conversation_members cm
         ON cm.conversation_id = c.id
       WHERE c.contact_unlock_id = p_unlock_id
         AND c.is_open = true
         AND cm.user_id = v_user_id
     ) THEN
    RAISE EXCEPTION 'Contact details remain locked until both payments are confirmed and the conversation is open';
  END IF;

  v_other_user_id := CASE
    WHEN v_user_id = v_unlock.requester_id THEN v_unlock.target_user_id
    ELSE v_unlock.requester_id
  END;

  SELECT jsonb_build_object(
    'display_name', CASE
      WHEN COALESCE(ap.privacy_settings ->> 'share_name', 'false') = 'true'
        THEN p.display_name
      ELSE NULL
    END,
    'phone_number', NULL::text,
    'email', CASE
      WHEN COALESCE(ap.privacy_settings ->> 'share_email', 'false') = 'true'
        THEN p.email
      ELSE NULL
    END
  )
  INTO v_result
  FROM public.profiles AS p
  LEFT JOIN public.account_preferences AS ap ON ap.user_id = p.id
  WHERE p.id = v_other_user_id;

  RETURN COALESCE(v_result, '{}'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_unlocked_contact_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unlocked_contact_details(uuid) TO authenticated;

-- Remove the now-unused approval columns from the trigger's local read set.
DO $migration$
DECLARE
  v_def text;
  v_decl text := E'  v_requester_approved boolean;\n  v_target_approved boolean;\n';
  v_select text := E'  SELECT contact_mode, status, requester_paid, target_paid,\n         requester_approved, target_approved\n  INTO v_contact_mode, v_status, v_requester_paid, v_target_paid,\n       v_requester_approved, v_target_approved';
  v_select_new text := E'  SELECT contact_mode, status, requester_paid, target_paid\n  INTO v_contact_mode, v_status, v_requester_paid, v_target_paid';
BEGIN
  SELECT pg_get_functiondef('public.enforce_conversation_message_rules()'::regprocedure)
  INTO v_def;

  IF position(v_select IN v_def) > 0 THEN
    v_def := replace(v_def, v_select, v_select_new);
  ELSIF position('requester_approved, target_approved' IN v_def) > 0 THEN
    RAISE EXCEPTION 'Unexpected message guard approval SELECT; migration aborted';
  END IF;

  v_def := replace(v_def, v_decl, '');
  EXECUTE v_def;
END;
$migration$;
