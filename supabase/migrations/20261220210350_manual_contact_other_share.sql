BEGIN;

DROP FUNCTION IF EXISTS public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean);
DROP FUNCTION IF EXISTS public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean,boolean);

CREATE OR REPLACE FUNCTION public.submit_manual_wallet_payment(
  p_purpose text,
  p_reference text,
  p_wallet_key text,
  p_job_id uuid DEFAULT NULL,
  p_seeker_request_id uuid DEFAULT NULL,
  p_contact_unlock_id uuid DEFAULT NULL,
  p_employer_search_session_id uuid DEFAULT NULL,
  p_pay_for_both boolean DEFAULT false,
  p_covers_other_share boolean DEFAULT false
) RETURNS uuid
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
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF length(trim(COALESCE(p_reference,''))) < 4 OR length(trim(p_reference)) > 128 THEN
    RAISE EXCEPTION 'أدخل مرجع تحويل صحيحاً';
  END IF;

  CASE p_wallet_key
    WHEN 'jeeb' THEN v_wallet_name := 'جيب'; v_account := '103936';
    WHEN 'alkuraimi' THEN v_wallet_name := 'الكريمي'; v_account := '3002983469';
    WHEN 'other' THEN v_wallet_name := 'توفيق حمود احمد بزره'; v_account := '778015000';
    ELSE RAISE EXCEPTION 'المحفظة المحددة غير مدعومة';
  END CASE;

  IF p_purpose <> 'contact_unlock' AND (p_pay_for_both OR p_covers_other_share) THEN
    RAISE EXCEPTION 'خيارات دفع حصص التواصل لا تصلح لهذا النوع من الدفع';
  END IF;

  CASE p_purpose
    WHEN 'job_publish' THEN
      v_amount := 200;
      IF p_job_id IS NULL OR p_seeker_request_id IS NOT NULL OR p_contact_unlock_id IS NOT NULL OR p_employer_search_session_id IS NOT NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.jobs j
          JOIN public.employer_profiles ep ON ep.user_id=j.employer_id
          WHERE j.id=p_job_id AND j.employer_id=v_user AND j.status='draft' AND ep.verification_status='verified'
        ) THEN
        RAISE EXCEPTION 'مسودة الوظيفة غير صالحة أو المؤسسة غير موثقة';
      END IF;
    WHEN 'job_promote' THEN
      v_amount := 200;
      IF p_job_id IS NULL OR p_seeker_request_id IS NOT NULL OR p_contact_unlock_id IS NOT NULL OR p_employer_search_session_id IS NOT NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id=p_job_id AND j.employer_id=v_user AND j.status='published'
            AND (j.is_promoted=false OR j.promoted_until<=now())
        ) THEN
        RAISE EXCEPTION 'لا يمكن ترويج هذه الوظيفة';
      END IF;
    WHEN 'seeker_request_publish' THEN
      v_amount := 200;
      IF p_seeker_request_id IS NULL OR p_job_id IS NOT NULL OR p_contact_unlock_id IS NOT NULL OR p_employer_search_session_id IS NOT NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.job_seeker_requests r
          WHERE r.id=p_seeker_request_id AND r.user_id=v_user AND r.status='draft'
        ) THEN
        RAISE EXCEPTION 'طلب العمل غير صالح أو لا يخص حسابك';
      END IF;
    WHEN 'employer_search' THEN
      v_amount := 200;
      IF p_employer_search_session_id IS NULL OR p_job_id IS NOT NULL OR p_seeker_request_id IS NOT NULL OR p_contact_unlock_id IS NOT NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.employer_search_sessions s
          JOIN public.employer_profiles ep ON ep.user_id=s.employer_id
          WHERE s.id=p_employer_search_session_id AND s.employer_id=v_user
            AND s.status='awaiting_payment' AND ep.verification_status='verified'
        ) THEN
        RAISE EXCEPTION 'جلسة البحث غير صالحة أو المؤسسة غير موثقة';
      END IF;
    WHEN 'contact_unlock' THEN
      IF p_contact_unlock_id IS NULL OR p_job_id IS NOT NULL OR p_seeker_request_id IS NOT NULL OR p_employer_search_session_id IS NOT NULL THEN
        RAISE EXCEPTION 'بيانات طلب التواصل غير متوافقة';
      END IF;
      SELECT * INTO v_unlock FROM public.contact_unlocks WHERE id=p_contact_unlock_id FOR UPDATE;
      IF NOT FOUND OR v_unlock.status <> 'locked' OR v_user NOT IN (v_unlock.requester_id,v_unlock.target_user_id) THEN
        RAISE EXCEPTION 'طلب التواصل غير صالح';
      END IF;
      IF p_pay_for_both AND p_covers_other_share THEN
        RAISE EXCEPTION 'لا يمكن دفع المبلغ الكامل وحصة الطرف الآخر معاً';
      ELSIF p_pay_for_both THEN
        IF v_unlock.requester_paid OR v_unlock.target_paid THEN
          RAISE EXCEPTION 'المتبقي 200 ريال فقط بعد سداد أحد الطرفين';
        END IF;
        v_amount := 400;
      ELSIF p_covers_other_share THEN
        IF (v_unlock.requester_id=v_user AND (NOT v_unlock.requester_paid OR v_unlock.target_paid))
          OR (v_unlock.target_user_id=v_user AND (NOT v_unlock.target_paid OR v_unlock.requester_paid)) THEN
          RAISE EXCEPTION 'يجب سداد حصتك أولاً وألا تكون حصة الطرف الآخر مسددة';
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
    p_covers_other_share,v_wallet_name,v_account
  ) RETURNING id INTO v_payment_id;
  RETURN v_payment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean,boolean) TO authenticated;

-- Protect manual-wallet metadata from modification after payment submission.
DO $migration$
DECLARE
  v_def text;
  v_updated text;
BEGIN
  SELECT pg_get_functiondef(
    'public.validate_payment_transaction()'::regprocedure
  ) INTO v_def;

  v_updated := regexp_replace(
    v_def,
    'OR NEW\.created_at IS DISTINCT FROM OLD\.created_at[[:space:]]+THEN',
    'OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.covers_other_share IS DISTINCT FROM OLD.covers_other_share
       OR NEW.wallet_name IS DISTINCT FROM OLD.wallet_name
       OR NEW.wallet_account_number IS DISTINCT FROM OLD.wallet_account_number
    THEN'
  );

  IF v_updated = v_def THEN
    RAISE EXCEPTION 'Could not locate payment immutability guard; migration aborted';
  END IF;

  EXECUTE v_updated;
END
$migration$;

COMMIT;