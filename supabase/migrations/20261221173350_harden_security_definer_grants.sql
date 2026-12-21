-- Tighten exposed SECURITY DEFINER function privileges without changing application workflows.
BEGIN;

-- Trigger and event-trigger functions are invoked by PostgreSQL triggers, not by PostgREST.
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT n.nspname, p.proname, oidvectortypes(p.proargtypes) AS arg_types
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_type rt ON rt.oid = p.prorettype
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND rt.typname IN ('trigger', 'event_trigger')
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon, authenticated',
      f.nspname, f.proname, f.arg_types
    );
  END LOOP;
END
$$;

-- These functions require an authenticated account; admin RPCs also enforce is_admin() internally.
REVOKE EXECUTE ON FUNCTION public.admin_get_founder_guest_support_messages(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_list_founder_guest_support() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_send_founder_guest_support_message(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_start_support_conversation(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_incoming_contact_requests() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.review_employer_verification(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_employer_verification() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;

-- Keep intentionally public, token-protected founder guest support and public directory RPCs callable by anon.
COMMIT;
