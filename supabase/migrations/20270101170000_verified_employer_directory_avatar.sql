-- Extend the verified employer directory with the public profile avatar.
-- Keep the original RPC unchanged for compatibility with older clients.
CREATE OR REPLACE FUNCTION public.get_verified_employer_directory_with_avatar()
RETURNS TABLE (
  employer_id uuid,
  organization_name text,
  organization_type text,
  description text,
  city text,
  avatar_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    p.id,
    COALESCE(
      NULLIF(btrim(ep.organization_name), ''),
      NULLIF(btrim(p.display_name), ''),
      'مؤسسة موثقة'
    ),
    ep.organization_type,
    ep.description,
    p.city,
    p.avatar_url
  FROM public.employer_profiles ep
  JOIN public.profiles p ON p.id = ep.user_id
  WHERE ep.verification_status = 'verified'
    AND p.role = 'employer'
    AND p.is_active = true
  ORDER BY COALESCE(
    NULLIF(btrim(ep.organization_name), ''),
    p.display_name
  );
$function$;

REVOKE ALL ON FUNCTION public.get_verified_employer_directory_with_avatar()
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_verified_employer_directory_with_avatar()
TO anon, authenticated;
