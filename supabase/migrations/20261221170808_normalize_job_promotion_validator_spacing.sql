DO $migration$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_functiondef(
    'public.validate_payment_transaction()'::regprocedure
  ) INTO v_def;

  IF position('OR v_job.is_promoted THEN' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'OR v_job.is_promoted THEN',
      'OR (v_job.is_promoted AND v_job.promoted_until > now()) THEN'
    );
  ELSIF position(
    'OR (v_job.is_promoted AND v_job.promoted_until > now()) THEN'
    IN v_def
  ) = 0 THEN
    RAISE EXCEPTION 'Could not safely normalize job promotion validation';
  END IF;

  EXECUTE v_def;
END;
$migration$;
