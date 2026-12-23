-- A request rejected by admin stays closed, but an already-created payment
-- intent must still be settled accurately if the provider confirms it later.
-- New payment requests remain blocked after rejection.
DO $migration$
DECLARE v_name text;v_sig regprocedure;v_def text;v_old text;v_new text;
BEGIN
 FOREACH v_name IN ARRAY ARRAY['finalize_esaalat_payment','finalize_manual_wallet_payment'] LOOP
  v_sig:=to_regprocedure(format('public.%I(uuid,text,text,timestamptz)',v_name));
  IF v_sig IS NULL THEN RAISE EXCEPTION 'Payment finalizer % not found',v_name; END IF;
  SELECT pg_get_functiondef(v_sig) INTO v_def;

  v_old:=E'\n    IF v_unlock.admin_review_status = ''rejected'' THEN RAISE EXCEPTION ''This contact request was rejected by an administrator; payment cannot be finalized''; END IF;';
  IF position(v_old IN v_def)=0 THEN RAISE EXCEPTION 'Expected rejection guard not found in %',v_name; END IF;
  v_def:=replace(v_def,v_old,'');

  v_old:='CASE WHEN v_unlock.requester_paid AND v_unlock.target_paid';
  v_new:='CASE WHEN v_unlock.admin_review_status = ''rejected'' THEN ''تم تأكيد الدفعة المرتبطة بطلب تواصل مرفوض. ستبقى المحادثة مغلقة؛ يرجى التواصل مع الدعم لمعالجة المبلغ.'' WHEN v_unlock.requester_paid AND v_unlock.target_paid';
  IF position(v_old IN v_def)=0 THEN RAISE EXCEPTION 'Contact payment notification not found in %',v_name; END IF;
  v_def:=replace(v_def,v_old,v_new);
  EXECUTE v_def;
 END LOOP;
END;
$migration$;
