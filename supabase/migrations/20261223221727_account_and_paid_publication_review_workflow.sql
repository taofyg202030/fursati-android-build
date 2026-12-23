-- Account verification and paid-publication review workflow.
-- Applied to the production Supabase project as migration
-- 20261223221727_account_and_paid_publication_review_workflow.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS verification_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_reviewed_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS verification_note text;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_verification_status_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_verification_status_check
  CHECK (verification_status IN ('pending','verified','rejected'));
-- Preserve existing accounts; new accounts use the pending default.
UPDATE public.profiles SET verification_status='verified' WHERE verification_status='pending';

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS publication_review_status text NOT NULL DEFAULT 'not_requested',
  ADD COLUMN IF NOT EXISTS publication_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS publication_reviewed_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS publication_review_note text;
ALTER TABLE public.job_seeker_requests
  ADD COLUMN IF NOT EXISTS publication_review_status text NOT NULL DEFAULT 'not_requested',
  ADD COLUMN IF NOT EXISTS publication_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS publication_reviewed_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS publication_review_note text;
ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_publication_review_status_check;
ALTER TABLE public.jobs ADD CONSTRAINT jobs_publication_review_status_check
  CHECK (publication_review_status IN ('not_requested','pending','approved','rejected'));
ALTER TABLE public.job_seeker_requests DROP CONSTRAINT IF EXISTS job_seeker_requests_publication_review_status_check;
ALTER TABLE public.job_seeker_requests ADD CONSTRAINT job_seeker_requests_publication_review_status_check
  CHECK (publication_review_status IN ('not_requested','pending','approved','rejected'));

CREATE INDEX IF NOT EXISTS idx_profiles_pending_verification
  ON public.profiles(created_at DESC) WHERE role='job_seeker' AND verification_status='pending';
CREATE INDEX IF NOT EXISTS idx_jobs_pending_publication_review
  ON public.jobs(created_at DESC) WHERE publication_review_status='pending';
CREATE INDEX IF NOT EXISTS idx_seeker_requests_pending_publication_review
  ON public.job_seeker_requests(created_at DESC) WHERE publication_review_status='pending';

CREATE OR REPLACE FUNCTION public.admin_list_pending_job_seeker_profiles()
RETURNS TABLE(user_id uuid,display_name text,phone_number text,email text,city text,created_at timestamptz,
 profession text,age smallint,experience_years numeric,previous_work text,bio text,skills text[],work_shift text[],employment_type text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 RETURN QUERY SELECT p.id,p.display_name,p.phone_number,p.email,p.city,p.created_at,
 sp.profession,sp.age,sp.experience_years,sp.previous_work,sp.bio,sp.skills,sp.work_shift,sp.employment_type
 FROM public.profiles p LEFT JOIN public.job_seeker_profiles sp ON sp.user_id=p.id
 WHERE p.role='job_seeker' AND p.verification_status='pending' ORDER BY p.created_at ASC LIMIT 500;
END;$fn$;
REVOKE ALL ON FUNCTION public.admin_list_pending_job_seeker_profiles() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_pending_job_seeker_profiles() TO authenticated;

CREATE OR REPLACE FUNCTION public.review_job_seeker_profile(p_user_id uuid,p_decision text,p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF p_decision NOT IN ('verified','rejected') THEN RAISE EXCEPTION 'Invalid review decision'; END IF;
 IF p_decision='rejected' AND length(trim(coalesce(p_note,'')))<3 THEN RAISE EXCEPTION 'Add a clear review note when rejecting'; END IF;
 UPDATE public.profiles SET verification_status=p_decision,verification_reviewed_at=now(),
 verification_reviewed_by=auth.uid(),verification_note=nullif(trim(p_note),''),updated_at=now()
 WHERE id=p_user_id AND role='job_seeker' AND verification_status='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'No pending job seeker account found'; END IF;
 INSERT INTO public.notifications(user_id,title,body,kind,related_id)
 VALUES(p_user_id,CASE WHEN p_decision='verified' THEN 'تم توثيق حسابك' ELSE 'مراجعة بيانات الحساب' END,
 CASE WHEN p_decision='verified' THEN 'تمت مراجعة بيانات ملفك الشخصي واعتماد توثيق حسابك.'
 ELSE 'لم يتم اعتماد توثيق الحساب بعد. ملاحظة الإدارة: '||coalesce(nullif(trim(p_note),''),'يرجى مراجعة بيانات الملف والتواصل مع الدعم.') END,
 'job_seeker_verification_result',p_user_id);
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
 VALUES(auth.uid(),'job_seeker_verification_'||p_decision,'profile',p_user_id::text,jsonb_build_object('note',p_note));
END;$fn$;
REVOKE ALL ON FUNCTION public.review_job_seeker_profile(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.review_job_seeker_profile(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_paid_publication_reviews()
RETURNS TABLE(item_type text,item_id uuid,user_id uuid,title text,description text,city text,created_at timestamptz,
 payment_verified_at timestamptz,account_verified boolean,organization_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 RETURN QUERY
 SELECT 'job'::text,j.id,j.employer_id,j.title,j.description,j.city,j.created_at,pt.verified_at,
 (ep.verification_status='verified'),ep.organization_name
 FROM public.jobs j
 JOIN LATERAL (SELECT p.verified_at FROM public.payment_transactions p WHERE p.job_id=j.id AND p.payer_id=j.employer_id
 AND p.purpose='job_publish' AND p.status='verified' ORDER BY p.verified_at DESC NULLS LAST LIMIT 1) pt ON true
 LEFT JOIN public.employer_profiles ep ON ep.user_id=j.employer_id
 WHERE j.status='draft' AND j.publication_review_status='pending'
 UNION ALL
 SELECT 'seeker_request'::text,r.id,r.user_id,r.profession_name,coalesce(r.bio,''),r.city,r.created_at,pt.verified_at,
 (p.verification_status='verified'),NULL::text
 FROM public.job_seeker_requests r JOIN public.profiles p ON p.id=r.user_id
 JOIN LATERAL (SELECT x.verified_at FROM public.payment_transactions x WHERE x.seeker_request_id=r.id AND x.payer_id=r.user_id
 AND x.purpose='seeker_request_publish' AND x.status='verified' ORDER BY x.verified_at DESC NULLS LAST LIMIT 1) pt ON true
 WHERE r.status='draft' AND r.publication_review_status='pending'
 ORDER BY 7 ASC LIMIT 500;
END;$fn$;
REVOKE ALL ON FUNCTION public.admin_list_paid_publication_reviews() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_paid_publication_reviews() TO authenticated;

CREATE OR REPLACE FUNCTION public.review_paid_publication(p_item_type text,p_item_id uuid,p_decision text,p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
DECLARE v_user_id uuid;v_title text;v_payment_verified boolean:=false;v_account_verified boolean:=false;
BEGIN
 IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Invalid publication decision'; END IF;
 IF p_decision='rejected' AND length(trim(coalesce(p_note,'')))<3 THEN RAISE EXCEPTION 'Add a clear reason when rejecting publication'; END IF;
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

DO $migration$
DECLARE v_name text;v_sig regprocedure;v_def text;v_start integer;v_end integer;v_next integer;
 v_job text := $branch$
  IF v_payment.purpose = 'job_publish' THEN
   UPDATE public.jobs SET publication_review_status='pending',publication_reviewed_at=NULL,
   publication_reviewed_by=NULL,publication_review_note=NULL,updated_at=p_verified_at
   WHERE id=v_payment.job_id AND employer_id=v_payment.payer_id AND status='draft';
   IF NOT FOUND THEN RAISE EXCEPTION 'The paid job draft could not be queued for publication review; payment finalization rolled back'; END IF;
   INSERT INTO public.notifications(user_id,title,body,kind,related_id)
   VALUES(v_payment.payer_id,'تم تأكيد رسوم نشر الوظيفة','تم تأكيد رسوم النشر بنجاح. إعلانك الآن بانتظار مراجعة الإدارة والموافقة على نشره.','job_publication_pending_review',v_payment.job_id);
$branch$;
 v_seeker text := $branch$
  ELSIF v_payment.purpose = 'seeker_request_publish' THEN
   UPDATE public.job_seeker_requests SET publication_review_status='pending',publication_reviewed_at=NULL,
   publication_reviewed_by=NULL,publication_review_note=NULL,updated_at=p_verified_at
   WHERE id=v_payment.seeker_request_id AND user_id=v_payment.payer_id AND status='draft';
   IF NOT FOUND THEN RAISE EXCEPTION 'The paid seeker request could not be queued for publication review; payment finalization rolled back'; END IF;
   INSERT INTO public.notifications(user_id,title,body,kind,related_id)
   VALUES(v_payment.payer_id,'تم تأكيد رسوم نشر طلب العمل','تم تأكيد رسوم النشر بنجاح. طلبك الآن بانتظار مراجعة الإدارة والموافقة على نشره.','seeker_publication_pending_review',v_payment.seeker_request_id);
$branch$;
BEGIN
 FOREACH v_name IN ARRAY ARRAY['finalize_esaalat_payment','finalize_manual_wallet_payment'] LOOP
  v_sig:=to_regprocedure(format('public.%I(uuid,text,text,timestamptz)',v_name));
  IF v_sig IS NULL THEN RAISE EXCEPTION 'Missing payment finalizer %',v_name; END IF;
  SELECT pg_get_functiondef(v_sig) INTO v_def;
  v_start:=strpos(v_def,'IF v_payment.purpose = ''job_publish'' THEN');
  v_end:=strpos(v_def,'ELSIF v_payment.purpose = ''job_promote'' THEN');
  IF v_start=0 OR v_end=0 OR v_end<=v_start THEN RAISE EXCEPTION 'Cannot locate job publish branch in %',v_name; END IF;
  v_def:=substr(v_def,1,v_start-1)||v_job||substr(v_def,v_end);
  v_start:=strpos(v_def,'ELSIF v_payment.purpose = ''seeker_request_publish'' THEN');
  v_next:=strpos(v_def,'ELSIF v_payment.purpose=''seeker_request_promote'' THEN');
  IF v_next=0 THEN v_next:=strpos(v_def,'ELSIF v_payment.purpose = ''employer_search'' THEN'); END IF;
  IF v_start=0 OR v_next=0 OR v_next<=v_start THEN RAISE EXCEPTION 'Cannot locate seeker publish branch in %',v_name; END IF;
  v_def:=substr(v_def,1,v_start-1)||v_seeker||substr(v_def,v_next);
  IF position('publication_review_status=''pending''' IN v_def)=0 THEN RAISE EXCEPTION 'Finalizer verification failed for %',v_name; END IF;
  EXECUTE v_def;
 END LOOP;
END;$migration$;
