-- Security hardening for the existing Esaalat integration.
-- Additive/corrective migration. Does not delete application data or existing payment history.
-- Prerequisites: the base tables must already exist, and these migrations
-- must be applied first:
--   20261203210000_security_and_business_rules.sql
--   20261204010000_payment_integrity.sql
--   20261204210000_esaalat_payment_integration.sql
--   20261204220000_contact_unlock_approval.sql
--   20261204230000_conversation_message_rules.sql
--   20261204240000_registration_payment_gate.sql
-- This is not a standalone initial-schema migration. Do not run the initial
-- schema migration against an existing populated database.
--
-- The registration-payment-gate migration already grandfathered profiles that
-- existed at that time. Do not repeat that backfill here: doing so would wrongly
-- mark accounts created after that migration as paid.

-- Reassert the Esaalat metadata columns introduced by the prerequisite migration.
ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS esaalat_intent_id uuid,
  ADD COLUMN IF NOT EXISTS esaalat_order_id uuid,
  ADD COLUMN IF NOT EXISTS esaalat_payment_code text,
  ADD COLUMN IF NOT EXISTS receipt_number text,
  ADD COLUMN IF NOT EXISTS esaalat_wallet_id uuid,
  ADD COLUMN IF NOT EXISTS esaalat_provider text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS registration_paid boolean NOT NULL DEFAULT false;

-- Existing-account grandfathering was performed by the prerequisite
-- registration-payment-gate migration. Keep subsequent unpaid profiles false.

-- Keep the existing UUID signature used by earlier policies, but prevent a
-- normal authenticated user from probing another account's payment state.
CREATE OR REPLACE FUNCTION public.has_paid_registration(p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    WHEN p_user_id = auth.uid()
      OR COALESCE(auth.role(), '') = 'service_role'
      OR public.is_admin()
    THEN COALESCE((
      SELECT p.registration_paid
      FROM public.profiles p
      WHERE p.id = p_user_id
    ), false)
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.has_paid_registration(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_paid_registration(uuid) TO authenticated, service_role;

-- Protect the registration flag from all client-side edits.
CREATE OR REPLACE FUNCTION public.protect_registration_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.registration_paid IS DISTINCT FROM OLD.registration_paid
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Registration payment status is managed by the trusted payment service';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_registration_paid_before_update ON public.profiles;
CREATE TRIGGER protect_registration_paid_before_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_registration_paid();

-- A client must not create a profile that starts with a paid registration flag.
-- New accounts remain unpaid; only the trusted service role may seed this flag.
CREATE OR REPLACE FUNCTION public.protect_registration_paid_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $protect_registration_paid_insert$
BEGIN
  IF NEW.registration_paid IS DISTINCT FROM false
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Registration payment status is managed by the trusted payment service';
  END IF;
  RETURN NEW;
END;
$protect_registration_paid_insert$;

DROP TRIGGER IF EXISTS protect_registration_paid_before_insert ON public.profiles;
CREATE TRIGGER protect_registration_paid_before_insert
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_registration_paid_on_insert();

-- Ensure verified registration payments activate the account exactly once.
CREATE OR REPLACE FUNCTION public.mark_registration_payment_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.purpose = 'registration'
     AND NEW.status = 'verified'
     AND OLD.status IS DISTINCT FROM 'verified' THEN
    UPDATE public.profiles
      SET registration_paid = true, updated_at = now()
      WHERE id = NEW.payer_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS mark_registration_payment_paid_after_verification
  ON public.payment_transactions;
CREATE TRIGGER mark_registration_payment_paid_after_verification
  AFTER UPDATE OF status ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.mark_registration_payment_paid();

-- Registration is a one-time account fee, not a reason to prevent users from
-- maintaining their own basic profile while they complete registration.
DROP POLICY IF EXISTS "users update own profile" ON public.profiles;
DROP POLICY IF EXISTS "paid users update own profile" ON public.profiles;
CREATE POLICY "users update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- Employer users may edit only unsubmitted/rejected verification records.
-- They cannot set verification_status to verified themselves.
DROP POLICY IF EXISTS "employers submit own verification profile" ON public.employer_profiles;
DROP POLICY IF EXISTS "paid employers submit own verification profile" ON public.employer_profiles;
CREATE POLICY "paid employers submit own verification profile"
  ON public.employer_profiles FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.has_paid_registration()
    AND verification_status = 'not_submitted'
    AND verified_at IS NULL
  );

DROP POLICY IF EXISTS "employers update own unverified profile" ON public.employer_profiles;
DROP POLICY IF EXISTS "paid employers update own unverified profile" ON public.employer_profiles;
CREATE POLICY "paid employers update own unverified profile"
  ON public.employer_profiles FOR UPDATE TO authenticated
  USING (
    (user_id = auth.uid()
      AND public.has_paid_registration()
      AND verification_status IN ('not_submitted', 'rejected'))
    OR public.is_admin()
  )
  WITH CHECK (
    (user_id = auth.uid()
      AND public.has_paid_registration()
      AND verification_status IN ('not_submitted', 'rejected')
      AND verified_at IS NULL)
    OR public.is_admin()
  );

-- Require paid registration for editing jobs as well as creating them.
DROP POLICY IF EXISTS "employers update own jobs" ON public.jobs;
CREATE POLICY "paid employers update own jobs"
  ON public.jobs FOR UPDATE TO authenticated
  USING (
    (employer_id = auth.uid() AND public.has_paid_registration())
    OR public.is_admin()
  )
  WITH CHECK (
    (employer_id = auth.uid() AND public.has_paid_registration())
    OR public.is_admin()
  );

-- Rebuild job creation policy with both registration and employer verification gates.
DROP POLICY IF EXISTS "verified employers create jobs" ON public.jobs;
DROP POLICY IF EXISTS "paid verified employers create jobs" ON public.jobs;
CREATE POLICY "paid verified employers create jobs"
  ON public.jobs FOR INSERT TO authenticated
  WITH CHECK (
    (
      employer_id = auth.uid()
      AND public.has_paid_registration()
      AND EXISTS (
        SELECT 1 FROM public.employer_profiles ep
        WHERE ep.user_id = auth.uid()
          AND ep.verification_status = 'verified'
      )
    )
    OR public.is_admin()
  );

-- Professional profile, applications, saved jobs and contact requests require
-- a paid registration. Admins retain their administrative access.
DROP POLICY IF EXISTS "seekers manage own professional profile" ON public.job_seeker_profiles;
DROP POLICY IF EXISTS "paid seekers manage own professional profile" ON public.job_seeker_profiles;
CREATE POLICY "paid seekers manage own professional profile"
  ON public.job_seeker_profiles FOR ALL TO authenticated
  USING (
    (user_id = auth.uid() AND public.has_paid_registration())
    OR public.is_admin()
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.has_paid_registration())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "seekers apply to published jobs" ON public.applications;
DROP POLICY IF EXISTS "paid seekers apply to published jobs" ON public.applications;
CREATE POLICY "paid seekers apply to published jobs"
  ON public.applications FOR INSERT TO authenticated
  WITH CHECK (
    applicant_id = auth.uid()
    AND public.has_paid_registration()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'job_seeker'
        AND p.is_active = true
    )
    AND EXISTS (
      SELECT 1 FROM public.jobs j
      WHERE j.id = applications.job_id
        AND j.status = 'published'
    )
  );

DROP POLICY IF EXISTS "applicants withdraw or employers review applications" ON public.applications;
DROP POLICY IF EXISTS "paid participants update applications" ON public.applications;
CREATE POLICY "paid participants update applications"
  ON public.applications FOR UPDATE TO authenticated
  USING (
    (public.has_paid_registration() AND (
      applicant_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = applications.job_id
          AND j.employer_id = auth.uid()
      )
    ))
    OR public.is_admin()
  )
  WITH CHECK (
    (public.has_paid_registration() AND (
      applicant_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = applications.job_id
          AND j.employer_id = auth.uid()
      )
    ))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "users manage saved jobs" ON public.saved_jobs;
DROP POLICY IF EXISTS "paid users manage saved jobs" ON public.saved_jobs;
CREATE POLICY "paid users manage saved jobs"
  ON public.saved_jobs FOR ALL TO authenticated
  USING (
    (user_id = auth.uid() AND public.has_paid_registration())
    OR public.is_admin()
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.has_paid_registration())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "requesters create contact unlocks" ON public.contact_unlocks;
DROP POLICY IF EXISTS "paid requesters create contact unlocks" ON public.contact_unlocks;
CREATE POLICY "paid requesters create contact unlocks"
  ON public.contact_unlocks FOR INSERT TO authenticated
  WITH CHECK (
    (
      requester_id = auth.uid()
      AND status = 'locked'
      AND public.has_paid_registration()
    )
    OR public.is_admin()
  );

-- Applications must retain their original job and applicant identity. This
-- prevents either party from redirecting an existing application to another
-- user or job while still allowing the permitted status/message updates.
CREATE OR REPLACE FUNCTION public.protect_application_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin()
     AND (
       NEW.applicant_id IS DISTINCT FROM OLD.applicant_id
       OR NEW.job_id IS DISTINCT FROM OLD.job_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
     ) THEN
    RAISE EXCEPTION 'Application owner, job and creation time cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_application_identity_before_update
  ON public.applications;
CREATE TRIGGER protect_application_identity_before_update
  BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.protect_application_identity();

-- Lock Esaalat identifiers, wallet metadata and receipt numbers to trusted
-- server-side functions. The application may still submit ordinary/manual
-- pending payment rows under the existing RLS policy.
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

DROP TRIGGER IF EXISTS guard_esaalat_payment_metadata_before_write
  ON public.payment_transactions;
CREATE TRIGGER guard_esaalat_payment_metadata_before_write
  BEFORE INSERT OR UPDATE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_esaalat_payment_metadata();

-- Serialize contact-payment reservations and count pending commitments as well as
-- verified payments. This prevents two participants from concurrently reserving
-- 400 YER each (or otherwise reserving more than the 400 YER total).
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

  -- Lock the parent request before summing, serializing inserts and verification
  -- transitions for both participants on the same contact request.
  PERFORM 1
  FROM public.contact_unlocks
  WHERE id = NEW.contact_unlock_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contact unlock request does not exist';
  END IF;

  SELECT COALESCE(SUM(amount_yer), 0)
    INTO v_reserved_total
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

-- Preserve the cumulative 1000-word conversation trigger. The earlier
-- conversation migration also installed a separate per-message limit trigger;
-- remove that trigger so the intended limit remains cumulative across the chat.
DROP TRIGGER IF EXISTS enforce_conversation_message_rules_before_insert
  ON public.messages;

-- This additional trigger checks that the conversation is open and the sender
-- is a member; it deliberately does not introduce a per-message word limit.
CREATE OR REPLACE FUNCTION public.enforce_conversation_sender_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_open boolean;
BEGIN
  SELECT c.is_open
    INTO v_is_open
  FROM public.conversations c
  WHERE c.id = NEW.conversation_id
  FOR UPDATE;

  IF NOT FOUND OR NOT v_is_open THEN
    RAISE EXCEPTION 'This conversation is not open';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.conversation_members cm
    WHERE cm.conversation_id = NEW.conversation_id
      AND cm.user_id = NEW.sender_id
  ) THEN
    RAISE EXCEPTION 'Sender is not a member of this conversation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_conversation_sender_membership_before_insert
  ON public.messages;
CREATE TRIGGER enforce_conversation_sender_membership_before_insert
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.enforce_conversation_sender_membership();

COMMENT ON FUNCTION public.guard_esaalat_payment_metadata() IS
  'Prevents client-side insertion or modification of Esaalat identifiers and receipts.';
COMMENT ON FUNCTION public.enforce_conversation_sender_membership() IS
  'Checks open conversation membership while preserving the existing cumulative word-limit trigger.';
