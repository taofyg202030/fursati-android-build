-- Respect a job seeker's hide_name choice in the public profile view as well as the seeker directory RPC.
CREATE OR REPLACE FUNCTION private.public_profiles_data()
RETURNS TABLE (
  id uuid,
  role public.account_role,
  display_name text,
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
    p.role,
    CASE
      WHEN p.role = 'job_seeker'::public.account_role AND COALESCE(sp.hide_name, true)
        THEN 'مخفي'
      ELSE p.display_name
    END AS display_name,
    p.city,
    p.avatar_url
  FROM public.profiles AS p
  LEFT JOIN public.account_preferences AS ap ON ap.user_id = p.id
  LEFT JOIN public.job_seeker_profiles AS sp ON sp.user_id = p.id
  WHERE p.is_active = true
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory', 'false') <> 'true';
$function$;
