BEGIN;

ALTER TABLE public.job_seeker_requests
  ADD COLUMN IF NOT EXISTS is_promoted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS promoted_at timestamptz,
  ADD COLUMN IF NOT EXISTS promoted_until timestamptz;

UPDATE public.job_seeker_requests
SET promoted_until = promoted_at + interval '7 days'
WHERE is_promoted = true AND promoted_at IS NOT NULL AND promoted_until IS NULL;

ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_purpose_check;

ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_purpose_check
  CHECK (purpose IN (
    'contact_unlock',
    'job_publish',
    'seeker_request_publish',
    'job_promote',
    'seeker_request_promote',
    'employer_search'
  ));

DROP INDEX IF EXISTS public.one_job_promotion_payment;

CREATE UNIQUE INDEX IF NOT EXISTS one_active_job_promotion_payment
  ON public.payment_transactions(job_id)
  WHERE purpose = 'job_promote'
    AND job_id IS NOT NULL
    AND status IN ('pending', 'under_review');

CREATE UNIQUE INDEX IF NOT EXISTS one_active_seeker_promotion_payment
  ON public.payment_transactions(seeker_request_id)
  WHERE purpose = 'seeker_request_promote'
    AND seeker_request_id IS NOT NULL
    AND status IN ('pending', 'under_review');

CREATE INDEX IF NOT EXISTS seeker_requests_active_promotion_order
  ON public.job_seeker_requests(promoted_until DESC, published_at DESC)
  WHERE status = 'published' AND is_promoted = true;

CREATE OR REPLACE FUNCTION public.set_seeker_request_promotion_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF NEW.is_promoted IS TRUE
     AND (TG_OP = 'INSERT'
          OR OLD.is_promoted IS DISTINCT FROM NEW.is_promoted
          OR OLD.promoted_at IS DISTINCT FROM NEW.promoted_at) THEN
    NEW.promoted_at := COALESCE(NEW.promoted_at, now());
    NEW.promoted_until := NEW.promoted_at + interval '7 days';
  ELSIF NEW.is_promoted IS NOT TRUE THEN
    NEW.promoted_until := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS set_seeker_request_promotion_expiry_before_write
  ON public.job_seeker_requests;

CREATE TRIGGER set_seeker_request_promotion_expiry_before_write
BEFORE INSERT OR UPDATE ON public.job_seeker_requests
FOR EACH ROW
EXECUTE FUNCTION public.set_seeker_request_promotion_expiry();

CREATE OR REPLACE FUNCTION public.protect_seeker_request_promotion_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.is_promoted, false)
       OR NEW.promoted_at IS NOT NULL
       OR NEW.promoted_until IS NOT NULL THEN
      RAISE EXCEPTION 'New seeker requests cannot be inserted as promoted';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.is_promoted IS DISTINCT FROM OLD.is_promoted
      OR NEW.promoted_at IS DISTINCT FROM OLD.promoted_at
      OR NEW.promoted_until IS DISTINCT FROM OLD.promoted_until)
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Seeker promotion can only be activated by verified payment finalization';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS protect_seeker_request_promotion_before_write
  ON public.job_seeker_requests;

CREATE TRIGGER protect_seeker_request_promotion_before_write
BEFORE INSERT OR UPDATE ON public.job_seeker_requests
FOR EACH ROW
EXECUTE FUNCTION public.protect_seeker_request_promotion_fields();

-- Patch the current validator without replacing unrelated payment protections.
DO $migration$
DECLARE
  v_def text;
  v_marker text := '    ELSIF NEW.purpose = ''seeker_request_publish'' THEN';
  v_pos1 integer;
  v_pos2 integer;
  v_branch_insert text := $branch$
    ELSIF NEW.purpose = 'seeker_request_promote' THEN
      IF NEW.amount_yer <> 200
         OR NEW.seeker_request_id IS NULL
         OR NEW.job_id IS NOT NULL
         OR NEW.contact_unlock_id IS NOT NULL
         OR NEW.provider NOT IN ('esaalat', 'manual')
         OR (NOT v_service_role AND NOT (
              NEW.provider = 'manual' AND auth.uid() = NEW.payer_id
            ))
         OR NEW.covers_other_share THEN
        RAISE EXCEPTION 'Seeker promotion payment must be exactly 200 YER for one request';
      END IF;
      SELECT * INTO v_request
      FROM public.job_seeker_requests
      WHERE id = NEW.seeker_request_id
      FOR UPDATE;
      IF NOT FOUND
         OR v_request.user_id <> NEW.payer_id
         OR v_request.status <> 'published'
         OR (v_request.is_promoted AND v_request.promoted_until > now()) THEN
        RAISE EXCEPTION 'Only the owner may promote a published request that is not actively promoted';
      END IF;
$branch$;
  v_branch_update text := $branch$
    ELSIF NEW.purpose = 'seeker_request_promote' THEN
      IF NEW.amount_yer <> 200 OR NEW.covers_other_share THEN
        RAISE EXCEPTION 'Seeker promotion verification requires exactly 200 YER';
      END IF;
      SELECT * INTO v_request
      FROM public.job_seeker_requests
      WHERE id = NEW.seeker_request_id
      FOR UPDATE;
      IF NOT FOUND
         OR v_request.user_id <> NEW.payer_id
         OR v_request.status <> 'published'
         OR (v_request.is_promoted AND v_request.promoted_until > NEW.verified_at) THEN
        RAISE EXCEPTION 'Promotion payment does not match an eligible published request owned by the payer';
      END IF;
$branch$;
BEGIN
  SELECT pg_get_functiondef('public.validate_payment_transaction()'::regprocedure)
  INTO v_def;

  IF position('OR v_job.is_promoted THEN' IN v_def) > 0 THEN
    v_def := replace(
      v_def,
      'OR v_job.is_promoted THEN',
      'OR (v_job.is_promoted AND v_job.promoted_until > now()) THEN'
    );
  ELSIF position('OR (v_job.is_promoted AND v_job.promoted_until > now()) THEN' IN v_def) = 0 THEN
    RAISE EXCEPTION 'Could not safely update job promotion validation';
  END IF;

  IF position('NEW.purpose = ''seeker_request_promote''' IN v_def) = 0 THEN
    v_pos1 := strpos(v_def, v_marker);
    IF v_pos1 = 0 THEN
      RAISE EXCEPTION 'Could not locate seeker publication insert validator';
    END IF;
    v_def := overlay(v_def placing v_branch_insert || v_marker
                     from v_pos1 for length(v_marker));

    v_pos1 := strpos(v_def, v_marker);
    v_pos2 := strpos(substring(v_def from v_pos1 + length(v_marker)), v_marker);
    IF v_pos2 = 0 THEN
      RAISE EXCEPTION 'Could not locate seeker publication update validator';
    END IF;
    v_pos2 := v_pos1 + length(v_marker) + v_pos2 - 1;
    v_def := overlay(v_def placing v_branch_update || v_marker
                     from v_pos2 for length(v_marker));
  END IF;

  EXECUTE v_def;
END;
$migration$;

-- Patch the Esaalat finalizer; the manual finalizer is cloned from this
-- updated implementation so both payment channels have identical effects.
DO $migration$
DECLARE
  v_def text;
  v_marker text := '  ELSIF v_payment.purpose = ''contact_unlock'' THEN';
  v_branch text := $branch$
  ELSIF v_payment.purpose = 'seeker_request_promote' THEN
    UPDATE public.job_seeker_requests
    SET is_promoted = true,
        promoted_at = p_verified_at,
        promoted_until = p_verified_at + interval '7 days',
        updated_at = p_verified_at
    WHERE id = v_payment.seeker_request_id
      AND user_id = v_payment.payer_id
      AND status = 'published'
      AND (is_promoted = false OR promoted_until <= p_verified_at);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The paid seeker request could not be promoted; payment finalization rolled back';
    END IF;
    INSERT INTO public.notifications(user_id, title, body, kind, related_id)
    VALUES (
      v_payment.payer_id,
      'تم ترويج طلبك للعمل بنجاح',
      'تم تأكيد رسوم الترويج البالغة 200 ريال. سيظهر طلبك ضمن الطلبات المروّجة لمدة 7 أيام.',
      'seeker_request_promoted',
      v_payment.seeker_request_id
    );
$branch$;
BEGIN
  SELECT pg_get_functiondef(
    'public.finalize_esaalat_payment(uuid,text,text,timestamptz)'::regprocedure
  ) INTO v_def;

  IF position('v_payment.purpose = ''seeker_request_promote''' IN v_def) = 0 THEN
    IF position('AND is_promoted = false;' IN v_def) > 0 THEN
      v_def := replace(
        v_def,
        'AND is_promoted = false;',
        'AND (is_promoted = false OR promoted_until <= p_verified_at);'
      );
    ELSIF position('AND (is_promoted = false OR promoted_until <= p_verified_at);' IN v_def) = 0 THEN
      RAISE EXCEPTION 'Could not safely enable job repromotion after expiry';
    END IF;

    IF position(v_marker IN v_def) = 0 THEN
      RAISE EXCEPTION 'Could not locate contact finalizer branch';
    END IF;
    v_def := replace(v_def, v_marker, v_branch || v_marker);
  END IF;

  EXECUTE v_def;
END;
$migration$;

-- Rebuild manual finalizer from the updated Esaalat finalizer.
DO $migration$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_functiondef(
    'public.finalize_esaalat_payment(uuid,text,text,timestamptz)'::regprocedure
  ) INTO v_def;

  IF position('public.finalize_esaalat_payment' IN v_def) = 0
     OR position('provider = ' || quote_literal('esaalat') IN v_def) = 0
     OR position('status = ' || quote_literal('verified') || ',' IN v_def) = 0 THEN
    RAISE EXCEPTION 'Manual finalizer source does not match the expected Esaalat implementation';
  END IF;

  v_def := replace(
    v_def,
    'public.finalize_esaalat_payment',
    'public.finalize_manual_wallet_payment'
  );
  v_def := replace(
    v_def,
    'provider = ' || quote_literal('esaalat'),
    'provider = ' || quote_literal('manual')
  );
  v_def := replace(
    v_def,
    'status = ' || quote_literal('verified') || ',',
    'status = ' || quote_literal('verified') || ',
      verified_by = auth.uid(),
      reviewed_by = auth.uid(),
      reviewed_at = p_verified_at,'
  );

  IF position('public.finalize_manual_wallet_payment' IN v_def) = 0
     OR position('provider = ' || quote_literal('manual') IN v_def) = 0
     OR position('provider = ' || quote_literal('esaalat') IN v_def) > 0
     OR position('verified_by = auth.uid()' IN v_def) = 0
     OR position('reviewed_by = auth.uid()' IN v_def) = 0
     OR position('reviewed_at = p_verified_at' IN v_def) = 0 THEN
    RAISE EXCEPTION 'Manual finalizer cloning verification failed';
  END IF;

  EXECUTE v_def;
END;
$migration$;

REVOKE ALL ON FUNCTION public.finalize_manual_wallet_payment(uuid,text,text,timestamptz)
  FROM PUBLIC, anon, authenticated;

-- Add the manual-wallet promotion purpose to the existing submission function.
DO $migration$
DECLARE
  v_def text;
  v_marker text := '    WHEN ''seeker_request_publish'' THEN';
  v_branch text := $branch$
    WHEN 'seeker_request_promote' THEN
      v_amount := 200;
      IF p_seeker_request_id IS NULL
         OR p_job_id IS NOT NULL
         OR p_contact_unlock_id IS NOT NULL
         OR p_employer_search_session_id IS NOT NULL
         OR NOT EXISTS (
           SELECT 1
           FROM public.job_seeker_requests r
           WHERE r.id = p_seeker_request_id
             AND r.user_id = v_user
             AND r.status = 'published'
             AND (r.is_promoted = false OR r.promoted_until <= now())
         ) THEN
        RAISE EXCEPTION 'لا يمكن ترويج طلب العمل المحدد';
      END IF;
$branch$;
BEGIN
  SELECT pg_get_functiondef(
    'public.submit_manual_wallet_payment(text,text,text,uuid,uuid,uuid,uuid,boolean,boolean)'::regprocedure
  ) INTO v_def;

  IF position('WHEN ''seeker_request_promote'' THEN' IN v_def) = 0 THEN
    IF position(v_marker IN v_def) = 0 THEN
      RAISE EXCEPTION 'Could not locate manual seeker publication payment branch';
    END IF;
    v_def := replace(v_def, v_marker, v_branch || v_marker);
  END IF;

  EXECUTE v_def;
END;
$migration$;


-- Secure public seeker directory with active promotions first.
DROP FUNCTION IF EXISTS public.get_public_seeker_requests();
DROP FUNCTION IF EXISTS private.get_public_seeker_requests();

CREATE FUNCTION private.get_public_seeker_requests()
RETURNS TABLE (
  id uuid, display_name text, age smallint, work_capabilities text,
  profession text, city text, education text, experience_summary text,
  experience_years numeric, previous_work text, status text,
  published_at timestamptz, is_promoted boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT
    r.id,
    CASE WHEN COALESCE(sp.hide_name, true) THEN 'مخفي'
      ELSE COALESCE(NULLIF(BTRIM(p.display_name), ''), 'مخفي') END,
    sp.age,
    COALESCE(NULLIF(BTRIM(sp.profession_fields ->> 'work_capabilities'), ''),
      NULLIF(BTRIM(r.profession_name), ''), 'غير محدد'),
    COALESCE(NULLIF(BTRIM(sp.profession), ''), 'غير محددة'),
    r.city,
    COALESCE(NULLIF(BTRIM(sp.profession_fields ->> 'education'), ''),
      NULLIF(BTRIM(sp.profession_fields ->> 'qualification'), ''),
      NULLIF(BTRIM(sp.profession_fields ->> 'education_required'), ''),
      'غير محدد'),
    COALESCE(NULLIF(BTRIM(sp.profession_fields ->> 'experience_summary'), ''),
      NULLIF(BTRIM(sp.profession_fields ->> 'experience'), ''), 'غير محددة'),
    COALESCE(sp.experience_years, r.experience_years),
    COALESCE(NULLIF(BTRIM(sp.previous_work), ''), 'غير محدد'),
    r.status,
    r.published_at,
    (COALESCE(r.is_promoted, false) AND r.promoted_until > now())
  FROM public.job_seeker_requests AS r
  LEFT JOIN public.job_seeker_profiles AS sp ON sp.user_id = r.user_id
  LEFT JOIN public.profiles AS p ON p.id = r.user_id
  LEFT JOIN public.account_preferences AS ap ON ap.user_id = r.user_id
  WHERE r.status = 'published'
    AND COALESCE(ap.privacy_settings ->> 'hide_profile_from_directory', 'false') <> 'true'
  ORDER BY
    (COALESCE(r.is_promoted, false) AND r.promoted_until > now()) DESC,
    r.published_at DESC NULLS LAST, r.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION private.get_public_seeker_requests() FROM PUBLIC, anon, authenticated;
REVOKE USAGE ON SCHEMA private FROM anon, authenticated;

CREATE FUNCTION public.get_public_seeker_requests()
RETURNS TABLE (
  id uuid, display_name text, age smallint, work_capabilities text,
  profession text, city text, education text, experience_summary text,
  experience_years numeric, previous_work text, status text,
  published_at timestamptz, is_promoted boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT * FROM private.get_public_seeker_requests();
$function$;

REVOKE ALL ON FUNCTION public.get_public_seeker_requests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_seeker_requests() TO anon, authenticated;

-- Return published requests belonging only to the authenticated owner.
CREATE OR REPLACE FUNCTION public.get_my_published_seeker_requests()
RETURNS TABLE (
  id uuid, profession_name text, city text, status text,
  published_at timestamptz, is_promoted boolean,
  promoted_at timestamptz, promoted_until timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT r.id, r.profession_name, r.city, r.status, r.published_at,
    (COALESCE(r.is_promoted, false) AND r.promoted_until > now()),
    r.promoted_at, r.promoted_until
  FROM public.job_seeker_requests AS r
  WHERE r.user_id = auth.uid() AND r.status = 'published'
  ORDER BY r.published_at DESC NULLS LAST, r.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.get_my_published_seeker_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_published_seeker_requests() TO authenticated;

COMMIT;
