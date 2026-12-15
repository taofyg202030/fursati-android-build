-- Allow a verified employer to resume an unfinished checkout after closing/reopening the app.
CREATE OR REPLACE FUNCTION public.get_my_open_employer_search_session()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $open_session$
  SELECT s.id
  FROM public.employer_search_sessions s
  LEFT JOIN public.payment_transactions pt ON pt.employer_search_session_id=s.id
  WHERE s.employer_id=auth.uid()
    AND s.status='awaiting_payment'
    AND s.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Sanaa') AT TIME ZONE 'Asia/Sanaa'
    AND (pt.id IS NULL OR pt.status IN ('pending','under_review'))
  ORDER BY s.created_at DESC
  LIMIT 1;
$open_session$;

REVOKE ALL ON FUNCTION public.get_my_open_employer_search_session() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_open_employer_search_session() TO authenticated;
