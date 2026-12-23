-- Prevent users from changing account verification and publication review state.
CREATE OR REPLACE FUNCTION public.protect_profile_verification_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
BEGIN
 IF NOT public.is_admin() THEN
  NEW.verification_status:=OLD.verification_status;
  NEW.verification_reviewed_at:=OLD.verification_reviewed_at;
  NEW.verification_reviewed_by:=OLD.verification_reviewed_by;
  NEW.verification_note:=OLD.verification_note;
 END IF;
 RETURN NEW;
END;$fn$;
DROP TRIGGER IF EXISTS protect_profile_verification_fields_before_update ON public.profiles;
CREATE TRIGGER protect_profile_verification_fields_before_update BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_profile_verification_fields();

CREATE OR REPLACE FUNCTION public.protect_job_publication_review_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
BEGIN
 IF NOT public.is_admin() AND current_setting('app.publication_review_workflow',true) IS DISTINCT FROM 'on' THEN
  NEW.publication_review_status:=OLD.publication_review_status;
  NEW.publication_reviewed_at:=OLD.publication_reviewed_at;
  NEW.publication_reviewed_by:=OLD.publication_reviewed_by;
  NEW.publication_review_note:=OLD.publication_review_note;
  IF OLD.status IS DISTINCT FROM 'published' AND NEW.status='published' THEN
   NEW.status:=OLD.status;NEW.published_at:=OLD.published_at;
  END IF;
 END IF;
 RETURN NEW;
END;$fn$;
DROP TRIGGER IF EXISTS protect_job_publication_review_fields_before_update ON public.jobs;
CREATE TRIGGER protect_job_publication_review_fields_before_update BEFORE UPDATE ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.protect_job_publication_review_fields();

CREATE OR REPLACE FUNCTION public.protect_seeker_publication_review_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
BEGIN
 IF NOT public.is_admin() AND current_setting('app.publication_review_workflow',true) IS DISTINCT FROM 'on' THEN
  NEW.publication_review_status:=OLD.publication_review_status;
  NEW.publication_reviewed_at:=OLD.publication_reviewed_at;
  NEW.publication_reviewed_by:=OLD.publication_reviewed_by;
  NEW.publication_review_note:=OLD.publication_review_note;
  IF OLD.status IS DISTINCT FROM 'published' AND NEW.status='published' THEN
   NEW.status:=OLD.status;NEW.published_at:=OLD.published_at;
  END IF;
 END IF;
 RETURN NEW;
END;$fn$;
DROP TRIGGER IF EXISTS protect_seeker_publication_review_fields_before_update ON public.job_seeker_requests;
CREATE TRIGGER protect_seeker_publication_review_fields_before_update BEFORE UPDATE ON public.job_seeker_requests
FOR EACH ROW EXECUTE FUNCTION public.protect_seeker_publication_review_fields();

DO $migration$
DECLARE v_name text;v_sig regprocedure;v_def text;v_marker text;
BEGIN
 FOREACH v_name IN ARRAY ARRAY['finalize_esaalat_payment','finalize_manual_wallet_payment'] LOOP
  v_sig:=to_regprocedure(format('public.%I(uuid,text,text,timestamptz)',v_name));
  IF v_sig IS NULL THEN RAISE EXCEPTION 'Missing payment finalizer %',v_name; END IF;
  SELECT pg_get_functiondef(v_sig) INTO v_def;
  v_marker:='IF v_payment.purpose = ''job_publish'' THEN';
  IF position(v_marker IN v_def)=0 THEN RAISE EXCEPTION 'Job publication branch missing in %',v_name; END IF;
  v_def:=replace(v_def,v_marker,v_marker||E'\n    PERFORM set_config(''app.publication_review_workflow'', ''on'', true);');
  EXECUTE v_def;
 END LOOP;
END;$migration$;

-- Recreate with an explicit trusted-workflow flag for protected table triggers.
CREATE OR REPLACE FUNCTION public.review_paid_publication(p_item_type text,p_item_id uuid,p_decision text,p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
DECLARE v_user_id uuid;v_title text;v_payment_verified boolean:=false;v_account_verified boolean:=false;
BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Invalid publication decision'; END IF;
 IF p_decision='rejected' AND length(trim(coalesce(p_note,'')))<3 THEN RAISE EXCEPTION 'Add a clear reason when rejecting publication'; END IF;
 PERFORM set_config('app.publication_review_workflow','on',true);
 IF p_item_type='job' THEN
  SELECT j.employer_id,j.title,(ep.verification_status='verified') INTO v_user_id,v_title,v_account_verified
  FROM public.jobs j LEFT JOIN public.employer_profiles ep ON ep.user_id=j.employer_id
  WHERE j.id=p_item_id AND j.status='draft' AND j.publication_review_status='pending' FOR UPDATE OF j;
  IF NOT FOUND THEN RAISE EXCEPTION 'No pending paid job publication found'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.payment_transactions WHERE job_id=p_item_id AND payer_id=v_user_id AND purpose='job_publish' AND status='verified') INTO v_payment_verified;
  IF NOT v_payment_verified THEN RAISE EXCEPTION 'Verified publication payment is required'; END IF;
  IF p_decision='approved' AND NOT coalesce(v_account_verified,false) THEN RAISE EXCEPTION 'Employer verification is required before publishing a job'; END IF;
  UPDATE public.jobs SET status=CASE WHEN p_decision='approved' THEN 'published'::public.job_status ELSE status END,
   published_at=CASE WHEN p_decision='approved' THEN now() ELSE published_at END,publication_review_status=p_decision,
   publication_reviewed_at=now(),publication_reviewed_by=auth.uid(),publication_review_note=nullif(trim(p_note),''),updated_at=now()
  WHERE id=p_item_id;
 ELSIF p_item_type='seeker_request' THEN
  SELECT r.user_id,r.profession_name,(p.verification_status='verified') INTO v_user_id,v_title,v_account_verified
  FROM public.job_seeker_requests r JOIN public.profiles p ON p.id=r.user_id
  WHERE r.id=p_item_id AND r.status='draft' AND r.publication_review_status='pending' FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'No pending paid seeker publication found'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.payment_transactions WHERE seeker_request_id=p_item_id AND payer_id=v_user_id AND purpose='seeker_request_publish' AND status='verified') INTO v_payment_verified;
  IF NOT v_payment_verified THEN RAISE EXCEPTION 'Verified publication payment is required'; END IF;
  IF p_decision='approved' AND NOT coalesce(v_account_verified,false) THEN RAISE EXCEPTION 'Job seeker account verification is required before publishing a request'; END IF;
  UPDATE public.job_seeker_requests SET status=CASE WHEN p_decision='approved' THEN 'published' ELSE status END,
   published_at=CASE WHEN p_decision='approved' THEN now() ELSE published_at END,publication_review_status=p_decision,
   publication_reviewed_at=now(),publication_reviewed_by=auth.uid(),publication_review_note=nullif(trim(p_note),''),updated_at=now()
  WHERE id=p_item_id;
 ELSE RAISE EXCEPTION 'Unsupported publication item type'; END IF;
 INSERT INTO public.notifications(user_id,title,body,kind,related_id)
 VALUES(v_user_id,CASE WHEN p_decision='approved' THEN 'تمت الموافقة على النشر' ELSE 'لم تتم الموافقة على النشر' END,
  CASE WHEN p_decision='approved' THEN 'راجعت الإدارة طلبك وتمت الموافقة على نشره وأصبح متاحاً في المنصة.'
  ELSE 'راجعت الإدارة طلب النشر ولم تتم الموافقة عليه حالياً. السبب: '||coalesce(nullif(trim(p_note),''),'يرجى التواصل مع الدعم.') END,
  CASE WHEN p_decision='approved' THEN 'publication_approved' ELSE 'publication_rejected' END,p_item_id);
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
 VALUES(auth.uid(),'publication_'||p_decision,p_item_type,p_item_id::text,jsonb_build_object('note',p_note,'title',v_title,'payment_verified',v_payment_verified));
END;$fn$;
REVOKE ALL ON FUNCTION public.review_paid_publication(text,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_paid_publication(text,uuid,text,text) TO authenticated;
