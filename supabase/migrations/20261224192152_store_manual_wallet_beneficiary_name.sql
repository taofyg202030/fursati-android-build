ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS wallet_beneficiary_name text;

DO $migration$
DECLARE
  v_sig regprocedure := to_regprocedure('public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean,boolean)');
  v_def text;
BEGIN
  IF v_sig IS NULL THEN RAISE EXCEPTION 'Payment function not found'; END IF;
  SELECT pg_get_functiondef(v_sig) INTO v_def;

  IF position('v_beneficiary_name text;' IN v_def) = 0 THEN
    v_def := replace(v_def, '  v_wallet_name text;', '  v_wallet_name text;' || E'\n' || '  v_beneficiary_name text;');
  END IF;

  v_def := replace(v_def,
    'WHEN ''jeeb'' THEN v_wallet_name := ''جيب''; v_account := ''103936'';',
    'WHEN ''jeeb'' THEN v_wallet_name := ''جيب''; v_account := ''103936''; v_beneficiary_name := ''محفظة جيب'';');
  v_def := replace(v_def,
    'WHEN ''alkuraimi'' THEN v_wallet_name := ''الكريمي''; v_account := ''3002983469'';',
    'WHEN ''alkuraimi'' THEN v_wallet_name := ''الكريمي''; v_account := ''3002983469''; v_beneficiary_name := ''محفظة الكريمي'';');
  v_def := replace(v_def,
    'WHEN ''other'' THEN v_wallet_name := ''محفظة أخرى''; v_account := ''778015000'';',
    'WHEN ''other'' THEN v_wallet_name := ''محفظة أخرى''; v_account := ''778015000''; v_beneficiary_name := ''توفيق حمود احمد بزره'';');

  v_def := replace(v_def,
    'covers_other_share,wallet_name,wallet_account_number',
    'covers_other_share,wallet_name,wallet_account_number,wallet_beneficiary_name');
  v_def := replace(v_def,
    'p_covers_other_share,v_wallet_name,v_account',
    'p_covers_other_share,v_wallet_name,v_account,v_beneficiary_name');

  IF position('v_beneficiary_name text;' IN v_def) = 0
     OR position('wallet_beneficiary_name' IN v_def) = 0
     OR position('v_beneficiary_name' IN v_def) = 0
     OR position('محفظة أخرى' IN v_def) = 0 THEN
    RAISE EXCEPTION 'Beneficiary field patch verification failed';
  END IF;
  EXECUTE v_def;
END;
$migration$;
