-- Repair public seeker listing RPC and allow the platform administrator to use
-- their own seeker profile without changing or downgrading the admin account role.
-- Additive and idempotent: existing profiles, requests and payment history are preserved.

CREATE TABLE IF NOT EXISTS public.account_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  privacy_settings jsonb NOT NULL DEFAULT '{"hide_profile_from_directory":false,"show_online_status":false,"read_receipts":true,"allow_contact_requests":true}'::jsonb,
  notification_settings jsonb NOT NULL DEFAULT '{"applications":true,"application_updates":true,"messages":true,"contact_requests":true,"payments":true,"verification":true,"marketing":false,"email":false}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_preferences_privacy_object CHECK (jsonb_typeof(privacy_settings) = 'object'),
  CONSTRAINT account_preferences_notifications_object CHECK (jsonb_typeof(notification_settings) = 'object')
);

ALTER TABLE public.account_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_preferences FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.account_preferences TO authenticated;

DROP POLICY IF EXISTS "Users read own account preferences" ON public.account_preferences;
CREATE POLICY "Users read own account preferences"
  ON public.account_preferences FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own account preferences" ON public.account_preferences;
CREATE POLICY "Users insert own account preferences"
  ON public.account_preferences FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own account preferences" ON public.account_preferences;
CREATE POLICY "Users update own account preferences"
  ON public.account_preferences FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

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
  skills text[],
  bio text,
  profession_fields jsonb,
  status text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    r.id,
    r.profession_name,
    r.profession_slug,
    r.city,
    r.experience_years,
    r.work_shift,
    r.employment_type,
    r.skills,
    r.bio,
    r.profession_fields,
    r.status,
    r.published_at
  FROM public.job_seeker_requests AS r
  WHERE r.status = 'published'
  ORDER BY r.published_at DESC NULLS LAST, r.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests() TO anon, authenticated;

-- Ensure draft retrieval is available to signed-in owners only.
CREATE OR REPLACE FUNCTION public.get_my_seeker_request_drafts()
RETURNS TABLE (id uuid, profession_name text, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.id, r.profession_name, r.created_at
  FROM public.job_seeker_requests AS r
  WHERE r.user_id = auth.uid() AND r.status = 'draft'
  ORDER BY r.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_my_seeker_request_drafts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_seeker_request_drafts() TO authenticated;

-- The admin retains role=admin for administration, but may publish a seeker
-- request only when an explicit seeker profile exists for that same account.
DROP POLICY IF EXISTS "seekers create own work request drafts" ON public.job_seeker_requests;
CREATE POLICY "seekers create own work request drafts"
  ON public.job_seeker_requests FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'draft'
    AND (
      EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'job_seeker')
      OR (
        public.is_admin()
        AND EXISTS (SELECT 1 FROM public.job_seeker_profiles sp WHERE sp.user_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "seekers update own work request drafts" ON public.job_seeker_requests;
CREATE POLICY "seekers update own work request drafts"
  ON public.job_seeker_requests FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid() AND status = 'draft'
    AND (
      EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'job_seeker')
      OR (
        public.is_admin()
        AND EXISTS (SELECT 1 FROM public.job_seeker_profiles sp WHERE sp.user_id = auth.uid())
      )
    )
  )
  WITH CHECK (
    user_id = auth.uid() AND status = 'draft'
    AND (
      EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'job_seeker')
      OR (
        public.is_admin()
        AND EXISTS (SELECT 1 FROM public.job_seeker_profiles sp WHERE sp.user_id = auth.uid())
      )
    )
  );

COMMENT ON FUNCTION public.get_public_seeker_requests() IS
  'Returns only published, non-contact seeker request fields; excludes user IDs and private contact details.';
