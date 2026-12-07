-- Contact information is private by default. Payment and mutual approval do not
-- override the data owner's explicit sharing choices.
DROP POLICY IF EXISTS "profiles are visible to authenticated users" ON public.profiles;
CREATE POLICY "users read own profile and admins read all"
  ON public.profiles FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id OR public.is_admin());

-- Keep the public seeker directory to non-sensitive preview fields only.
DROP FUNCTION IF EXISTS public.get_public_seeker_requests();
CREATE FUNCTION public.get_public_seeker_requests()
RETURNS TABLE (
  id uuid,
  profession_name text,
  profession_slug text,
  city text,
  experience_years numeric,
  work_shift text[],
  employment_type text[],
  status text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT r.id, r.profession_name, r.profession_slug, r.city,
         r.experience_years, r.work_shift, r.employment_type,
         r.status, r.published_at
  FROM public.job_seeker_requests r
  WHERE r.status = 'published'
  ORDER BY r.published_at DESC NULLS LAST, r.created_at DESC
  LIMIT 200;
$function$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests() TO anon, authenticated;

-- Retire the legacy detailed seeker view from API clients. The supported
-- directory RPC above returns only preview-safe fields.
ALTER VIEW public.public_job_seekers SET (security_invoker = true);
REVOKE ALL ON public.public_job_seekers FROM anon, authenticated;

-- Respect profile-directory hiding in the safe public profile view.
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT p.id, p.role, p.display_name, p.city, p.avatar_url
FROM public.profiles p
LEFT JOIN public.account_preferences ap ON ap.user_id = p.id
WHERE p.is_active = true
  AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory', 'false') <> 'true';

CREATE OR REPLACE FUNCTION public.get_unlocked_contact_details(p_unlock_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_other_user uuid;
  v_details jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT CASE
           WHEN cu.requester_id = auth.uid() THEN cu.target_user_id
           ELSE cu.requester_id
         END
  INTO v_other_user
  FROM public.contact_unlocks cu
  WHERE cu.id = p_unlock_id
    AND auth.uid() IN (cu.requester_id, cu.target_user_id)
    AND cu.status = 'available'
    AND cu.requester_paid = true
    AND cu.target_paid = true
    AND cu.requester_approved = true
    AND cu.target_approved = true;

  IF v_other_user IS NULL THEN
    RAISE EXCEPTION 'Contact details remain locked until both parties approve and pay';
  END IF;

  SELECT jsonb_build_object(
    'display_name', CASE WHEN COALESCE(ap.privacy_settings ->> 'share_name', 'false') = 'true' THEN p.display_name ELSE NULL END,
    'phone_number', CASE WHEN COALESCE(ap.privacy_settings ->> 'share_phone', 'false') = 'true' THEN p.phone_number ELSE NULL END,
    'email', CASE WHEN COALESCE(ap.privacy_settings ->> 'share_email', 'false') = 'true' THEN p.email ELSE NULL END
  )
  INTO v_details
  FROM public.profiles p
  LEFT JOIN public.account_preferences ap ON ap.user_id = p.id
  WHERE p.id = v_other_user AND p.is_active = true;

  RETURN COALESCE(v_details, '{}'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_unlocked_contact_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unlocked_contact_details(uuid) TO authenticated;

-- A seeker can opt out of interview/contact requests entirely.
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
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = v_user_id AND p.role = 'employer'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.employer_profiles ep
    WHERE ep.user_id = v_user_id AND ep.verification_status = 'verified'
  ) THEN
    RAISE EXCEPTION 'Only verified employers may request interviews';
  END IF;

  SELECT * INTO v_request FROM public.job_seeker_requests
  WHERE id = p_request_id AND status = 'published';
  IF NOT FOUND THEN RAISE EXCEPTION 'Published seeker request not found'; END IF;
  IF v_request.user_id = v_user_id THEN RAISE EXCEPTION 'You cannot request an interview with your own profile'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.account_preferences ap
    WHERE ap.user_id = v_request.user_id
      AND COALESCE(ap.privacy_settings ->> 'allow_contact_requests', 'true') = 'false'
  ) THEN
    RAISE EXCEPTION 'This seeker does not accept contact requests';
  END IF;

  INSERT INTO public.contact_unlocks(
    requester_id, target_user_id, related_job_id, related_seeker_request_id, status
  ) VALUES (
    v_user_id, v_request.user_id, NULL, v_request.id, 'locked'
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_unlock_id;

  v_created := v_unlock_id IS NOT NULL;
  IF v_unlock_id IS NULL THEN
    SELECT id INTO v_unlock_id FROM public.contact_unlocks
    WHERE related_seeker_request_id = p_request_id
      AND LEAST(requester_id, target_user_id) = LEAST(v_user_id, v_request.user_id)
      AND GREATEST(requester_id, target_user_id) = GREATEST(v_user_id, v_request.user_id)
      AND renewal_for_conversation_id IS NULL
    LIMIT 1;
  END IF;
  IF v_unlock_id IS NULL THEN RAISE EXCEPTION 'Could not create or find the interview request'; END IF;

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
        'ترغب %s في مراجعة طلبك المنشور لمهنة %s. راجع الطلب ووافق على التواصل. إذا لم تكن حصتك مدفوعة، يمكنك دفع 200 ريال، أو يمكن لأحد الطرفين دفع 400 ريال عن الطرفين. لا تُكشف بيانات الاتصال إلا بعد اكتمال الرسوم وموافقة الطرفين وموافقتك الصريحة على مشاركة كل بيان.',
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
