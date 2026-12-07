-- Notify the published seeker when a verified employer requests an interview.
-- The RPC exposes only safe employer/request metadata to the target participant.
CREATE OR REPLACE FUNCTION public.get_incoming_contact_requests()
RETURNS TABLE (
  id uuid,
  requester_id uuid,
  organization_name text,
  profession_name text,
  requester_paid boolean,
  target_paid boolean,
  requester_approved boolean,
  target_approved boolean,
  status text,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT
    cu.id,
    cu.requester_id,
    COALESCE(NULLIF(ep.organization_name, ''), NULLIF(p.display_name, ''), 'جهة عمل') AS organization_name,
    COALESCE(r.profession_name, 'مهنة غير محددة') AS profession_name,
    cu.requester_paid,
    cu.target_paid,
    cu.requester_approved,
    cu.target_approved,
    cu.status,
    cu.created_at
  FROM public.contact_unlocks cu
  JOIN public.profiles p ON p.id = cu.requester_id
  LEFT JOIN public.employer_profiles ep ON ep.user_id = cu.requester_id
  LEFT JOIN public.job_seeker_requests r ON r.id = cu.related_seeker_request_id
  WHERE cu.target_user_id = auth.uid()
    AND cu.related_seeker_request_id IS NOT NULL
    AND cu.renewal_for_conversation_id IS NULL
    AND cu.status = 'locked'
  ORDER BY cu.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.get_incoming_contact_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_incoming_contact_requests() TO authenticated;

CREATE OR REPLACE FUNCTION public.request_seeker_interview(p_request_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_request public.job_seeker_requests%rowtype;
  v_user_id uuid := auth.uid();
  v_unlock_id uuid;
  v_created boolean := false;
  v_organization_name text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = v_user_id AND p.role = 'employer'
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
  )
  VALUES (
    v_user_id, v_request.user_id, NULL, v_request.id, 'locked'
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_unlock_id;

  v_created := v_unlock_id IS NOT NULL;

  IF v_unlock_id IS NULL THEN
    SELECT id INTO v_unlock_id
    FROM public.contact_unlocks
    WHERE related_seeker_request_id = p_request_id
      AND LEAST(requester_id, target_user_id) = LEAST(v_user_id, v_request.user_id)
      AND GREATEST(requester_id, target_user_id) = GREATEST(v_user_id, v_request.user_id)
      AND renewal_for_conversation_id IS NULL
    LIMIT 1;
  END IF;

  IF v_unlock_id IS NULL THEN
    RAISE EXCEPTION 'Could not create or find the interview request';
  END IF;

  IF v_created OR NOT EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.user_id = v_request.user_id
      AND n.kind = 'contact_request_received'
      AND n.related_id = v_unlock_id
  ) THEN
    SELECT COALESCE(NULLIF(ep.organization_name, ''), NULLIF(p.display_name, ''), 'جهة عمل')
    INTO v_organization_name
    FROM public.profiles p
    LEFT JOIN public.employer_profiles ep ON ep.user_id = p.id
    WHERE p.id = v_user_id;

    INSERT INTO public.notifications(user_id, title, body, kind, related_id)
    VALUES (
      v_request.user_id,
      'طلب مقابلة من جهة عمل',
      format(
        'ترغب %s في مراجعة طلبك المنشور لمهنة %s. راجع الطلب ووافق على التواصل. إذا لم تكن حصتك مدفوعة، يمكنك دفع 200 ريال، أو يمكن لأحد الطرفين دفع 400 ريال عن الطرفين. لا تُكشف بيانات الاتصال قبل اكتمال الدفع وموافقة الطرفين.',
        COALESCE(v_organization_name, 'جهة عمل'),
        COALESCE(v_request.profession_name, 'المهنة')
      ),
      'contact_request_received',
      v_unlock_id
    );
  END IF;

  RETURN v_unlock_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.request_seeker_interview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_seeker_interview(uuid) TO authenticated;

COMMENT ON FUNCTION public.get_incoming_contact_requests() IS
  'Returns safe incoming interview request metadata only to the target seeker; never returns contact details.';
