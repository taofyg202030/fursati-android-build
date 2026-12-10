-- Reveal additional seeker CV details only to the other participant in an open, fully paid and mutually approved conversation.
-- Phone numbers are deliberately excluded: the owner must send a phone number manually in chat if they choose.
CREATE OR REPLACE FUNCTION public.get_unlocked_seeker_profile_details(p_unlock_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
  v_other_user_id uuid;
  v_other_role public.account_role;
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
    RAISE EXCEPTION 'Only contact request participants may view seeker details';
  END IF;

  SELECT c.id INTO v_conversation_id
  FROM public.conversations AS c
  JOIN public.conversation_members AS cm
    ON cm.conversation_id = c.id AND cm.user_id = v_user_id
  WHERE c.contact_unlock_id = p_unlock_id
    AND c.is_open = true
  LIMIT 1;

  IF v_conversation_id IS NULL
     OR v_unlock.status <> 'available'
     OR NOT v_unlock.requester_paid
     OR NOT v_unlock.target_paid
     OR NOT v_unlock.requester_approved
     OR NOT v_unlock.target_approved THEN
    RAISE EXCEPTION 'Seeker details remain locked until the conversation is open after both payments and approvals';
  END IF;

  v_other_user_id := CASE
    WHEN v_user_id = v_unlock.requester_id THEN v_unlock.target_user_id
    ELSE v_unlock.requester_id
  END;

  SELECT role INTO v_other_role
  FROM public.profiles
  WHERE id = v_other_user_id;

  IF v_other_role <> 'job_seeker'::public.account_role THEN
    RETURN jsonb_build_object('available', false);
  END IF;

  SELECT jsonb_build_object(
    'available', true,
    'bio', sp.bio,
    'skills', to_jsonb(COALESCE(sp.skills, ARRAY[]::text[])),
    'work_shift', to_jsonb(COALESCE(sp.work_shift, ARRAY[]::text[])),
    'employment_type', to_jsonb(COALESCE(sp.employment_type, ARRAY[]::text[])),
    'profession_fields', COALESCE(sp.profession_fields, '{}'::jsonb),
    'previous_work', sp.previous_work,
    'profession', sp.profession,
    'age', sp.age,
    'experience_years', sp.experience_years,
    'display_name', CASE
      WHEN COALESCE(ap.privacy_settings ->> 'share_name', 'false') = 'true'
        THEN p.display_name
      ELSE NULL
    END
  )
  INTO v_result
  FROM public.job_seeker_profiles AS sp
  JOIN public.profiles AS p ON p.id = sp.user_id
  LEFT JOIN public.account_preferences AS ap ON ap.user_id = p.id
  WHERE sp.user_id = v_other_user_id;

  RETURN COALESCE(v_result, jsonb_build_object('available', false));
END;
$function$;

REVOKE ALL ON FUNCTION public.get_unlocked_seeker_profile_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unlocked_seeker_profile_details(uuid) TO authenticated;
