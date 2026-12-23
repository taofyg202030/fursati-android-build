-- Allow repromotion only after the previous seven-day paid promotion has expired.
DO $block$
DECLARE
  v_definition text;
  v_old text := 'AND is_promoted = false;';
  v_new text := 'AND (is_promoted = false OR promoted_until <= p_verified_at);';
BEGIN
  SELECT pg_get_functiondef('public.finalize_esaalat_payment(uuid,text,text,timestamp with time zone)'::regprocedure)
  INTO v_definition;
  IF position(v_old in v_definition) = 0 THEN
    IF position(v_new in v_definition) > 0 THEN RETURN; END IF;
    RAISE EXCEPTION 'Could not safely patch job promotion finalizer';
  END IF;
  v_definition := replace(v_definition, v_old, v_new);
  EXECUTE v_definition;
END;
$block$;
