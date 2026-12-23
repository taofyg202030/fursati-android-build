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
  IF position('OR v_job.is_promoted THEN' in v_definition) > 0 THEN
    v_definition := replace(v_definition, 'OR v_job.is_promoted THEN',
      'OR (v_job.is_promoted AND v_job.promoted_until > now()) THEN');
  ELSIF position('OR (v_job.is_promoted AND v_job.promoted_until > now()) THEN' in v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not safely patch job promotion validator';
  END IF;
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
  IF position('ظهرت الوظيفة في شريط الترويج أعلى التطبيق للجميع.' in v_definition) > 0 THEN
    v_definition := replace(v_definition, 'ظهرت الوظيفة في شريط الترويج أعلى التطبيق للجميع.',
      'سيظهر إعلانك للمشتركين في شريط الترويج لمدة 7 أيام كاملة.');
  ELSIF position('سيظهر إعلانك للمشتركين في شريط الترويج لمدة 7 أيام كاملة.' in v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not safely update promotion notification text';
  END IF;
  EXECUTE v_definition;
END;
$block$;


-- Let a verified employer request paid contact after accepting a job application.
CREATE OR REPLACE FUNCTION public.request_job_application_contact(p_application_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_job public.jobs%rowtype;
  v_app public.applications%rowtype;
  v_unlock_id uuid;
  v_org_name text;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_user_id AND p.role = 'employer')
     OR NOT EXISTS (SELECT 1 FROM public.employer_profiles ep WHERE ep.user_id = v_user_id AND ep.verification_status = 'verified') THEN
    RAISE EXCEPTION 'Only verified employers may request contact with applicants';
  END IF;
  SELECT * INTO v_app FROM public.applications WHERE id = p_application_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;
  SELECT * INTO v_job FROM public.jobs WHERE id = v_app.job_id AND employer_id = v_user_id AND status = 'published';
  IF NOT FOUND THEN RAISE EXCEPTION 'The published job does not belong to this employer'; END IF;
  IF v_app.status::text <> 'accepted' THEN RAISE EXCEPTION 'Accept the application before requesting contact'; END IF;
  IF v_app.applicant_id = v_user_id THEN RAISE EXCEPTION 'You cannot request contact with yourself'; END IF;
  IF EXISTS (SELECT 1 FROM public.account_preferences ap WHERE ap.user_id = v_app.applicant_id
    AND COALESCE(ap.privacy_settings ->> 'allow_contact_requests', 'true') = 'false') THEN
    RAISE EXCEPTION 'This applicant does not accept contact requests';
  END IF;
  SELECT id INTO v_unlock_id FROM public.contact_unlocks
  WHERE requester_id = v_user_id AND target_user_id = v_app.applicant_id
    AND related_job_id = v_job.id AND renewal_for_conversation_id IS NULL
  ORDER BY created_at DESC LIMIT 1;
  IF v_unlock_id IS NOT NULL THEN RETURN v_unlock_id; END IF;
  INSERT INTO public.contact_unlocks(requester_id,target_user_id,related_job_id,status)
  VALUES(v_user_id,v_app.applicant_id,v_job.id,'locked') RETURNING id INTO v_unlock_id;
  SELECT COALESCE(NULLIF(ep.organization_name,''),NULLIF(p.display_name,''),'جهة عمل') INTO v_org_name
  FROM public.profiles p LEFT JOIN public.employer_profiles ep ON ep.user_id=p.id WHERE p.id=v_user_id;
  INSERT INTO public.notifications(user_id,title,body,kind,related_id)
  VALUES(v_app.applicant_id,'طلب مقابلة من جهة عمل',
    format('ترغب %s في مقابلتك بخصوص وظيفة %s. راجع الطلب ووافق على التواصل. رسوم فتح المحادثة 200 ريال لكل طرف، أو 400 ريال إذا دفع أحد الطرفين عنكما. لن تُكشف بيانات الاتصال إلا بعد موافقة الطرفين واكتمال الدفع والسماح الصريح بمشاركة البيانات.',COALESCE(v_org_name,'جهة عمل'),v_job.title),
    'contact_request_received',v_unlock_id);
  RETURN v_unlock_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.request_job_application_contact(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.request_job_application_contact(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_incoming_contact_requests()
RETURNS TABLE(id uuid,requester_id uuid,organization_name text,profession_name text,requester_paid boolean,target_paid boolean,requester_approved boolean,target_approved boolean,status text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $function$
 SELECT cu.id,cu.requester_id,
  COALESCE(NULLIF(ep.organization_name,''),NULLIF(p.display_name,''),'جهة عمل'),
  COALESCE(r.profession_name,j.title,'مهنة غير محددة'),
  cu.requester_paid,cu.target_paid,cu.requester_approved,cu.target_approved,cu.status,cu.created_at
 FROM public.contact_unlocks cu JOIN public.profiles p ON p.id=cu.requester_id
 LEFT JOIN public.employer_profiles ep ON ep.user_id=cu.requester_id
 LEFT JOIN public.job_seeker_requests r ON r.id=cu.related_seeker_request_id
 LEFT JOIN public.jobs j ON j.id=cu.related_job_id
 WHERE cu.target_user_id=auth.uid()
  AND (cu.related_seeker_request_id IS NOT NULL OR cu.related_job_id IS NOT NULL)
  AND cu.renewal_for_conversation_id IS NULL AND cu.status='locked'
 ORDER BY cu.created_at DESC;
$function$;


-- Allow either side of an accepted application to initiate a paid interview request.
CREATE OR REPLACE FUNCTION public.request_job_application_contact(p_application_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
DECLARE
  v_user_id uuid := auth.uid(); v_job public.jobs%rowtype; v_app public.applications%rowtype;
  v_requester uuid; v_target uuid; v_org_name text; v_unlock_id uuid; v_requester_is_employer boolean;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO v_app FROM public.applications WHERE id=p_application_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;
  SELECT * INTO v_job FROM public.jobs WHERE id=v_app.job_id AND status='published';
  IF NOT FOUND THEN RAISE EXCEPTION 'Published job not found'; END IF;
  IF v_app.status::text <> 'accepted' THEN RAISE EXCEPTION 'The application must be accepted before requesting contact'; END IF;
  IF v_user_id=v_job.employer_id THEN
    IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=v_user_id AND p.role='employer')
      OR NOT EXISTS(SELECT 1 FROM public.employer_profiles ep WHERE ep.user_id=v_user_id AND ep.verification_status='verified') THEN
      RAISE EXCEPTION 'Only verified employers may request contact with applicants'; END IF;
    v_requester:=v_user_id; v_target:=v_app.applicant_id; v_requester_is_employer:=true;
  ELSIF v_user_id=v_app.applicant_id THEN
    IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=v_user_id AND p.role='job_seeker') THEN RAISE EXCEPTION 'Only the applicant may request contact with the employer'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.employer_profiles ep WHERE ep.user_id=v_job.employer_id AND ep.verification_status='verified') THEN RAISE EXCEPTION 'The employer is not verified'; END IF;
    v_requester:=v_user_id; v_target:=v_job.employer_id; v_requester_is_employer:=false;
  ELSE RAISE EXCEPTION 'Only the employer or the accepted applicant may request contact'; END IF;
  IF EXISTS(SELECT 1 FROM public.account_preferences ap WHERE ap.user_id=v_target AND COALESCE(ap.privacy_settings ->> 'allow_contact_requests','true')='false') THEN
    RAISE EXCEPTION 'This user does not accept contact requests'; END IF;
  SELECT id INTO v_unlock_id FROM public.contact_unlocks WHERE requester_id=v_requester AND target_user_id=v_target
    AND related_job_id=v_job.id AND renewal_for_conversation_id IS NULL ORDER BY created_at DESC LIMIT 1;
  IF v_unlock_id IS NOT NULL THEN RETURN v_unlock_id; END IF;
  INSERT INTO public.contact_unlocks(requester_id,target_user_id,related_job_id,status) VALUES(v_requester,v_target,v_job.id,'locked') RETURNING id INTO v_unlock_id;
  SELECT COALESCE(NULLIF(ep.organization_name,''),NULLIF(p.display_name,''),'جهة عمل') INTO v_org_name
  FROM public.profiles p LEFT JOIN public.employer_profiles ep ON ep.user_id=p.id WHERE p.id=v_job.employer_id;
  INSERT INTO public.notifications(user_id,title,body,kind,related_id) VALUES(v_target,'طلب مقابلة بخصوص وظيفة',
    CASE WHEN v_requester_is_employer THEN format('ترغب %s في مقابلتك بخصوص وظيفة %s. راجع الطلب ووافق على التواصل. رسوم فتح المحادثة 200 ريال لكل طرف، أو 400 ريال إذا دفع أحد الطرفين عنكما. لن تُكشف بيانات الاتصال إلا بعد موافقة الطرفين واكتمال الدفع والسماح الصريح بمشاركة البيانات.',v_org_name,v_job.title)
    ELSE format('يرغب أحد المتقدمين المقبولين في التواصل بخصوص وظيفة %s. راجع الطلب ووافق على التواصل. رسوم فتح المحادثة 200 ريال لكل طرف، أو 400 ريال إذا دفع أحد الطرفين عنكما.',v_job.title) END,
    'contact_request_received',v_unlock_id);
  RETURN v_unlock_id;
END;
$function$;


-- Permit a new paid promotion after the previous seven-day window has expired.
DO $block$
DECLARE
  v_definition text;
  v_old text := 'AND is_promoted = false;';
  v_new text := 'AND (is_promoted = false OR promoted_until <= p_verified_at);';
BEGIN
  SELECT pg_get_functiondef('public.finalize_esaalat_payment(uuid,text,text,timestamp with time zone)'::regprocedure)
  INTO v_definition;
  IF position(v_old in v_definition) > 0 THEN
    v_definition := replace(v_definition, v_old, v_new);
  ELSIF position(v_new in v_definition) = 0 THEN
    RAISE EXCEPTION 'Could not safely patch job promotion finalizer';
  END IF;
  EXECUTE v_definition;
END;
$block$;
