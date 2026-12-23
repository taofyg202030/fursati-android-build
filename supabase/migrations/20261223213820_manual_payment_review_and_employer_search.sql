-- Fix employer_search payment finalization for Esaalat and manual wallets.
-- This migration changes function definitions only.
-- It does not apply any payment or activate any existing search session.

DO $migration$
DECLARE
  v_function_name text;
  v_signature regprocedure;
  v_def text;
  v_marker text := 'ELSIF v_payment.purpose = ''contact_unlock'' THEN';
  v_search_branch text := $branch$
  ELSIF v_payment.purpose = 'employer_search' THEN
    IF v_payment.employer_search_session_id IS NULL THEN
      RAISE EXCEPTION 'Employer search payment has no session id';
    END IF;

    IF v_payment.amount_yer <> 200 THEN
      RAISE EXCEPTION 'Employer search payment must be exactly 200 YER';
    END IF;

    UPDATE public.employer_search_sessions
    SET status = 'paid',
        payment_transaction_id = v_payment.id,
        paid_at = p_verified_at
    WHERE id = v_payment.employer_search_session_id
      AND employer_id = v_payment.payer_id
      AND status = 'awaiting_payment'
      AND payment_transaction_id IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The paid employer search session could not be activated; payment finalization rolled back';
    END IF;

    INSERT INTO public.notifications(user_id, title, body, kind, related_id)
    VALUES (
      v_payment.payer_id,
      'تم تفعيل البحث عن المؤسسات',
      'تم تأكيد دفع رسوم البحث البالغة 200 ريال يمني. أصبحت جلسة البحث جاهزة للاستخدام.',
      'employer_search_paid',
      v_payment.employer_search_session_id
    );

$branch$;
BEGIN
  FOREACH v_function_name IN ARRAY ARRAY[
    'finalize_esaalat_payment',
    'finalize_manual_wallet_payment'
  ]
  LOOP
    v_signature := to_regprocedure(
      format('public.%I(uuid,text,text,timestamptz)', v_function_name)
    );

    IF v_signature IS NULL THEN
      RAISE EXCEPTION 'Required payment finalizer is missing: %', v_function_name;
    END IF;

    SELECT pg_get_functiondef(v_signature) INTO v_def;

    IF position(v_marker IN v_def) = 0 THEN
      RAISE EXCEPTION 'Contact unlock insertion point not found in %', v_function_name;
    END IF;

    IF position('v_payment.purpose = ''employer_search''' IN v_def) > 0 THEN
      RAISE EXCEPTION 'Employer search branch already exists in %', v_function_name;
    END IF;

    v_def := replace(v_def, v_marker, v_search_branch || v_marker);

    IF position('v_payment.purpose = ''employer_search''' IN v_def) = 0
       OR position('status = ''paid''' IN v_def) = 0
       OR position('payment_transaction_id = v_payment.id' IN v_def) = 0 THEN
      RAISE EXCEPTION 'Employer search finalizer patch verification failed for %', v_function_name;
    END IF;

    EXECUTE v_def;
  END LOOP;
END;
$migration$;
