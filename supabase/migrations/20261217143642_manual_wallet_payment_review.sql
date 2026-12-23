-- Manual wallet payments: isolated from the existing Esaalat flow.
ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS wallet_name text,
  ADD COLUMN IF NOT EXISTS wallet_account_number text;

CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_provider_reference_uidx
  ON public.payment_transactions (provider, provider_reference)
  WHERE provider_reference IS NOT NULL;

-- Permit the authenticated owner to create a manual publication/search payment.
-- Esaalat payments remain service-role-only.
DO $migration$
DECLARE v_def text;
BEGIN
  SELECT pg_get_functiondef('public.validate_payment_transaction()'::regprocedure) INTO v_def;
  v_def := replace(v_def,
    'NEW.provider<>' || quote_literal('esaalat') || ' OR NOT v_service_role',
    'NEW.provider NOT IN (' || quote_literal('esaalat') || ',' || quote_literal('manual') || ') OR (NOT v_service_role AND NOT (NEW.provider = ' || quote_literal('manual') || ' AND auth.uid() = NEW.payer_id))');
  IF position('NEW.provider NOT IN (' || quote_literal('esaalat') || ',' || quote_literal('manual') || ')' in v_def) = 0 THEN
    RAISE EXCEPTION 'Could not safely update validate_payment_transaction provider guard';
  END IF;
  EXECUTE v_def;

  SELECT pg_get_functiondef('public.guard_employer_search_payment()'::regprocedure) INTO v_def;
  v_def := replace(v_def,
    'NEW.provider <> ' || quote_literal('esaalat') || ' OR COALESCE(auth.role(),'''') <> ' || quote_literal('service_role'),
    'NEW.provider NOT IN (' || quote_literal('esaalat') || ',' || quote_literal('manual') || ') OR (COALESCE(auth.role(),'''') <> ' || quote_literal('service_role') || ' AND NOT (NEW.provider = ' || quote_literal('manual') || ' AND auth.uid() = NEW.payer_id))');
  IF position('NEW.provider NOT IN (' || quote_literal('esaalat') || ',' || quote_literal('manual') || ')' in v_def) = 0 THEN
    RAISE EXCEPTION 'Could not safely update guard_employer_search_payment provider guard';
  END IF;
  EXECUTE v_def;
END;
$migration$;

-- Clone the existing Esaalat finalizer so publication/contact/renewal side effects
-- remain identical, but only a manual-wallet payment can enter this finalizer.
DO $migration$
DECLARE v_def text;
BEGIN
  SELECT pg_get_functiondef('public.finalize_esaalat_payment(uuid,text,text,timestamptz)'::regprocedure) INTO v_def;
  IF position('provider = ' || quote_literal('esaalat') in v_def) = 0
     OR position('status = ' || quote_literal('verified') || ',' in v_def) = 0 THEN
    RAISE EXCEPTION 'Unexpected Esaalat finalizer definition; refusing to clone';
  END IF;
  v_def := replace(v_def, 'public.finalize_esaalat_payment', 'public.finalize_manual_wallet_payment');
  v_def := replace(v_def, 'provider = ' || quote_literal('esaalat'), 'provider = ' || quote_literal('manual'));
  v_def := replace(v_def,
    'status = ' || quote_literal('verified') || ',',
    'status = ' || quote_literal('verified') || ',
      verified_by = auth.uid(),
  ');
  EXECUTE v_def;
END;
$migration$;

REVOKE ALL ON FUNCTION public.finalize_manual_wallet_payment(uuid,text,text,timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_manual_wallet_payment(
  p_purpose text,
  p_reference text,
  p_wallet_key text,
  p_job_id uuid DEFAULT NULL,
  p_seeker_request_id uuid DEFAULT NULL,
  p_contact_unlock_id uuid DEFAULT NULL,
  p_employer_search_session_id uuid DEFAULT NULL,
  p_pay_for_both boolean DEFAULT false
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

  CASE p_purpose
    WHEN 'job_publish' THEN
      v_amount := 200;
      IF p_job_id IS NULL OR p_seeker_request_id IS NOT NULL OR p_contact_unlock_id IS NOT NULL OR p_employer_search_session_id IS NOT NULL
        OR NOT EXISTS (SELECT 1 FROM public.jobs j JOIN public.employer_profiles ep ON ep.user_id=j.employer_id
          WHERE j.id=p_job_id AND j.employer_id=v_user AND j.status='draft' AND ep.verification_status='verified') THEN
        RAISE EXCEPTION 'مسودة الوظيفة غير صالحة أو المؤسسة غير موثقة';
      END IF;
    WHEN 'job_promote' THEN
      v_amount := 200;
      IF p_job_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.jobs j
        WHERE j.id=p_job_id AND j.employer_id=v_user AND j.status='published'
          AND (j.is_promoted=false OR j.promoted_until<=now())) THEN
        RAISE EXCEPTION 'لا يمكن ترويج هذه الوظيفة';
      END IF;
    WHEN 'seeker_request_publish' THEN
      v_amount := 200;
      IF p_seeker_request_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.job_seeker_requests r
        WHERE r.id=p_seeker_request_id AND r.user_id=v_user AND r.status='draft') THEN
        RAISE EXCEPTION 'طلب العمل غير صالح أو لا يخص حسابك';
      END IF;
    WHEN 'employer_search' THEN
      v_amount := 200;
      IF p_employer_search_session_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.employer_search_sessions s
        JOIN public.employer_profiles ep ON ep.user_id=s.employer_id
        WHERE s.id=p_employer_search_session_id AND s.employer_id=v_user
          AND s.status='awaiting_payment' AND ep.verification_status='verified') THEN
        RAISE EXCEPTION 'جلسة البحث غير صالحة أو المؤسسة غير موثقة';
      END IF;
    WHEN 'contact_unlock' THEN
      IF p_contact_unlock_id IS NULL THEN RAISE EXCEPTION 'طلب التواصل غير محدد'; END IF;
      SELECT * INTO v_unlock FROM public.contact_unlocks WHERE id=p_contact_unlock_id FOR UPDATE;
      IF NOT FOUND OR v_unlock.status <> 'locked' OR v_user NOT IN (v_unlock.requester_id,v_unlock.target_user_id) THEN
        RAISE EXCEPTION 'طلب التواصل غير صالح';
      END IF;
      IF p_pay_for_both THEN
        IF v_unlock.requester_paid OR v_unlock.target_paid THEN RAISE EXCEPTION 'المتبقي 200 ريال فقط بعد سداد أحد الطرفين'; END IF;
        v_amount := 400;
      ELSE
        IF (v_unlock.requester_id=v_user AND v_unlock.requester_paid)
          OR (v_unlock.target_user_id=v_user AND v_unlock.target_paid) THEN
          RAISE EXCEPTION 'حصتك مسددة بالفعل';
        END IF;
        v_amount := 200;
      END IF;
    ELSE RAISE EXCEPTION 'نوع الخدمة غير مدعوم للدفع اليدوي';
  END CASE;

  INSERT INTO public.payment_transactions(
    payer_id,purpose,amount_yer,provider,provider_reference,status,
    job_id,seeker_request_id,contact_unlock_id,employer_search_session_id,
    covers_other_share,wallet_name,wallet_account_number
  ) VALUES (
    v_user,p_purpose,v_amount,'manual',trim(p_reference),'pending',
    p_job_id,p_seeker_request_id,p_contact_unlock_id,p_employer_search_session_id,
    p_pay_for_both,v_wallet_name,v_account
  ) RETURNING id INTO v_payment_id;
  RETURN v_payment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_manual_wallet_payment(
  p_payment_id uuid,
  p_approve boolean,
  p_note text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE v_payment public.payment_transactions%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_payment FROM public.payment_transactions
  WHERE id=p_payment_id AND provider='manual' FOR UPDATE;
  IF NOT FOUND OR v_payment.status NOT IN ('pending','under_review') THEN
    RAISE EXCEPTION 'طلب الدفع اليدوي غير موجود أو تمت مراجعته مسبقاً';
  END IF;

  IF p_approve THEN
    IF NOT public.finalize_manual_wallet_payment(
      v_payment.id, v_payment.provider_reference, NULL, now()
    ) THEN
      RAISE EXCEPTION 'تعذر اعتماد الدفع؛ لم يتم تفعيل الخدمة';
    END IF;
    UPDATE public.payment_transactions
      SET verified_by=auth.uid(),
          review_note=NULL, updated_at=now()
      WHERE id=p_payment_id;
  ELSE
    UPDATE public.payment_transactions
      SET status='failed',
          review_note=NULLIF(trim(COALESCE(p_note,'')),''), updated_at=now()
      WHERE id=p_payment_id;
    INSERT INTO public.notifications(user_id,title,body,kind,related_id)
    VALUES (v_payment.payer_id,'تم رفض طلب الدفع',
      'تم رفض طلبك، يرجى التأكد من مرجع التحويل.' ||
      CASE WHEN NULLIF(trim(COALESCE(p_note,'')),'') IS NULL THEN '' ELSE ' السبب: '||trim(p_note) END,
      'manual_payment_rejected',p_payment_id);
  END IF;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.review_manual_wallet_payment(uuid,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_manual_wallet_payment(uuid,boolean,text) TO authenticated;