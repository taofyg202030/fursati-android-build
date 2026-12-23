-- In chat headers, expose a seeker's name only after explicit share_name consent.
CREATE OR REPLACE FUNCTION public.get_conversation_participant_profiles(p_conversation_ids uuid[])
RETURNS TABLE (
  conversation_id uuid,
  user_id uuid,
  display_name text,
  avatar_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    cm.conversation_id,
    p.id,
    CASE
      WHEN p.role = 'job_seeker'::public.account_role
       AND COALESCE(ap.privacy_settings ->> 'share_name', 'false') <> 'true'
        THEN 'مخفي'
      ELSE p.display_name
    END AS display_name,
    p.avatar_url
  FROM public.conversation_members AS mine
  JOIN public.conversation_members AS cm
    ON cm.conversation_id = mine.conversation_id
   AND cm.user_id <> auth.uid()
  JOIN public.profiles AS p ON p.id = cm.user_id
  LEFT JOIN public.account_preferences AS ap ON ap.user_id = p.id
  WHERE mine.user_id = auth.uid()
    AND mine.conversation_id = ANY(COALESCE(p_conversation_ids, ARRAY[]::uuid[]));
$function$;
