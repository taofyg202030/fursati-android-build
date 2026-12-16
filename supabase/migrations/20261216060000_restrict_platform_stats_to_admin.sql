-- Restrict all aggregate platform statistics to active administrators.
-- The frontend already hides these cards, but the old RPC was executable by anon.
CREATE OR REPLACE FUNCTION public.get_public_platform_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'total_members', (SELECT count(*) FROM public.profiles WHERE is_active = true),
    'job_seekers', (SELECT count(*) FROM public.profiles WHERE is_active = true AND role = 'job_seeker'),
    'employers', (SELECT count(*) FROM public.profiles WHERE is_active = true AND role = 'employer'),
    'verified_employers', (SELECT count(*) FROM public.employer_profiles WHERE verification_status = 'verified'),
    'published_jobs', (SELECT count(*) FROM public.jobs WHERE status = 'published'),
    'applications', (SELECT count(*) FROM public.applications)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_public_platform_stats() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_public_platform_stats() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_public_platform_stats() TO authenticated, service_role;
