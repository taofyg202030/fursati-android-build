-- Remove participant approval as an extra gate after both 200 YER shares are verified.
-- Payment review remains enforced by the payment finalizers; rejected contact requests stay closed.
CREATE OR REPLACE FUNCTION public.maybe_open_paid_contact_unlock(p_unlock_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
BEGIN
  SELECT * INTO v_unlock
  FROM public.contact_unlocks
  WHERE id = p_unlock_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_unlock.contact_mode NOT IN ('paid', 'directory_paid')
    OR v_unlock.renewal_for_conversation_id IS NOT NULL
    OR v_unlock.status IS DISTINCT FROM 'locked'
    OR (v_unlock.admin_review_status IS DISTINCT FROM 'pending' AND v_unlock.admin_review_status IS DISTINCT FROM 'approved')
    OR v_unlock.requester_paid IS DISTINCT FROM true
    OR v_unlock.target_paid IS DISTINCT FROM true THEN
    RETURN false;
  END IF;

  INSERT INTO public.conversations(contact_unlock_id, word_limit, is_open)
  VALUES (v_unlock.id, 1000, true)
  ON CONFLICT (contact_unlock_id) DO UPDATE SET is_open = true
  RETURNING id INTO v_conversation_id;

  IF v_conversation_id IS NULL THEN
    SELECT id INTO v_conversation_id
    FROM public.conversations
    WHERE contact_unlock_id = v_unlock.id;
  END IF;

  INSERT INTO public.conversation_members(conversation_id, user_id)
  VALUES (v_conversation_id, v_unlock.requester_id),
         (v_conversation_id, v_unlock.target_user_id)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  UPDATE public.contact_unlocks
  SET status = 'available', updated_at = now()
  WHERE id = v_unlock.id AND status = 'locked';

  RETURN true;
END;
$function$;

DO $migration$
DECLARE
  v_signature text;
  v_def text;
  v_old text := 'IF v_both_paid AND v_unlock.requester_approved AND v_unlock.target_approved THEN';
  v_new text := 'IF v_both_paid AND (v_unlock.admin_review_status <> ''rejected'' OR v_unlock.renewal_for_conversation_id IS NOT NULL) THEN';
  v_already text := 'IF v_unlock.requester_paid AND v_unlock.target_paid';
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.finalize_esaalat_payment(uuid,text,text,timestamptz)',
    'public.finalize_manual_wallet_payment(uuid,text,text,timestamptz)'
  ]
  LOOP
    SELECT pg_get_functiondef(v_signature::regprocedure) INTO v_def;
    IF position(v_old IN v_def) > 0 THEN
      v_def := replace(v_def, v_old, v_new);
    ELSIF position(v_already IN v_def) = 0
      OR position('admin_review_status' IN v_def) = 0 THEN
      RAISE EXCEPTION 'Unexpected finalizer structure for %; migration aborted safely', v_signature;
    END IF;
    EXECUTE v_def;
  END LOOP;
END;
$migration$;

DROP POLICY IF EXISTS "open conversation members send messages" ON public.messages;
CREATE POLICY "open conversation members send messages"
ON public.messages
FOR INSERT
TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND EXISTS (
    SELECT 1
    FROM public.conversations c
    JOIN public.conversation_members cm ON cm.conversation_id = c.id
    JOIN public.contact_unlocks cu ON cu.id = c.contact_unlock_id
    WHERE c.id = messages.conversation_id
      AND c.is_open = true
      AND cm.user_id = auth.uid()
      AND cu.contact_mode IN ('paid', 'directory_paid')
      AND cu.status = 'available'
      AND cu.admin_review_status IN ('pending', 'approved')
      AND cu.requester_paid = true
      AND cu.target_paid = true
  )
);

CREATE OR REPLACE FUNCTION public.get_unlocked_seeker_profile_details(p_unlock_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
  v_other_user_id uuid;
  v_other_role public.account_role;
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_unlock FROM public.contact_unlocks WHERE id = p_unlock_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contact request not found'; END IF;

  IF v_user_id NOT IN (v_unlock.requester_id, v_unlock.target_user_id) THEN
    RAISE EXCEPTION 'Only contact request participants may view seeker details';
  END IF;

  SELECT c.id INTO v_conversation_id
  FROM public.conversations AS c
  JOIN public.conversation_members AS cm
    ON cm.conversation_id = c.id AND cm.user_id = v_user_id
  WHERE c.contact_unlock_id = p_unlock_id AND c.is_open = true
  LIMIT 1;

  IF v_conversation_id IS NULL
     OR v_unlock.status <> 'available'
     OR v_unlock.admin_review_status = 'rejected'
     OR NOT v_unlock.requester_paid
     OR NOT v_unlock.target_paid THEN
    RAISE EXCEPTION 'Seeker details remain locked until the paid conversation is open';
  END IF;

  v_other_user_id := CASE
    WHEN v_user_id = v_unlock.requester_id THEN v_unlock.target_user_id
    ELSE v_unlock.requester_id
  END;

  SELECT role INTO v_other_role FROM public.profiles WHERE id = v_other_user_id;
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
