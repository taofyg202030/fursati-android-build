-- Fix manual 400 YER contact payments and allow retry after revoked requests.
-- A 400 YER payment covers both shares, not an additional single share.
DO $migration$
DECLARE
  v_def text;
  v_original text;
BEGIN
  SELECT pg_get_functiondef(
    'public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean)'::regprocedure
  ) INTO v_def;

  v_original := v_def;

  v_def := regexp_replace(
    v_def,
    'p_pay_for_both[[:space:]]*,[[:space:]]*v_wallet_name',
    'false, v_wallet_name',
    'i'
  );

  IF v_def = v_original THEN
    RAISE EXCEPTION 'Could not locate the manual payment covers_other_share assignment';
  END IF;

  EXECUTE v_def;

  SELECT pg_get_functiondef(
    'public.request_job_application_contact(uuid)'::regprocedure
  ) INTO v_def;

  v_original := v_def;

  v_def := regexp_replace(
    v_def,
    'renewal_for_conversation_id[[:space:]]+IS[[:space:]]+NULL',
    'renewal_for_conversation_id IS NULL AND status <> ''revoked''',
    'i'
  );

  IF v_def = v_original THEN
    RAISE EXCEPTION 'Could not locate the contact request lookup condition';
  END IF;

  EXECUTE v_def;
END;
$migration$;