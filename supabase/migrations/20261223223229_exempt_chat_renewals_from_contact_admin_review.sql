-- Chat renewals are a different payment workflow: they retain the original
-- conversation and do not require a new contact-request administrative decision.
UPDATE public.contact_unlocks
SET admin_review_status='not_required',admin_reviewed_at=NULL,admin_reviewed_by=NULL,admin_review_note=NULL
WHERE renewal_for_conversation_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.protect_contact_unlock_admin_review_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path='public','pg_temp'
AS $fn$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.admin_review_status := CASE
      WHEN NEW.renewal_for_conversation_id IS NOT NULL THEN 'not_required'
      ELSE 'pending'
    END;
    NEW.admin_reviewed_at := NULL;
    NEW.admin_reviewed_by := NULL;
    NEW.admin_review_note := NULL;
    RETURN NEW;
  END IF;

  IF NOT public.is_admin() THEN
    NEW.admin_review_status := OLD.admin_review_status;
    NEW.admin_reviewed_at := OLD.admin_reviewed_at;
    NEW.admin_reviewed_by := OLD.admin_reviewed_by;
    NEW.admin_review_note := OLD.admin_review_note;
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS protect_contact_unlock_admin_review_fields_before_write ON public.contact_unlocks;
CREATE TRIGGER protect_contact_unlock_admin_review_fields_before_write
BEFORE INSERT OR UPDATE ON public.contact_unlocks
FOR EACH ROW EXECUTE FUNCTION public.protect_contact_unlock_admin_review_fields();

CREATE OR REPLACE FUNCTION public.maybe_open_paid_contact_unlock(p_unlock_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public','pg_temp'
AS $fn$
DECLARE v_unlock public.contact_unlocks%rowtype;v_conversation_id uuid;
BEGIN
 SELECT * INTO v_unlock FROM public.contact_unlocks WHERE id=p_unlock_id FOR UPDATE;
 IF NOT FOUND OR v_unlock.contact_mode IS DISTINCT FROM 'paid'
  OR v_unlock.renewal_for_conversation_id IS NOT NULL
  OR v_unlock.status IS DISTINCT FROM 'locked'
  OR v_unlock.admin_review_status IS DISTINCT FROM 'approved'
  OR v_unlock.requester_paid IS DISTINCT FROM true OR v_unlock.target_paid IS DISTINCT FROM true
  OR v_unlock.requester_approved IS DISTINCT FROM true OR v_unlock.target_approved IS DISTINCT FROM true THEN
  RETURN false;
 END IF;
 INSERT INTO public.conversations(contact_unlock_id,word_limit,is_open)
 VALUES(v_unlock.id,1000,true)
 ON CONFLICT(contact_unlock_id) DO UPDATE SET is_open=true
 RETURNING id INTO v_conversation_id;
 INSERT INTO public.conversation_members(conversation_id,user_id)
 VALUES(v_conversation_id,v_unlock.requester_id),(v_conversation_id,v_unlock.target_user_id)
 ON CONFLICT(conversation_id,user_id) DO NOTHING;
 UPDATE public.contact_unlocks SET status='available',updated_at=now()
 WHERE id=v_unlock.id AND status='locked';
 RETURN true;
END;$fn$;
REVOKE ALL ON FUNCTION public.maybe_open_paid_contact_unlock(uuid) FROM PUBLIC,anon,authenticated;

DO $migration$
DECLARE v_name text;v_sig regprocedure;v_def text;v_old text;v_new text;
BEGIN
 FOREACH v_name IN ARRAY ARRAY['finalize_esaalat_payment','finalize_manual_wallet_payment'] LOOP
  v_sig:=to_regprocedure(format('public.%I(uuid,text,text,timestamptz)',v_name));
  IF v_sig IS NULL THEN RAISE EXCEPTION 'Payment finalizer % not found',v_name; END IF;
  SELECT pg_get_functiondef(v_sig) INTO v_def;

  v_old:='AND v_unlock.requester_approved AND v_unlock.target_approved AND v_unlock.admin_review_status = ''approved''';
  v_new:='AND v_unlock.requester_approved AND v_unlock.target_approved AND (v_unlock.admin_review_status = ''approved'' OR v_unlock.renewal_for_conversation_id IS NOT NULL)';
  IF position(v_old IN v_def)=0 THEN RAISE EXCEPTION 'Contact approval condition not found in %',v_name; END IF;
  v_def:=replace(v_def,v_old,v_new);

  v_old:='CASE WHEN v_unlock.admin_review_status = ''rejected'' THEN';
  v_new:='CASE WHEN v_unlock.renewal_for_conversation_id IS NOT NULL THEN ''تم تأكيد رسوم تجديد المحادثة وعاد رصيدها إلى 1000 كلمة.'' WHEN v_unlock.admin_review_status = ''rejected'' THEN';
  IF position(v_old IN v_def)=0 THEN RAISE EXCEPTION 'Contact payment notification branch not found in %',v_name; END IF;
  v_def:=replace(v_def,v_old,v_new);
  EXECUTE v_def;
 END LOOP;
END;
$migration$;
