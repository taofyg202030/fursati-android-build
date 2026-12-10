-- Respect hidden seeker names in conversation headers and never auto-disclose phone numbers.
CREATE OR REPLACE FUNCTION public.get_conversation_participant_profiles(p_conversation_ids uuid[])
RETURNS TABLE (
  conversation_id uuid,
  user_id uuid,
  display_name text,
  avatar_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    cm.conversation_id,
    p.id,
    CASE
      WHEN p.role = 'job_seeker'::public.account_role AND COALESCE(sp.hide_name, true)
        THEN 'مخفي'
      ELSE p.display_name
    END AS display_name,
    p.avatar_url
  FROM public.conversation_members AS mine
  JOIN public.conversation_members AS cm
    ON cm.conversation_id = mine.conversation_id
   AND cm.user_id <> auth.uid()
  JOIN public.profiles AS p ON p.id = cm.user_id
  LEFT JOIN public.job_seeker_profiles AS sp ON sp.user_id = p.id
  WHERE mine.user_id = auth.uid()
    AND mine.conversation_id = ANY(COALESCE(p_conversation_ids, ARRAY[]::uuid[]));
$function$;

CREATE OR REPLACE FUNCTION public.get_unlocked_contact_details(p_unlock_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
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

  IF v_unlock.status <> 'available'
     OR NOT v_unlock.requester_paid
     OR NOT v_unlock.target_paid
     OR NOT v_unlock.requester_approved
     OR NOT v_unlock.target_approved THEN
    RAISE EXCEPTION 'Contact details remain locked until both payments and approvals are complete';
  END IF;

  v_other_user_id := CASE
    WHEN v_user_id = v_unlock.requester_id THEN v_unlock.target_user_id
    ELSE v_unlock.requester_id
  END;

  SELECT jsonb_build_object(
    'display_name', CASE
      WHEN COALESCE(ap.privacy_settings ->> 'share_name', 'false') = 'true' THEN p.display_name
      ELSE NULL
    END,
    -- Phone numbers are never returned automatically. The owner may choose to send one in chat.
    'phone_number', NULL::text,
    'email', CASE
      WHEN COALESCE(ap.privacy_settings ->> 'share_email', 'false') = 'true' THEN p.email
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
