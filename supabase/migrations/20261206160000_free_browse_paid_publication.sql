-- Free browsing and account creation; payment is required only for publication
-- and contact unlock. Additive and corrective: preserve existing profiles, jobs,
-- payment history, applications, conversations and media.

ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS esaalat_intent_id uuid,
  ADD COLUMN IF NOT EXISTS esaalat_order_id uuid,
  ADD COLUMN IF NOT EXISTS esaalat_payment_code text,
  ADD COLUMN IF NOT EXISTS receipt_number text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS esaalat_wallet_id uuid,
  ADD COLUMN IF NOT EXISTS esaalat_provider text,
  ADD COLUMN IF NOT EXISTS job_id uuid REFERENCES public.jobs(id) ON DELETE RESTRICT;

-- The old registration purpose remains valid for historical rows only.
ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_purpose_check;
ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_purpose_check
  CHECK (purpose IN ('registration', 'contact_unlock', 'job_publish'));

ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_provider_check;
ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_provider_check
  CHECK (provider IN ('jeeb', 'alkuraimi', 'jawali', 'one_cash', 'floosak', 'manual', 'esaalat'));

CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_esaalat_intent_unique
  ON public.payment_transactions(esaalat_intent_id)
  WHERE esaalat_intent_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_receipt_number_unique
  ON public.payment_transactions(receipt_number)
  WHERE receipt_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS one_active_job_publication_payment
  ON public.payment_transactions(job_id)
  WHERE purpose = 'job_publish'
    AND job_id IS NOT NULL
    AND status IN ('pending', 'under_review', 'verified');

-- Some production databases were created before updated_at was added to this table.
ALTER TABLE public.contact_unlocks
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Remove any registration-payment policies left by an earlier deployment.
-- Account registration, profiles, applications and browsing are not paywalled.
DROP POLICY IF EXISTS "paid seekers manage own professional profile" ON public.job_seeker_profiles;
DROP POLICY IF EXISTS "paid employers submit own verification profile" ON public.employer_profiles;
DROP POLICY IF EXISTS "paid employers update own unverified profile" ON public.employer_profiles;
DROP POLICY IF EXISTS "paid users update own profile" ON public.profiles;
DROP POLICY IF EXISTS "paid employers update own jobs" ON public.jobs;
DROP POLICY IF EXISTS "employers update own jobs" ON public.jobs;
CREATE POLICY "employers update own jobs"
  ON public.jobs FOR UPDATE TO authenticated
  USING (employer_id = auth.uid() OR public.is_admin())
  WITH CHECK (employer_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS "paid verified employers create jobs" ON public.jobs;
DROP POLICY IF EXISTS "paid seekers apply to published jobs" ON public.applications;
DROP POLICY IF EXISTS "paid participants update applications" ON public.applications;
DROP POLICY IF EXISTS "paid users manage saved jobs" ON public.saved_jobs;
DROP POLICY IF EXISTS "paid requesters create contact unlocks" ON public.contact_unlocks;

DROP POLICY IF EXISTS "seekers manage own professional profile" ON public.job_seeker_profiles;
CREATE POLICY "seekers manage own professional profile"
  ON public.job_seeker_profiles FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "employers submit own verification profile" ON public.employer_profiles;
CREATE POLICY "employers submit own verification profile"
  ON public.employer_profiles FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND verification_status = 'not_submitted');

DROP POLICY IF EXISTS "employers update own unverified profile" ON public.employer_profiles;
CREATE POLICY "employers update own unverified profile"
  ON public.employer_profiles FOR UPDATE TO authenticated
  USING ((user_id = auth.uid() AND verification_status IN ('not_submitted', 'rejected')) OR public.is_admin())
  WITH CHECK ((user_id = auth.uid() AND verification_status IN ('not_submitted', 'rejected') AND verified_at IS NULL) OR public.is_admin());

DROP POLICY IF EXISTS "seekers apply to published jobs" ON public.applications;
CREATE POLICY "seekers apply to published jobs"
  ON public.applications FOR INSERT TO authenticated
  WITH CHECK (
    applicant_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.id = applications.job_id AND j.status = 'published'
    )
  );

DROP POLICY IF EXISTS "applicants withdraw or employers review applications" ON public.applications;
CREATE POLICY "applicants withdraw or employers review applications"
  ON public.applications FOR UPDATE TO authenticated
  USING (
    applicant_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = applications.job_id AND j.employer_id = auth.uid())
    OR public.is_admin()
  )
  WITH CHECK (
    applicant_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = applications.job_id AND j.employer_id = auth.uid())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "users manage saved jobs" ON public.saved_jobs;
CREATE POLICY "users manage saved jobs"
  ON public.saved_jobs FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "requesters create contact unlocks" ON public.contact_unlocks;
CREATE POLICY "requesters create contact unlocks"
  ON public.contact_unlocks FOR INSERT TO authenticated
  WITH CHECK (requester_id = auth.uid() AND status = 'locked');

-- A job must first be saved as a draft. Only the trusted payment finalizer
-- (or an administrator) can transition it to published.
DROP POLICY IF EXISTS "verified employers create jobs" ON public.jobs;
DROP POLICY IF EXISTS "paid verified employers create jobs" ON public.jobs;
CREATE POLICY "verified employers create draft jobs"
  ON public.jobs FOR INSERT TO authenticated
  WITH CHECK (
    (
      employer_id = auth.uid()
      AND status = 'draft'
      AND EXISTS (
        SELECT 1 FROM public.employer_profiles ep
        WHERE ep.user_id = auth.uid() AND ep.verification_status = 'verified'
      )
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "paid employers update own jobs" ON public.jobs;
CREATE OR REPLACE FUNCTION public.guard_job_publication()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'published'
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'A job can only be published after verified publication payment';
  END IF;

  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin()
     AND NOT EXISTS (
       SELECT 1 FROM public.employer_profiles ep
       WHERE ep.user_id = NEW.employer_id
         AND ep.verification_status = 'verified'
     ) THEN
    RAISE EXCEPTION 'Only verified employers may create or edit job listings';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_job_publication_before_write ON public.jobs;
CREATE TRIGGER guard_job_publication_before_write
  BEFORE INSERT OR UPDATE OF status, employer_id ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.guard_job_publication();

-- Prevent duplicate contact requests for the same job and pair, regardless of direction.
CREATE UNIQUE INDEX IF NOT EXISTS contact_unlocks_one_pair_per_job
  ON public.contact_unlocks (
    related_job_id,
    LEAST(requester_id, target_user_id),
    GREATEST(requester_id, target_user_id)
  )
  WHERE related_job_id IS NOT NULL;

-- Both sides of an accepted application may initiate a contact request.
CREATE OR REPLACE FUNCTION public.validate_contact_unlock_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.jobs j
    JOIN public.applications a ON a.job_id = j.id AND a.status = 'accepted'
    WHERE j.id = NEW.related_job_id
      AND (
        (j.employer_id = NEW.requester_id AND a.applicant_id = NEW.target_user_id)
        OR
        (j.employer_id = NEW.target_user_id AND a.applicant_id = NEW.requester_id)
      )
  ) THEN
    RAISE EXCEPTION 'Contact requests are limited to the employer and an accepted applicant for the same job';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_contact_unlock_request_before_insert ON public.contact_unlocks;
CREATE TRIGGER validate_contact_unlock_request_before_insert
  BEFORE INSERT ON public.contact_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.validate_contact_unlock_request();

-- Validate the new publication-payment purpose while preserving contact-unlock
-- payment validation and trusted-only verification.
CREATE OR REPLACE FUNCTION public.validate_payment_transaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unlock public.contact_unlocks%rowtype;
  v_job public.jobs%rowtype;
  v_verified_total numeric(12,2);
  v_service_role boolean := COALESCE(auth.role(), '') = 'service_role';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.verified_by IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'New payment transactions must start pending and unverified';
    END IF;

    IF NEW.purpose = 'registration' THEN
      IF NEW.amount_yer <> 200 OR NEW.contact_unlock_id IS NOT NULL OR NEW.job_id IS NOT NULL THEN
        RAISE EXCEPTION 'Legacy registration payments must be exactly 200 YER and cannot reference a job or contact request';
      END IF;
    ELSIF NEW.purpose = 'contact_unlock' THEN
      IF NEW.contact_unlock_id IS NULL OR NEW.job_id IS NOT NULL OR NEW.amount_yer NOT IN (200, 400) THEN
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
      IF NEW.amount_yer <> 200 OR NEW.job_id IS NULL OR NEW.contact_unlock_id IS NOT NULL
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

COMMENT ON COLUMN public.payment_transactions.job_id IS
  'Job listing funded by a one-time 200 YER publication payment.';
COMMENT ON FUNCTION public.finalize_esaalat_payment(uuid, text, text, timestamptz) IS
  'Atomically verifies Esaalat payment, publishes paid drafts, or advances a contact unlock.';


-- Prevent clients from forging Esaalat intent IDs, wallet IDs or receipt numbers.
CREATE OR REPLACE FUNCTION public.guard_esaalat_payment_metadata()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.provider = 'esaalat'
       OR NEW.esaalat_intent_id IS NOT NULL
       OR NEW.esaalat_order_id IS NOT NULL
       OR NEW.esaalat_payment_code IS NOT NULL
       OR NEW.receipt_number IS NOT NULL
       OR NEW.esaalat_wallet_id IS NOT NULL
       OR NEW.esaalat_provider IS NOT NULL THEN
      RAISE EXCEPTION 'Esaalat payment metadata is server-managed';
    END IF;
  ELSE
    IF NEW.esaalat_intent_id IS DISTINCT FROM OLD.esaalat_intent_id
       OR NEW.esaalat_order_id IS DISTINCT FROM OLD.esaalat_order_id
       OR NEW.esaalat_payment_code IS DISTINCT FROM OLD.esaalat_payment_code
       OR NEW.receipt_number IS DISTINCT FROM OLD.receipt_number
       OR NEW.esaalat_wallet_id IS DISTINCT FROM OLD.esaalat_wallet_id
       OR NEW.esaalat_provider IS DISTINCT FROM OLD.esaalat_provider THEN
      RAISE EXCEPTION 'Esaalat payment metadata is server-managed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_esaalat_payment_metadata_before_write ON public.payment_transactions;
CREATE TRIGGER guard_esaalat_payment_metadata_before_write
  BEFORE INSERT OR UPDATE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_esaalat_payment_metadata();

-- Consent remains independent for each participant; a conversation is created
-- only after both shares have been paid and both participants have approved.
CREATE OR REPLACE FUNCTION public.approve_contact_unlock(p_unlock_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_unlock FROM public.contact_unlocks
  WHERE id = p_unlock_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contact request not found'; END IF;
  IF v_user_id NOT IN (v_unlock.requester_id, v_unlock.target_user_id) THEN
    RAISE EXCEPTION 'Only participants may approve this request';
  END IF;
  IF v_unlock.status = 'revoked' THEN RAISE EXCEPTION 'This contact request is revoked'; END IF;

  IF v_user_id = v_unlock.requester_id THEN
    UPDATE public.contact_unlocks SET requester_approved = true, updated_at = now() WHERE id = p_unlock_id;
  ELSE
    UPDATE public.contact_unlocks SET target_approved = true, updated_at = now() WHERE id = p_unlock_id;
  END IF;

  SELECT * INTO v_unlock FROM public.contact_unlocks
  WHERE id = p_unlock_id FOR UPDATE;

  IF v_unlock.requester_paid AND v_unlock.target_paid
     AND v_unlock.requester_approved AND v_unlock.target_approved THEN
    INSERT INTO public.conversations(contact_unlock_id, word_limit, is_open)
    VALUES (p_unlock_id, 1000, true)
    ON CONFLICT (contact_unlock_id) DO UPDATE SET is_open = true
    RETURNING id INTO v_conversation_id;

    IF v_conversation_id IS NULL THEN
      SELECT id INTO v_conversation_id FROM public.conversations WHERE contact_unlock_id = p_unlock_id;
    END IF;

    INSERT INTO public.conversation_members(conversation_id, user_id)
    VALUES (v_conversation_id, v_unlock.requester_id),
           (v_conversation_id, v_unlock.target_user_id)
    ON CONFLICT (conversation_id, user_id) DO NOTHING;

    UPDATE public.contact_unlocks SET status = 'available', updated_at = now()
    WHERE id = p_unlock_id;
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_contact_unlock(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_contact_unlock(uuid) TO authenticated;


-- Restore the basic self-profile update rule if an earlier registration gate replaced it.
DROP POLICY IF EXISTS "users update own profile" ON public.profiles;
CREATE POLICY "users update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- Serialize all pending and verified contact-payment reservations so concurrent
-- 200/400 requests can never reserve more than 400 YER for one contact request.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_contact_unlock_payment_per_payer
  ON public.payment_transactions(contact_unlock_id, payer_id)
  WHERE purpose = 'contact_unlock'
    AND contact_unlock_id IS NOT NULL
    AND status IN ('pending', 'under_review', 'verified');

CREATE OR REPLACE FUNCTION public.enforce_contact_payment_reserved_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reserved_total numeric(12,2);
BEGIN
  IF NEW.purpose <> 'contact_unlock'
     OR NEW.contact_unlock_id IS NULL
     OR NEW.status NOT IN ('pending', 'under_review', 'verified') THEN
    RETURN NEW;
  END IF;

  PERFORM 1 FROM public.contact_unlocks
  WHERE id = NEW.contact_unlock_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contact unlock request does not exist'; END IF;

  SELECT COALESCE(SUM(amount_yer), 0) INTO v_reserved_total
  FROM public.payment_transactions
  WHERE contact_unlock_id = NEW.contact_unlock_id
    AND purpose = 'contact_unlock'
    AND status IN ('pending', 'under_review', 'verified')
    AND id <> NEW.id;

  IF v_reserved_total + NEW.amount_yer > 400 THEN
    RAISE EXCEPTION 'Contact unlock reserved payments cannot exceed 400 YER';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_contact_payment_reserved_total_before_write
  ON public.payment_transactions;
CREATE TRIGGER enforce_contact_payment_reserved_total_before_write
  BEFORE INSERT OR UPDATE OF status, amount_yer, contact_unlock_id, purpose
  ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_contact_payment_reserved_total();


-- An applicant cannot mark their own application as accepted. Only the owner
-- of the related job can review, shortlist, accept or reject; applicants may
-- withdraw only while the application is still active.
CREATE OR REPLACE FUNCTION public.guard_application_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_job_owner boolean;
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role' OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.job_id IS DISTINCT FROM OLD.job_id
     OR NEW.applicant_id IS DISTINCT FROM OLD.applicant_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Application identity fields cannot be changed';
  END IF;

  IF OLD.applicant_id = auth.uid() THEN
    IF NEW.cover_message IS DISTINCT FROM OLD.cover_message
       OR NEW.status <> 'withdrawn'
       OR OLD.status NOT IN ('submitted', 'reviewing') THEN
      RAISE EXCEPTION 'Applicants may only withdraw an active application';
    END IF;
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.jobs j
    WHERE j.id = OLD.job_id AND j.employer_id = auth.uid()
  ) INTO v_is_job_owner;

  IF v_is_job_owner THEN
    IF NEW.cover_message IS DISTINCT FROM OLD.cover_message
       OR OLD.status NOT IN ('submitted', 'reviewing', 'shortlisted')
       OR NEW.status NOT IN ('reviewing', 'shortlisted', 'accepted', 'rejected') THEN
      RAISE EXCEPTION 'Invalid employer application status transition';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Not authorized to update this application';
END;
$$;

DROP TRIGGER IF EXISTS guard_application_update_before_update ON public.applications;
CREATE TRIGGER guard_application_update_before_update
  BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_application_update();
