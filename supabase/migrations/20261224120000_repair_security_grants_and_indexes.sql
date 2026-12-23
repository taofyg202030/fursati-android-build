-- Restore authenticated execution of the admin helper and preserve the indexes
-- removed by 20261221173440 when no equivalent idx_* index exists.
BEGIN;

-- is_admin() is referenced by authenticated RLS policies throughout the schema.
-- Allow anon and authenticated roles to evaluate RLS policies that reference it;
-- anon has no authenticated uid, so the function returns false for public sessions.
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

-- Recreate equivalent indexes under distinct names so the application retains
-- the lookup performance previously provided by the original indexes.
CREATE INDEX IF NOT EXISTS fursati_applications_applicant_created_at_idx
  ON public.applications (applicant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS fursati_notifications_user_created_at_idx
  ON public.notifications (user_id, created_at DESC);

COMMIT;
