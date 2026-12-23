-- Job owner actions and paid promotion in the public top ticker.
ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS is_promoted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS promoted_at timestamptz;

ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_purpose_check;
ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_purpose_check
  CHECK (purpose IN ('registration', 'contact_unlock', 'job_publish', 'seeker_request_publish', 'job_promote'));

CREATE UNIQUE INDEX IF NOT EXISTS one_job_promotion_payment
  ON public.payment_transactions(job_id)
  WHERE purpose = 'job_promote' AND job_id IS NOT NULL
    AND status IN ('pending', 'under_review', 'verified');

CREATE INDEX IF NOT EXISTS jobs_promoted_ticker_idx
  ON public.jobs(promoted_at DESC)
  WHERE status = 'published' AND is_promoted = true;

-- Owners may edit job content and close their own listing, but promotion flags
-- can only be changed by the trusted payment finalizer.
CREATE OR REPLACE FUNCTION public.protect_job_promotion_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.is_promoted IS DISTINCT FROM OLD.is_promoted
      OR NEW.promoted_at IS DISTINCT FROM OLD.promoted_at)
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Job promotion can only be activated by verified payment finalization';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_job_promotion_fields_before_update ON public.jobs;
CREATE TRIGGER protect_job_promotion_fields_before_update
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.protect_job_promotion_fields();

CREATE OR REPLACE FUNCTION public.validate_payment_transaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unlock public.contact_unlocks%rowtype;
  v_job public.jobs%rowtype;
  v_request public.job_seeker_requests%rowtype;
  v_verified_total numeric(12,2);
  v_service_role boolean := COALESCE(auth.role(), '') = 'service_role';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.verified_by IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'New payment transactions must start pending and unverified';
    END IF;

    IF NEW.purpose = 'registration' THEN
      IF NEW.amount_yer <> 200 OR NEW.contact_unlock_id IS NOT NULL OR NEW.job_id IS NOT NULL OR NEW.seeker_request_id IS NOT NULL THEN
        RAISE EXCEPTION 'Legacy registration payments must be exactly 200 YER and cannot reference a job or contact request';
      END IF;
    ELSIF NEW.purpose = 'contact_unlock' THEN
      IF NEW.contact_unlock_id IS NULL OR NEW.job_id IS NOT NULL OR NEW.seeker_request_id IS NOT NULL OR NEW.amount_yer NOT IN (200, 400) THEN
        RAISE EXCEPTION 'Contact unlock payments require a contact request and an amount of 200 or 400 YER';
      END IF;

      SELECT * INTO v_unlock FROM public.contact_unlocks
      WHERE id = NEW.contact_unlock_id FOR UPDATE;
      IF NOT FOUND OR v_unlock.status <> 'locked' THEN
        RAISE EXCEPTION 'Contact unlock request does not exist or is not awaiting payment';
      END IF;
      IF NEW.payer_id NOT IN (v_unlock.requester_id, v_unlock.target_user_id) THEN
        RAISE EXCEPTION 'Payer must be a participant in the contact request';
      END IF;

      SELECT COALESCE(SUM(amount_yer), 0) INTO v_verified_total
      FROM public.payment_transactions
      WHERE contact_unlock_id = NEW.contact_unlock_id
        AND purpose = 'contact_unlock' AND status = 'verified';
      IF v_verified_total + NEW.amount_yer > 400 THEN
        RAISE EXCEPTION 'Contact unlock payments cannot exceed 400 YER';
      END IF;
    ELSIF NEW.purpose = 'job_publish' THEN
      IF NEW.amount_yer <> 200 OR NEW.job_id IS NULL OR NEW.contact_unlock_id IS NOT NULL OR NEW.seeker_request_id IS NOT NULL
         OR NEW.provider <> 'esaalat' OR NOT v_service_role THEN
        RAISE EXCEPTION 'Job publication payment must be a trusted Esaalat reservation for exactly 200 YER and one job';
      END IF;
      SELECT * INTO v_job FROM public.jobs WHERE id = NEW.job_id FOR UPDATE;
      IF NOT FOUND OR v_job.employer_id <> NEW.payer_id OR v_job.status <> 'draft' THEN
        RAISE EXCEPTION 'Only the owner may pay to publish their saved draft';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.employer_profiles ep
        WHERE ep.user_id = NEW.payer_id AND ep.verification_status = 'verified'
      ) THEN
        RAISE EXCEPTION 'Employer verification is required before publication payment';
      END IF;
    ELSIF NEW.purpose = 'job_promote' THEN
      IF NEW.amount_yer <> 200 OR NEW.job_id IS NULL OR NEW.contact_unlock_id IS NOT NULL OR NEW.seeker_request_id IS NOT NULL
         OR NEW.provider <> 'esaalat' OR NOT v_service_role THEN
        RAISE EXCEPTION 'Job promotion payment must be a trusted Esaalat reservation for exactly 200 YER';
      END IF;
      SELECT * INTO v_job FROM public.jobs WHERE id = NEW.job_id FOR UPDATE;
      IF NOT FOUND OR v_job.employer_id <> NEW.payer_id OR v_job.status <> 'published' OR v_job.is_promoted THEN
        RAISE EXCEPTION 'Only the owner may promote an active job that has not been promoted';
      END IF;
    ELSIF NEW.purpose = 'seeker_request_publish' THEN
      IF NEW.amount_yer <> 200 OR NEW.seeker_request_id IS NULL OR NEW.job_id IS NOT NULL
         OR NEW.contact_unlock_id IS NOT NULL OR NEW.provider <> 'esaalat' OR NOT v_service_role THEN
        RAISE EXCEPTION 'Seeker request publication payment must be a trusted Esaalat reservation for exactly 200 YER';
      END IF;
      SELECT * INTO v_request FROM public.job_seeker_requests WHERE id = NEW.seeker_request_id FOR UPDATE;
      IF NOT FOUND OR v_request.user_id <> NEW.payer_id OR v_request.status <> 'draft' THEN
        RAISE EXCEPTION 'Only the owner may pay to publish their saved work request';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported payment purpose';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT v_service_role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only trusted payment reviewers may update payment transactions';
  END IF;

  IF NEW.payer_id IS DISTINCT FROM OLD.payer_id
     OR NEW.purpose IS DISTINCT FROM OLD.purpose
     OR NEW.amount_yer IS DISTINCT FROM OLD.amount_yer
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.receipt_path IS DISTINCT FROM OLD.receipt_path
     OR NEW.contact_unlock_id IS DISTINCT FROM OLD.contact_unlock_id
     OR NEW.job_id IS DISTINCT FROM OLD.job_id
     OR NEW.seeker_request_id IS DISTINCT FROM OLD.seeker_request_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Payment details cannot be changed after submission';
  END IF;

  IF NEW.provider_reference IS DISTINCT FROM OLD.provider_reference
     AND NOT (
       v_service_role
       AND OLD.provider_reference IS NULL
       AND NEW.provider_reference IS NOT NULL
       AND OLD.status IN ('pending', 'under_review')
       AND NEW.status = 'verified'
     ) THEN
    RAISE EXCEPTION 'Provider reference may only be attached during trusted verification';
  END IF;

  IF NEW.status = 'verified' THEN
    IF NEW.verified_at IS NULL THEN RAISE EXCEPTION 'Verified payments require verified_at'; END IF;
    IF NOT v_service_role AND (NEW.verified_by IS NULL OR NEW.verified_by <> auth.uid()) THEN
      RAISE EXCEPTION 'Administrator-verified payments require the current administrator';
    END IF;

    IF NEW.purpose = 'contact_unlock' THEN
      SELECT * INTO v_unlock FROM public.contact_unlocks
      WHERE id = NEW.contact_unlock_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Contact unlock request does not exist'; END IF;
      SELECT COALESCE(SUM(amount_yer), 0) INTO v_verified_total
      FROM public.payment_transactions
      WHERE contact_unlock_id = NEW.contact_unlock_id
        AND purpose = 'contact_unlock' AND status = 'verified' AND id <> NEW.id;
      IF v_verified_total + NEW.amount_yer > 400 THEN
        RAISE EXCEPTION 'Verified contact unlock payments cannot exceed 400 YER';
      END IF;
    ELSIF NEW.purpose = 'job_publish' THEN
      SELECT * INTO v_job FROM public.jobs WHERE id = NEW.job_id FOR UPDATE;
      IF NOT FOUND OR v_job.employer_id <> NEW.payer_id THEN
        RAISE EXCEPTION 'Publication payment does not match its job owner';
      END IF;
    ELSIF NEW.purpose = 'job_promote' THEN
      SELECT * INTO v_job FROM public.jobs WHERE id = NEW.job_id FOR UPDATE;
      IF NOT FOUND OR v_job.employer_id <> NEW.payer_id OR v_job.status <> 'published' THEN
        RAISE EXCEPTION 'Promotion payment does not match an active job owned by the payer';
      END IF;
    ELSIF NEW.purpose = 'seeker_request_publish' THEN
      SELECT * INTO v_request FROM public.job_seeker_requests WHERE id = NEW.seeker_request_id FOR UPDATE;
      IF NOT FOUND OR v_request.user_id <> NEW.payer_id THEN
        RAISE EXCEPTION 'Publication payment does not match its work-request owner';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_payment_transaction_before_write ON public.payment_transactions;
CREATE TRIGGER validate_payment_transaction_before_write
  BEFORE INSERT OR UPDATE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.validate_payment_transaction();

CREATE OR REPLACE FUNCTION public.finalize_esaalat_payment(
  p_payment_id uuid,
  p_provider_reference text,
  p_receipt_number text,
  p_verified_at timestamptz
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payment_transactions%rowtype;
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
BEGIN
  UPDATE public.payment_transactions
  SET status = 'verified',
      provider_reference = p_provider_reference,
      receipt_number = p_receipt_number,
      verified_at = p_verified_at,
      updated_at = p_verified_at,
      review_note = NULL
  WHERE id = p_payment_id AND provider = 'esaalat'
    AND status IN ('pending', 'under_review')
  RETURNING * INTO v_payment;

  IF NOT FOUND THEN RETURN false; END IF;

  IF v_payment.purpose = 'job_publish' THEN
    UPDATE public.jobs
    SET status = 'published', published_at = p_verified_at, updated_at = p_verified_at
    WHERE id = v_payment.job_id
      AND employer_id = v_payment.payer_id
      AND status = 'draft';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The paid draft could not be published; payment finalization rolled back';
    END IF;

    INSERT INTO public.notifications(user_id, title, body, kind, related_id)
    VALUES (
      v_payment.payer_id,
      'تم نشر إعلانك بنجاح',
      'تم تأكيد رسوم النشر البالغة 200 ريال يمني وأصبح إعلانك متاحاً للجميع.',
      'job_published',
      v_payment.job_id
    );

  ELSIF v_payment.purpose = 'job_promote' THEN
    UPDATE public.jobs
    SET is_promoted = true, promoted_at = p_verified_at, updated_at = p_verified_at
    WHERE id = v_payment.job_id
      AND employer_id = v_payment.payer_id
      AND status = 'published'
      AND is_promoted = false;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The paid job could not be promoted; payment finalization rolled back';
    END IF;

    INSERT INTO public.notifications(user_id, title, body, kind, related_id)
    VALUES (
      v_payment.payer_id,
      'تم ترويج وظيفتك بنجاح',
      'تم تأكيد رسوم الترويج البالغة 200 ريال يمني. ظهرت الوظيفة في شريط الترويج أعلى التطبيق للجميع.',
      'job_promoted',
      v_payment.job_id
    );

  ELSIF v_payment.purpose = 'seeker_request_publish' THEN
    UPDATE public.job_seeker_requests
    SET status = 'published', published_at = p_verified_at, updated_at = p_verified_at
    WHERE id = v_payment.seeker_request_id
      AND user_id = v_payment.payer_id
      AND status = 'draft';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The paid work request could not be published; payment finalization rolled back';
    END IF;

    INSERT INTO public.notifications(user_id, title, body, kind, related_id)
    VALUES (
      v_payment.payer_id,
      'تم نشر طلبك للعمل بنجاح',
      'تم تأكيد رسوم نشر طلب العمل البالغة 200 ريال يمني وأصبح ملفك المهني ظاهراً في قوائم المهن.',
      'seeker_request_published',
      v_payment.seeker_request_id
    );

  ELSIF v_payment.purpose = 'contact_unlock' THEN
    IF v_payment.contact_unlock_id IS NULL THEN
      RAISE EXCEPTION 'Contact unlock payment has no request id';
    END IF;

    SELECT * INTO v_unlock FROM public.contact_unlocks
    WHERE id = v_payment.contact_unlock_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Contact request not found'; END IF;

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

    SELECT * INTO v_unlock FROM public.contact_unlocks
    WHERE id = v_payment.contact_unlock_id FOR UPDATE;

    IF v_unlock.requester_paid AND v_unlock.target_paid
       AND v_unlock.requester_approved AND v_unlock.target_approved THEN
      INSERT INTO public.conversations(contact_unlock_id, word_limit, is_open)
      VALUES (v_unlock.id, 1000, true)
      ON CONFLICT (contact_unlock_id) DO UPDATE SET is_open = true
      RETURNING id INTO v_conversation_id;

      IF v_conversation_id IS NULL THEN
        SELECT id INTO v_conversation_id FROM public.conversations
        WHERE contact_unlock_id = v_unlock.id;
      END IF;

      INSERT INTO public.conversation_members(conversation_id, user_id)
      VALUES (v_conversation_id, v_unlock.requester_id),
             (v_conversation_id, v_unlock.target_user_id)
      ON CONFLICT (conversation_id, user_id) DO NOTHING;

      UPDATE public.contact_unlocks SET status = 'available', updated_at = p_verified_at
      WHERE id = v_unlock.id;
    END IF;

    INSERT INTO public.notifications(user_id, title, body, kind, related_id)
    VALUES
      (v_unlock.requester_id, 'تحديث رسوم فتح التواصل',
       CASE WHEN v_unlock.requester_paid AND v_unlock.target_paid
                  AND v_unlock.requester_approved AND v_unlock.target_approved
            THEN 'اكتملت رسوم الطرفين وموافقتهما. أصبحت المحادثة متاحة الآن.'
            ELSE 'تم تأكيد دفعة عبر إيصالات. راجع طلب التواصل لمعرفة المبلغ المتبقي والموافقة المطلوبة.'
       END,
       'contact_payment_verified', v_unlock.id),
      (v_unlock.target_user_id, 'تحديث رسوم فتح التواصل',
       CASE WHEN v_unlock.requester_paid AND v_unlock.target_paid
                  AND v_unlock.requester_approved AND v_unlock.target_approved
            THEN 'اكتملت رسوم الطرفين وموافقتهما. أصبحت المحادثة متاحة الآن.'
            ELSE 'تم تأكيد دفعة عبر إيصالات. راجع طلب التواصل لمعرفة المبلغ المتبقي والموافقة المطلوبة.'
       END,
       'contact_payment_verified', v_unlock.id);
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_esaalat_payment(uuid, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_esaalat_payment(uuid, text, text, timestamptz) TO service_role;

CREATE OR REPLACE VIEW public.public_job_listings
WITH (security_barrier = true)
AS
SELECT
  j.id,
  j.employer_id,
  j.title,
  j.description,
  j.city,
  j.district,
  j.employment_type,
  j.work_shift,
  j.salary_min,
  j.salary_max,
  j.requirements,
  j.published_at,
  COALESCE(NULLIF(ep.organization_name, ''), 'جهة عمل موثقة') AS organization_name,
  j.category_id,
  c.name_ar AS category_name,
  parent.name_ar AS category_group,
  j.profession_fields,
  c.profession_fields AS profession_field_definitions,
  j.is_promoted,
  j.promoted_at
FROM public.jobs j
LEFT JOIN public.employer_profiles ep ON ep.user_id = j.employer_id
LEFT JOIN public.job_categories c ON c.id = j.category_id
LEFT JOIN public.job_categories parent ON parent.id = c.parent_id
WHERE j.status = 'published'
  AND ep.verification_status = 'verified';

GRANT SELECT ON public.public_job_listings TO anon, authenticated;

COMMENT ON COLUMN public.jobs.is_promoted IS
  'True only after the 200 YER Esaalat promotion payment is verified.';
