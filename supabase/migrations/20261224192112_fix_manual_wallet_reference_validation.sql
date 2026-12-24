DO $migration$
DECLARE
  v_signature regprocedure := to_regprocedure('public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean,boolean)');
  v_def text;
  v_old_wallet text := $old$WHEN 'other' THEN v_wallet_name := 'توفيق حمود احمد بزره'; v_account := '778015000';$old$;
  v_new_wallet text := $new$WHEN 'other' THEN v_wallet_name := 'محفظة أخرى'; v_account := '778015000';$new$;
  v_marker text := $marker$  END CASE;

  IF p_purpose <> 'contact_unlock' AND (p_pay_for_both OR p_covers_other_share) THEN$marker$;
  v_replacement text := $replacement$  END CASE;

  IF trim(p_reference) = v_account THEN
    RAISE EXCEPTION 'مرجع العملية لا يمكن أن يساوي رقم حساب الاستقبال؛ أدخل مرجع التحويل الصادر من المحفظة';
  END IF;

  IF p_purpose <> 'contact_unlock' AND (p_pay_for_both OR p_covers_other_share) THEN$replacement$;
BEGIN
  IF v_signature IS NULL THEN
    RAISE EXCEPTION 'submit_manual_wallet_payment function signature not found';
  END IF;
  SELECT pg_get_functiondef(v_signature) INTO v_def;
  IF position(v_old_wallet IN v_def) = 0 THEN
    RAISE EXCEPTION 'Expected wallet mapping was not found; no change applied';
  END IF;
  IF position(v_marker IN v_def) = 0 THEN
    RAISE EXCEPTION 'Expected validation insertion point was not found; no change applied';
  END IF;
  v_def := replace(v_def, v_old_wallet, v_new_wallet);
  v_def := replace(v_def, v_marker, v_replacement);
  IF position(v_new_wallet IN v_def) = 0
     OR position('trim(p_reference) = v_account' IN v_def) = 0 THEN
    RAISE EXCEPTION 'Patched function verification failed; no change applied';
  END IF;
  EXECUTE v_def;
END;
$migration$;
