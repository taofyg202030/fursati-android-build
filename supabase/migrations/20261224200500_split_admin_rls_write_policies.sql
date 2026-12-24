-- Avoid ALL policies overlapping SELECT policies while preserving admin access.
-- conversation_members
DROP POLICY IF EXISTS "admins manage membership" ON public.conversation_members;
CREATE POLICY "admins insert membership" ON public.conversation_members
  FOR INSERT TO authenticated WITH CHECK (is_admin());
CREATE POLICY "admins update membership" ON public.conversation_members
  FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "admins delete membership" ON public.conversation_members
  FOR DELETE TO authenticated USING (is_admin());

DROP POLICY IF EXISTS "members view membership" ON public.conversation_members;
CREATE POLICY "members view membership" ON public.conversation_members
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()) OR is_admin());

-- conversations
DROP POLICY IF EXISTS "admins manage conversations" ON public.conversations;
CREATE POLICY "admins insert conversations" ON public.conversations
  FOR INSERT TO authenticated WITH CHECK (is_admin());
CREATE POLICY "admins update conversations" ON public.conversations
  FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "admins delete conversations" ON public.conversations
  FOR DELETE TO authenticated USING (is_admin());

DROP POLICY IF EXISTS "conversation participants view conversations" ON public.conversations;
CREATE POLICY "conversation participants view conversations" ON public.conversations
  FOR SELECT TO authenticated USING (
    is_admin() OR EXISTS (
      SELECT 1 FROM public.conversation_members AS cm
      WHERE cm.conversation_id = conversations.id
        AND cm.user_id = (SELECT auth.uid())
    )
  );

-- employer_profiles: one SELECT policy handles both owners and admins.
DROP POLICY IF EXISTS "admins read employer verification profiles" ON public.employer_profiles;
DROP POLICY IF EXISTS "employers read own verification profile" ON public.employer_profiles;
CREATE POLICY "owners and admins read employer verification profiles"
  ON public.employer_profiles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR is_admin());

-- job_categories
DROP POLICY IF EXISTS "admins manage categories" ON public.job_categories;
DROP POLICY IF EXISTS "active categories are public" ON public.job_categories;
CREATE POLICY "active categories are public"
  ON public.job_categories FOR SELECT TO public
  USING (is_active = true OR is_admin());
CREATE POLICY "admins insert categories" ON public.job_categories
  FOR INSERT TO authenticated WITH CHECK (is_admin());
CREATE POLICY "admins update categories" ON public.job_categories
  FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "admins delete categories" ON public.job_categories
  FOR DELETE TO authenticated USING (is_admin());
