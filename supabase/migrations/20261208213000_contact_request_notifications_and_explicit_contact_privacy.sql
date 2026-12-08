-- Notify a published job seeker when a verified employer requests an interview.
-- Contact details are returned only when the other participant explicitly enables each privacy field.
CREATE OR REPLACE FUNCTION public.request_seeker_interview(p_request_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_request public.job_seeker_requests%rowtype;
  v_user_id uuid := auth.uid();
  v_unlock_id uuid;
  v_org_name text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_user_id AND p.role = 'employer'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.employer_profiles ep
    WHERE ep.user_id = v_user_id AND ep.verification_status = 'verified'
  ) THEN
    RAISE EXCEPTION 'Only verified employers may request interviews';
  END IF;

  SELECT * INTO v_request
  FROM public.job_seeker_requests
  WHERE id = p_request_id AND status = 'published';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Published seeker request not found';
  END IF;

  IF v_request.user_id = v_user_id THEN
    RAISE EXCEPTION 'You cannot request an interview with your own profile';
  END IF;

  INSERT INTO public.contact_unlocks(
    requester_id, target_user_id, related_job_id, related_seeker_request_id, status
  ) VALUES (
    v_user_id, v_request.user_id, NULL, v_request.id, 'locked'
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_unlock_id;

  IF v_unlock_id IS NULL THEN
    SELECT id INTO v_unlock_id
    FROM public.contact_unlocks
    WHERE related_seeker_request_id = p_request_id
      AND LEAST(requester_id, target_user_id) = LEAST(v_user_id, v_request.user_id)
      AND GREATEST(requester_id, target_user_id) = GREATEST(v_user_id, v_request.user_id)
    ORDER BY created_at DESC
    LIMIT 1;
  ELSE
    SELECT COALESCE(NULLIF(ep.organization_name, ''), NULLIF(p.display_name, ''), 'مؤسسة أو جهة عمل')
    INTO v_org_name
    FROM public.profiles p
    LEFT JOIN public.employer_profiles ep ON ep.user_id = p.id
    WHERE p.id = v_user_id;

    IF COALESCE((
      SELECT ap.notification_settings ->> 'contact_requests'
      FROM public.account_preferences ap
      WHERE ap.user_id = v_request.user_id
    ), 'true') <> 'false' THEN
      INSERT INTO public.notifications(user_id, title, body, kind, related_id)
      VALUES (
        v_request.user_id,
        'طلب تواصل من جهة عمل',
        format(
          'ترغب %s في التواصل معك بخصوص طلبك المهني «%s» لتأكيد معلوماتك ومدى ملاءمتك للوظيفة المنشورة. رسوم فتح المحادثة 200 ريال لكل طرف، أو 400 ريال إذا دفعت المؤسسة عن الطرفين. وافق على الطلب وادفع حصتك إذا رغبت. لن يظهر اسمك أو رقم هاتفك أو بريدك إلا إذا سمحت بمشاركة كل بيان من إعدادات الخصوصية.',
          v_org_name,
          v_request.profession_name
        ),
        'contact_request_received',
        v_unlock_id
      );
    END IF;
  END IF;

  IF v_unlock_id IS NULL THEN
    RAISE EXCEPTION 'Could not create or find the interview request';
  END IF;

  RETURN v_unlock_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_seeker_interview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_seeker_interview(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_unlocked_contact_details(p_unlock_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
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
    'phone_number', CASE
      WHEN COALESCE(ap.privacy_settings ->> 'share_phone', 'false') = 'true' THEN p.phone_number
      ELSE NULL
    END,
    'email', CASE
      WHEN COALESCE(ap.privacy_settings ->> 'share_email', 'false') = 'true' THEN p.email
      ELSE NULL
    END
  )
  INTO v_result
  FROM public.profiles p
  LEFT JOIN public.account_preferences ap ON ap.user_id = p.id
  WHERE p.id = v_other_user_id;

  RETURN COALESCE(v_result, '{}'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_unlocked_contact_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unlocked_contact_details(uuid) TO authenticated;
