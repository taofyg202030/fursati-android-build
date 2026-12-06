-- Paid publication of job-seeker work requests; registration and browsing remain free.
CREATE TABLE IF NOT EXISTS public.job_seeker_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  profession_name text NOT NULL CHECK (char_length(trim(profession_name)) BETWEEN 2 AND 120),
  profession_slug text,
  city text NOT NULL CHECK (char_length(trim(city)) >= 2),
  experience_years numeric(5,2) CHECK (experience_years IS NULL OR experience_years BETWEEN 0 AND 80),
  work_shift text[] NOT NULL DEFAULT '{}',
  employment_type text[] NOT NULL DEFAULT '{}',
  skills text[] NOT NULL DEFAULT '{}',
  bio text,
  profession_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE INDEX IF NOT EXISTS job_seeker_requests_published_profession_idx
  ON public.job_seeker_requests(profession_slug, published_at DESC)
  WHERE status = 'published';
CREATE INDEX IF NOT EXISTS job_seeker_requests_user_status_idx
  ON public.job_seeker_requests(user_id, status, created_at DESC);

ALTER TABLE public.job_seeker_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public can view published work requests" ON public.job_seeker_requests;
CREATE POLICY "public can view published work requests"
  ON public.job_seeker_requests FOR SELECT TO anon, authenticated
  USING (status = 'published' OR user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "seekers create own work request drafts" ON public.job_seeker_requests;
CREATE POLICY "seekers create own work request drafts"
  ON public.job_seeker_requests FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'draft'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'job_seeker'));
DROP POLICY IF EXISTS "seekers update own work request drafts" ON public.job_seeker_requests;
CREATE POLICY "seekers update own work request drafts"
  ON public.job_seeker_requests FOR UPDATE TO authenticated
  USING (user_id = auth.uid() AND status = 'draft')
  WITH CHECK (user_id = auth.uid() AND status = 'draft');

ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS seeker_request_id uuid REFERENCES public.job_seeker_requests(id) ON DELETE RESTRICT;
ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_purpose_check;
ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_purpose_check
  CHECK (purpose IN ('registration', 'contact_unlock', 'job_publish', 'seeker_request_publish'));

CREATE UNIQUE INDEX IF NOT EXISTS one_active_seeker_request_publication_payment
  ON public.payment_transactions(seeker_request_id)
  WHERE purpose = 'seeker_request_publish'
    AND seeker_request_id IS NOT NULL
    AND status IN ('pending', 'under_review', 'verified');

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

COMMENT ON TABLE public.job_seeker_requests IS
  'Public job-seeker requests, visible only after trusted confirmation of the 200 YER publication fee.';

REVOKE SELECT ON public.job_seeker_requests FROM anon, authenticated;
GRANT SELECT (
  id, profession_name, profession_slug, city, experience_years,
  work_shift, employment_type, skills, bio, profession_fields, status, published_at
) ON public.job_seeker_requests TO anon, authenticated;
GRANT INSERT, UPDATE ON public.job_seeker_requests TO authenticated;
GRANT ALL ON public.job_seeker_requests TO service_role;

CREATE OR REPLACE FUNCTION public.get_my_seeker_request_drafts()
RETURNS TABLE(id uuid, profession_name text, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.id, r.profession_name, r.created_at
  FROM public.job_seeker_requests r
  WHERE r.user_id = auth.uid() AND r.status = 'draft'
  ORDER BY r.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_my_seeker_request_drafts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_seeker_request_drafts() TO authenticated;
