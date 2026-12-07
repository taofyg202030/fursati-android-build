-- Seven-day paid job promotion window. Additive; existing jobs and payment records are preserved.
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS promoted_until timestamptz;

UPDATE public.jobs
SET promoted_until = promoted_at + interval '7 days'
WHERE is_promoted = true AND promoted_at IS NOT NULL AND promoted_until IS NULL;

CREATE OR REPLACE FUNCTION public.set_job_promotion_expiry()
RETURNS trigger LANGUAGE plpgsql SET search_path = public
AS $function$
BEGIN
  IF NEW.is_promoted IS TRUE
     AND (TG_OP = 'INSERT' OR OLD.is_promoted IS DISTINCT FROM NEW.is_promoted
          OR OLD.promoted_at IS DISTINCT FROM NEW.promoted_at) THEN
    NEW.promoted_at := COALESCE(NEW.promoted_at, now());
    NEW.promoted_until := NEW.promoted_at + interval '7 days';
  ELSIF NEW.is_promoted IS NOT TRUE THEN
    NEW.promoted_until := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS set_job_promotion_expiry_before_write ON public.jobs;
CREATE TRIGGER set_job_promotion_expiry_before_write
BEFORE INSERT OR UPDATE ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.set_job_promotion_expiry();

CREATE OR REPLACE FUNCTION public.protect_job_promotion_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
BEGIN
  IF (NEW.is_promoted IS DISTINCT FROM OLD.is_promoted
      OR NEW.promoted_at IS DISTINCT FROM OLD.promoted_at
      OR NEW.promoted_until IS DISTINCT FROM OLD.promoted_until)
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Job promotion can only be activated by verified payment finalization';
  END IF;
  RETURN NEW;
END;
$function$;

DO $block$
DECLARE v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.validate_payment_transaction()'::regprocedure) INTO v_definition;
  IF position('OR v_job.is_promoted THEN' in v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not safely patch job promotion validator';
  END IF;
  v_definition := replace(v_definition, 'OR v_job.is_promoted THEN',
    'OR (v_job.is_promoted AND v_job.promoted_until > now()) THEN');
  EXECUTE v_definition;
END;
$block$;

CREATE OR REPLACE VIEW public.public_job_listings WITH (security_barrier = true) AS
SELECT j.id, j.employer_id, j.title, j.description, j.city, j.district,
  j.employment_type, j.work_shift, j.salary_min, j.salary_max, j.requirements, j.published_at,
  COALESCE(NULLIF(ep.organization_name, ''), 'جهة عمل موثقة') AS organization_name,
  j.category_id, c.name_ar AS category_name, parent.name_ar AS category_group,
  j.profession_fields, c.profession_fields AS profession_field_definitions,
  (j.is_promoted AND j.promoted_until > now()) AS is_promoted,
  j.promoted_at, j.promoted_until
FROM public.jobs j
LEFT JOIN public.employer_profiles ep ON ep.user_id = j.employer_id
LEFT JOIN public.job_categories c ON c.id = j.category_id
LEFT JOIN public.job_categories parent ON parent.id = c.parent_id
WHERE j.status = 'published' AND ep.verification_status = 'verified';

GRANT SELECT ON public.public_job_listings TO anon, authenticated;

DO $block$
DECLARE v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.finalize_esaalat_payment(uuid,text,text,timestamp with time zone)'::regprocedure) INTO v_definition;
  IF position('ظهرت الوظيفة في شريط الترويج أعلى التطبيق للجميع.' in v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not safely update promotion notification text';
  END IF;
  v_definition := replace(v_definition, 'ظهرت الوظيفة في شريط الترويج أعلى التطبيق للجميع.',
    'سيظهر إعلانك للمشتركين في شريط الترويج لمدة 7 أيام كاملة.');
  EXECUTE v_definition;
END;
$block$;
