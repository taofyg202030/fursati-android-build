-- Public previews reveal only profession, city, experience and work preferences.
-- Full profile/contact data is returned only after both sides have paid and approved.
REVOKE SELECT (skills, bio, profession_fields)
  ON public.job_seeker_requests FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_seeker_requests()
RETURNS TABLE (
  id uuid,
  profession_name text,
  profession_slug text,
  city text,
  experience_years numeric,
  work_shift text[],
  employment_type text[],
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.id, r.profession_name, r.profession_slug, r.city,
         r.experience_years, r.work_shift, r.employment_type, r.published_at
  FROM public.job_seeker_requests r
  WHERE r.status = 'published'
  ORDER BY r.published_at DESC NULLS LAST
  LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_unlocked_contact_details(p_unlock_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
    'display_name', p.display_name,
    'phone_number', p.phone_number,
    'email', p.email
  )
  INTO v_details
  FROM public.profiles p
  WHERE p.id = v_other_user AND p.is_active = true;

  RETURN COALESCE(v_details, '{}'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_unlocked_contact_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_unlocked_contact_details(uuid) TO authenticated;
