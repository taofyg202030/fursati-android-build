-- Keep the implementation schema inaccessible to API roles.
-- The public wrapper is SECURITY DEFINER but returns only the whitelisted public directory columns.
REVOKE ALL ON FUNCTION private.get_public_seeker_requests() FROM PUBLIC, anon, authenticated;
REVOKE USAGE ON SCHEMA private FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_seeker_requests()
RETURNS TABLE (
  id uuid,
  display_name text,
  age smallint,
  work_capabilities text,
  profession text,
  city text,
  education text,
  experience_summary text,
  experience_years numeric,
  previous_work text,
  status text,
  published_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT * FROM private.get_public_seeker_requests();
$function$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests() TO anon, authenticated;
