-- Participant approval flags are no longer a prerequisite for sending paid chat messages.
-- Keep all other guards: open conversation, paid mode, available status, both paid shares,
-- and authenticated conversation membership.
DO $migration$
DECLARE
  v_def text;
  v_old text := E'     OR v_requester_approved IS DISTINCT FROM true\n     OR v_target_approved IS DISTINCT FROM true';
BEGIN
  SELECT pg_get_functiondef('public.enforce_conversation_message_rules()'::regprocedure)
  INTO v_def;

  IF position(v_old IN v_def) > 0 THEN
    v_def := replace(v_def, v_old, '');
  ELSIF position('v_requester_approved IS DISTINCT FROM true' IN v_def) = 0
    AND position('v_target_approved IS DISTINCT FROM true' IN v_def) = 0 THEN
    RAISE NOTICE 'Message guard already has no participant-approval gate';
  ELSE
    RAISE EXCEPTION 'Unexpected message guard approval conditions; migration aborted';
  END IF;

  v_def := replace(
    v_def,
    'Paid contact and approval from both participants are required',
    'Both participant shares must be paid before messaging'
  );

  EXECUTE v_def;
END;
$migration$;
