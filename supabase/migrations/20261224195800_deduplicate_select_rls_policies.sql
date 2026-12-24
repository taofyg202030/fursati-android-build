-- Keep the same effective access while avoiding duplicate permissive SELECT policies.
-- Admin access remains granted by the existing ALL policies or the dedicated admin policy.

DROP POLICY IF EXISTS "members view membership" ON public.conversation_members;
CREATE POLICY "members view membership"
ON public.conversation_members
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "conversation participants view conversations" ON public.conversations;
CREATE POLICY "conversation participants view conversations"
ON public.conversations
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.conversation_members AS cm
    WHERE cm.conversation_id = conversations.id
      AND cm.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "employers read own verification profile" ON public.employer_profiles;
CREATE POLICY "employers read own verification profile"
ON public.employer_profiles
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "active categories are public" ON public.job_categories;
CREATE POLICY "active categories are public"
ON public.job_categories
FOR SELECT TO public
USING (is_active = true);
