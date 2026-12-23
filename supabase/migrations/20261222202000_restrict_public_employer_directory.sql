DROP FUNCTION IF EXISTS public.get_verified_employer_directory();

CREATE FUNCTION public.get_verified_employer_directory()
RETURNS TABLE (
  employer_id uuid,
  organization_type text,
  city text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    p.id,
    ep.organization_type,
    p.city
  FROM public.employer_profiles ep
  JOIN public.profiles p ON p.id = ep.user_id
  WHERE ep.verification_status = 'verified'
    AND p.role = 'employer'
    AND p.is_active = true
  ORDER BY ep.organization_type, p.city;
$function$;

REVOKE ALL ON FUNCTION public.get_verified_employer_directory()
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_verified_employer_directory()
TO anon, authenticated;
