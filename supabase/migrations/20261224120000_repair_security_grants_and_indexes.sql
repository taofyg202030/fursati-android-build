-- Restore anon execution for the is_admin() helper used by PUBLIC RLS policies.
-- The helper returns false for anonymous sessions because auth.uid() is NULL.
-- Manual wallet payments must be reviewed one record at a time, never in bulk.
BEGIN;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

DO $migration$
BEGIN
  IF to_regprocedure('public.approve_all_pending_manual_wallet_payments()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.approve_all_pending_manual_wallet_payments() FROM PUBLIC, anon, authenticated';
  END IF;
END;
$migration$;

COMMIT;
