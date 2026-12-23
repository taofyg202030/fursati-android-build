-- Enable the trusted publication workflow flag for seeker-request payment finalization.
DO $migration$
DECLARE v_name text;v_sig regprocedure;v_def text;v_marker text;
BEGIN
 FOREACH v_name IN ARRAY ARRAY['finalize_esaalat_payment','finalize_manual_wallet_payment'] LOOP
  v_sig:=to_regprocedure(format('public.%I(uuid,text,text,timestamptz)',v_name));
  IF v_sig IS NULL THEN RAISE EXCEPTION 'Missing payment finalizer %',v_name; END IF;
  SELECT pg_get_functiondef(v_sig) INTO v_def;
  v_marker:='ELSIF v_payment.purpose = ''seeker_request_publish'' THEN';
  IF position(v_marker IN v_def)=0 THEN RAISE EXCEPTION 'Seeker publication branch missing in %',v_name; END IF;
  IF position('PERFORM set_config(''app.publication_review_workflow'', ''on'', true);' IN v_def)=0 THEN
   RAISE EXCEPTION 'Publication workflow flag missing in %',v_name;
  END IF;
  v_def:=replace(v_def,v_marker,v_marker||E'\n    PERFORM set_config(''app.publication_review_workflow'', ''on'', true);');
  EXECUTE v_def;
 END LOOP;
END;$migration$;
