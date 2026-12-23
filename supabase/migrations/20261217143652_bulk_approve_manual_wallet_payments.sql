CREATE OR REPLACE FUNCTION public.approve_all_pending_manual_wallet_payments()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_payment_id uuid;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  FOR v_payment_id IN
    SELECT id
    FROM public.payment_transactions
    WHERE provider = 'manual'
      AND status IN ('pending', 'under_review')
    ORDER BY created_at, id
    FOR UPDATE
  LOOP
    PERFORM public.review_manual_wallet_payment(v_payment_id, true, NULL);
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.approve_all_pending_manual_wallet_payments() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_all_pending_manual_wallet_payments() TO authenticated;