-- Public platform counters contain no financial or personally identifying data.
CREATE OR REPLACE FUNCTION public.get_public_platform_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total_members', (SELECT count(*) FROM public.profiles WHERE is_active = true),
    'job_seekers', (SELECT count(*) FROM public.profiles WHERE is_active = true AND role = 'job_seeker'),
    'employers', (SELECT count(*) FROM public.profiles WHERE is_active = true AND role = 'employer'),
    'verified_employers', (SELECT count(*) FROM public.employer_profiles WHERE verification_status = 'verified'),
    'published_jobs', (SELECT count(*) FROM public.jobs WHERE status = 'published'),
    'applications', (SELECT count(*) FROM public.applications)
  );
$$;

REVOKE ALL ON FUNCTION public.get_public_platform_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_platform_stats() TO anon, authenticated;

-- Financial aggregates are returned only to the authenticated platform admin.
CREATE OR REPLACE FUNCTION public.get_platform_admin_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'revenue_this_month', (
      SELECT COALESCE(sum(amount_yer), 0)
      FROM public.payment_transactions
      WHERE status = 'verified'
        AND verified_at >= date_trunc('month', now())
    ),
    'verified_receipts', (
      SELECT count(*) FROM public.payment_transactions WHERE status = 'verified'
    ),
    'pending_receipts', (
      SELECT count(*) FROM public.payment_transactions WHERE status IN ('pending', 'under_review')
    ),
    'pending_employer_reviews', (
      SELECT count(*) FROM public.employer_profiles WHERE verification_status = 'pending'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_platform_admin_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_platform_admin_stats() TO authenticated;
