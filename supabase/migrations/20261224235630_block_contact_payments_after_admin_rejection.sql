-- Prevent new or already-pending payments from being verified after the
-- exact contact request has been rejected by an administrator.
DO $migration$
DECLARE
  v_sig regprocedure;
  v_def text;
  v_old text;
  v_new text;
  v_name text;
BEGIN
  v_sig := to_regprocedure('public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean,boolean)');
  IF v_sig IS NULL THEN RAISE EXCEPTION 'Manual payment submission function not found'; END IF;
  SELECT pg_get_functiondef(v_sig) INTO v_def;
  v_old := 'IF NOT FOUND OR v_unlock.status <> ''locked'' OR v_user NOT IN (v_unlock.requester_id,v_unlock.target_user_id) THEN';
  v_new := 'IF NOT FOUND OR v_unlock.status <> ''locked'' OR v_unlock.admin_review_status = ''rejected'' OR v_user NOT IN (v_unlock.requester_id,v_unlock.target_user_id) THEN';
  IF position(v_old IN v_def)=0 THEN RAISE EXCEPTION 'Contact payment validation not found'; END IF;
  v_def := replace(v_def,v_old,v_new);
  EXECUTE v_def;

  FOREACH v_name IN ARRAY ARRAY['finalize_esaalat_payment','finalize_manual_wallet_payment'] LOOP
    v_sig := to_regprocedure(format('public.%I(uuid,text,text,timestamptz)',v_name));
    IF v_sig IS NULL THEN RAISE EXCEPTION 'Payment finalizer % not found',v_name; END IF;
    SELECT pg_get_functiondef(v_sig) INTO v_def;
    v_old := 'IF NOT FOUND THEN RAISE EXCEPTION ''Contact request not found''; END IF;';
    v_new := v_old || E'\n    IF v_unlock.admin_review_status = ''rejected'' THEN RAISE EXCEPTION ''This contact request was rejected by an administrator; payment cannot be finalized''; END IF;';
    IF position(v_old IN v_def)=0 THEN RAISE EXCEPTION 'Contact request validation not found in %',v_name; END IF;
    v_def := replace(v_def,v_old,v_new);
    EXECUTE v_def;
  END LOOP;
END;
$migration$;
