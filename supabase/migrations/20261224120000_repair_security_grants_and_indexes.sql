-- Restore anon execution for the is_admin() helper used by PUBLIC RLS policies.
-- The helper returns false for anonymous sessions because auth.uid() is NULL.
-- Existing equivalent applications/notifications indexes are retained; do not duplicate them.
BEGIN;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

COMMIT;
