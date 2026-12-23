
-- Add manual payment for the other participant and correctly finalize that share
-- for both manual-wallet and Esaalat payments.

DROP FUNCTION IF EXISTS public.submit_manual_wallet_payment(
  text,text,text,uuid,uuid,uuid,uuid,boolean
);

CREATE OR REPLACE FUNCTION public.submit_manual_wallet_payment(
  p_purpose text,
  p_reference text,
  p_wallet_key text,
  p_job_id uuid DEFAULT NULL,
  p_seeker_request_id uuid DEFAULT NULL,
  p_contact_unlock_id uuid DEFAULT NULL,
  p_employer_search_session_id uuid DEFAULT NULL,
  p_pay_for_both boolean DEFAULT false,
  p_pay_for_other boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_amount numeric(12,2);
  v_wallet_name text;
  v_account text;
  v_payment_id uuid;
  v_unlock public.contact_unlocks%rowtype;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF length(trim(COALESCE(p_reference,''))) < 4 OR length(trim(p_reference)) > 128 THEN
    RAISE EXCEPTION 'أدخل مرجع تحويل صحيحاً';
  END IF;

  IF p_pay_for_both AND p_pay_for_other THEN
    RAISE EXCEPTION 'اختر الدفع عن الطرفين أو عن الطرف الآخر، وليس الخيارين معاً';
  END IF;

  CASE p_wallet_key
    WHEN 'jeeb' THEN v_wallet_name := 'جيب'; v_account := '103936';
    WHEN 'alkuraimi' THEN v_wallet_name := 'الكريمي'; v_account := '3002983469';
    WHEN 'other' THEN v_wallet_name := 'توفيق حمود احمد بزره'; v_account := '778015000';
    ELSE RAISE EXCEPTION 'المحفظة المحددة غير مدعومة';
  END CASE;

  IF p_purpose <> 'contact_unlock' AND (p_pay_for_both OR p_pay_for_other) THEN
    RAISE EXCEPTION 'خيارات دفع الطرف الآخر متاحة لرسوم التواصل فقط';
  END IF;

  CASE p_purpose
    WHEN 'job_publish' THEN
      v_amount := 200;
      IF p_job_id IS NULL OR p_seeker_request_id IS NOT NULL OR p_contact_unlock_id IS NOT NULL OR p_employer_search_session_id IS NOT NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.jobs j
          JOIN public.employer_profiles ep ON ep.user_id=j.employer_id
          WHERE j.id=p_job_id AND j.employer_id=v_user
            AND j.status='draft' AND ep.verification_status='verified'
        ) THEN
        RAISE EXCEPTION 'مسودة الوظيفة غير صالحة أو المؤسسة غير موثقة';
      END IF;

    WHEN 'job_promote' THEN
      v_amount := 200;
      IF p_job_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id=p_job_id AND j.employer_id=v_user
          AND j.status='published'
          AND (j.is_promoted=false OR j.promoted_until<=now())
      ) THEN
        RAISE EXCEPTION 'لا يمكن ترويج هذه الوظيفة';
      END IF;

    WHEN 'seeker_request_publish' THEN
      v_amount := 200;
      IF p_seeker_request_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.job_seeker_requests r
        WHERE r.id=p_seeker_request_id AND r.user_id=v_user AND r.status='draft'
      ) THEN
        RAISE EXCEPTION 'طلب العمل غير صالح أو لا يخص حسابك';
      END IF;

    WHEN 'employer_search' THEN
      v_amount := 200;
      IF p_employer_search_session_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.employer_search_sessions s
        JOIN public.employer_profiles ep ON ep.user_id=s.employer_id
        WHERE s.id=p_employer_search_session_id AND s.employer_id=v_user
          AND s.status='awaiting_payment' AND ep.verification_status='verified'
      ) THEN
        RAISE EXCEPTION 'جلسة البحث غير صالحة أو المؤسسة غير موثقة';
      END IF;

    WHEN 'contact_unlock' THEN
      IF p_contact_unlock_id IS NULL THEN
        RAISE EXCEPTION 'طلب التواصل غير محدد';
      END IF;

      SELECT * INTO v_unlock
      FROM public.contact_unlocks
      WHERE id=p_contact_unlock_id
      FOR UPDATE;

      IF NOT FOUND OR v_unlock.status <> 'locked'
        OR v_user NOT IN (v_unlock.requester_id,v_unlock.target_user_id) THEN
        RAISE EXCEPTION 'طلب التواصل غير صالح';
      END IF;

      IF p_pay_for_both THEN
        IF v_unlock.requester_paid OR v_unlock.target_paid THEN
          RAISE EXCEPTION 'المتبقي 200 ريال فقط بعد سداد أحد الطرفين';
        END IF;
        v_amount := 400;

      ELSIF p_pay_for_other THEN
        IF NOT (
          (v_unlock.requester_id=v_user AND v_unlock.requester_paid AND NOT v_unlock.target_paid)
          OR
          (v_unlock.target_user_id=v_user AND v_unlock.target_paid AND NOT v_unlock.requester_paid)
        ) THEN
          RAISE EXCEPTION 'يجب أن تكون حصتك مسددة وحصة الطرف الآخر غير مسددة';
        END IF;
        v_amount := 200;

      ELSE
        IF (v_unlock.requester_id=v_user AND v_unlock.requester_paid)
          OR (v_unlock.target_user_id=v_user AND v_unlock.target_paid) THEN
          RAISE EXCEPTION 'حصتك مسددة بالفعل';
        END IF;
        v_amount := 200;
      END IF;

    ELSE
      RAISE EXCEPTION 'نوع الخدمة غير مدعوم للدفع اليدوي';
  END CASE;

  INSERT INTO public.payment_transactions(
    payer_id,purpose,amount_yer,provider,provider_reference,status,
    job_id,seeker_request_id,contact_unlock_id,employer_search_session_id,
    covers_other_share,wallet_name,wallet_account_number
  ) VALUES (
    v_user,p_purpose,v_amount,'manual',trim(p_reference),'pending',
    p_job_id,p_seeker_request_id,p_contact_unlock_id,p_employer_search_session_id,
    p_pay_for_other,v_wallet_name,v_account
  )
  RETURNING id INTO v_payment_id;

  RETURN v_payment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_manual_wallet_payment(
  text,text,text,uuid,uuid,uuid,uuid,boolean,boolean
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.submit_manual_wallet_payment(
  text,text,text,uuid,uuid,uuid,uuid,boolean,boolean
) TO authenticated;

DO $migration$
DECLARE
  v_signature text;
  v_def text;
  v_old text := $old$
    IF v_payment.amount_yer = 400 THEN
      UPDATE public.contact_unlocks
      SET requester_paid = true, target_paid = true, updated_at = p_verified_at
      WHERE id = v_payment.contact_unlock_id;
    ELSIF v_unlock.requester_id = v_payment.payer_id THEN
      UPDATE public.contact_unlocks
      SET requester_paid = true, updated_at = p_verified_at
      WHERE id = v_payment.contact_unlock_id;
    ELSIF v_unlock.target_user_id = v_payment.payer_id THEN
      UPDATE public.contact_unlocks
      SET target_paid = true, updated_at = p_verified_at
      WHERE id = v_payment.contact_unlock_id;
    ELSE
      RAISE EXCEPTION 'Payment payer is not a participant in the contact request';
    END IF;
$old$;
  v_new text := $new$
    IF v_payment.covers_other_share THEN
      IF v_payment.amount_yer <> 200 THEN
        RAISE EXCEPTION 'Payment for the other participant must be exactly 200 YER';
      ELSIF v_unlock.requester_id = v_payment.payer_id THEN
        IF NOT v_unlock.requester_paid OR v_unlock.target_paid THEN
          RAISE EXCEPTION 'The payer share must be paid and the other share unpaid';
        END IF;
        UPDATE public.contact_unlocks
        SET target_paid = true, updated_at = p_verified_at
        WHERE id = v_payment.contact_unlock_id;
      ELSIF v_unlock.target_user_id = v_payment.payer_id THEN
        IF NOT v_unlock.target_paid OR v_unlock.requester_paid THEN
          RAISE EXCEPTION 'The payer share must be paid and the other share unpaid';
        END IF;
        UPDATE public.contact_unlocks
        SET requester_paid = true, updated_at = p_verified_at
        WHERE id = v_payment.contact_unlock_id;
      ELSE
        RAISE EXCEPTION 'Payment payer is not a participant in the contact request';
      END IF;
    ELSIF v_payment.amount_yer = 400 THEN
      IF v_unlock.requester_paid OR v_unlock.target_paid THEN
        RAISE EXCEPTION 'A 400 YER payment is allowed only before either share is paid';
      END IF;
      UPDATE public.contact_unlocks
      SET requester_paid = true, target_paid = true, updated_at = p_verified_at
      WHERE id = v_payment.contact_unlock_id;
    ELSIF v_unlock.requester_id = v_payment.payer_id THEN
      IF v_unlock.requester_paid THEN
        RAISE EXCEPTION 'The payer share is already paid';
      END IF;
      UPDATE public.contact_unlocks
      SET requester_paid = true, updated_at = p_verified_at
      WHERE id = v_payment.contact_unlock_id;
    ELSIF v_unlock.target_user_id = v_payment.payer_id THEN
      IF v_unlock.target_paid THEN
        RAISE EXCEPTION 'The payer share is already paid';
      END IF;
      UPDATE public.contact_unlocks
      SET target_paid = true, updated_at = p_verified_at
      WHERE id = v_payment.contact_unlock_id;
    ELSE
      RAISE EXCEPTION 'Payment payer is not a participant in the contact request';
    END IF;
$new$;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.finalize_manual_wallet_payment(uuid,text,text,timestamptz)',
    'public.finalize_esaalat_payment(uuid,text,text,timestamptz)'
  ]
  LOOP
    SELECT pg_get_functiondef(v_signature::regprocedure) INTO v_def;
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'Could not locate the contact payment finalization block in %', v_signature;
    END IF;
    v_def := replace(v_def, v_old, v_new);
    EXECUTE v_def;
  END LOOP;
END;
$migration$;
