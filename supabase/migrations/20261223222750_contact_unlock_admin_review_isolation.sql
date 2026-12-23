-- Isolated administrative review for every paid contact unlock.
-- A conversation opens only for its own unlock when both shares are paid,
-- both participants approve, and an administrator approves that exact request.

ALTER TABLE public.contact_unlocks
  ADD COLUMN IF NOT EXISTS admin_review_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS admin_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS admin_review_note text;

ALTER TABLE public.contact_unlocks
  DROP CONSTRAINT IF EXISTS contact_unlocks_admin_review_status_check;
ALTER TABLE public.contact_unlocks
  ADD CONSTRAINT contact_unlocks_admin_review_status_check
  CHECK (admin_review_status IN ('pending','approved','rejected','not_required'));

-- Preserve existing open/available conversations; only new and still-locked requests need review.
UPDATE public.contact_unlocks cu
SET admin_review_status = CASE
  WHEN cu.status = 'available' OR EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.contact_unlock_id = cu.id AND c.is_open = true
  ) THEN 'approved'
  WHEN cu.status = 'revoked' THEN 'not_required'
  ELSE 'pending'
END;

CREATE INDEX IF NOT EXISTS idx_contact_unlocks_admin_review_queue
  ON public.contact_unlocks (admin_review_status, created_at, id)
  WHERE admin_review_status = 'pending';

CREATE OR REPLACE FUNCTION public.maybe_open_paid_contact_unlock(p_unlock_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path='public','pg_temp'
AS $fn$
DECLARE
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
BEGIN
  SELECT * INTO v_unlock
  FROM public.contact_unlocks
  WHERE id = p_unlock_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_unlock.contact_mode IS DISTINCT FROM 'paid'
     OR v_unlock.status IS DISTINCT FROM 'locked'
     OR v_unlock.admin_review_status IS DISTINCT FROM 'approved'
     OR v_unlock.requester_paid IS DISTINCT FROM true
     OR v_unlock.target_paid IS DISTINCT FROM true
     OR v_unlock.requester_approved IS DISTINCT FROM true
     OR v_unlock.target_approved IS DISTINCT FROM true THEN
    RETURN false;
  END IF;

  INSERT INTO public.conversations(contact_unlock_id, word_limit, is_open)
  VALUES (v_unlock.id, 1000, true)
  ON CONFLICT (contact_unlock_id)
  DO UPDATE SET is_open = true
  RETURNING id INTO v_conversation_id;

  INSERT INTO public.conversation_members(conversation_id, user_id)
  VALUES (v_conversation_id, v_unlock.requester_id),
         (v_conversation_id, v_unlock.target_user_id)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  UPDATE public.contact_unlocks
  SET status = 'available', updated_at = now()
  WHERE id = v_unlock.id AND status = 'locked';

  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.maybe_open_paid_contact_unlock(uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.admin_review_contact_unlock(
  p_unlock_id uuid,
  p_approve boolean,
  p_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path='public','pg_temp'
AS $fn$
DECLARE
  v_unlock public.contact_unlocks%rowtype;
  v_opened boolean := false;
  v_body text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE='42501';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'A review decision is required';
  END IF;
  IF NOT p_approve AND length(trim(coalesce(p_note,''))) < 3 THEN
    RAISE EXCEPTION 'Add a clear reason when rejecting this contact request';
  END IF;

  SELECT * INTO v_unlock
  FROM public.contact_unlocks
  WHERE id = p_unlock_id
  FOR UPDATE;

  IF NOT FOUND OR v_unlock.status <> 'locked'
     OR v_unlock.admin_review_status <> 'pending' THEN
    RAISE EXCEPTION 'This contact request is not awaiting administrative review';
  END IF;

  UPDATE public.contact_unlocks
  SET admin_review_status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      admin_reviewed_at = now(),
      admin_reviewed_by = auth.uid(),
      admin_review_note = CASE WHEN p_approve THEN NULL ELSE nullif(trim(p_note),'') END,
      updated_at = now()
  WHERE id = p_unlock_id;

  IF p_approve THEN
    v_opened := public.maybe_open_paid_contact_unlock(p_unlock_id);
    v_body := CASE WHEN v_opened
      THEN 'وافقت الإدارة على طلب التواصل، واكتملت شروط الدفع وموافقة الطرفين. أصبحت المحادثة متاحة.'
      ELSE 'وافقت الإدارة على طلب التواصل. ستُفتح المحادثة تلقائياً بعد اكتمال دفع الطرفين وموافقتهما.'
    END;
  ELSE
    v_body := 'رفضت الإدارة طلب التواصل؛ ستبقى المحادثة مغلقة. السبب: ' || trim(p_note);
  END IF;

  INSERT INTO public.notifications(user_id,title,body,kind,related_id)
  VALUES
    (v_unlock.requester_id,
     CASE WHEN p_approve THEN 'تمت الموافقة على طلب التواصل' ELSE 'تم رفض طلب التواصل' END,
     v_body,
     CASE WHEN p_approve THEN 'contact_request_admin_approved' ELSE 'contact_request_admin_rejected' END,
     p_unlock_id),
    (v_unlock.target_user_id,
     CASE WHEN p_approve THEN 'تمت الموافقة على طلب التواصل' ELSE 'تم رفض طلب التواصل' END,
     v_body,
     CASE WHEN p_approve THEN 'contact_request_admin_approved' ELSE 'contact_request_admin_rejected' END,
     p_unlock_id);

  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  VALUES(auth.uid(),
    CASE WHEN p_approve THEN 'contact_unlock_admin_approved' ELSE 'contact_unlock_admin_rejected' END,
    'contact_unlocks',p_unlock_id::text,
    jsonb_build_object('note',p_note,'requester_id',v_unlock.requester_id,
      'target_user_id',v_unlock.target_user_id,'conversation_opened',v_opened));

  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_review_contact_unlock(uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_contact_unlock(uuid,boolean,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_contact_unlock(p_unlock_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path='public','pg_temp'
AS $fn$
DECLARE
  v_user_id uuid := auth.uid();
  v_unlock public.contact_unlocks%rowtype;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_unlock
  FROM public.contact_unlocks
  WHERE id = p_unlock_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'Contact request not found'; END IF;
  IF v_user_id NOT IN (v_unlock.requester_id, v_unlock.target_user_id) THEN
    RAISE EXCEPTION 'Only participants may approve this request';
  END IF;
  IF v_unlock.status = 'revoked' OR v_unlock.admin_review_status = 'rejected' THEN
    RAISE EXCEPTION 'This contact request is closed';
  END IF;

  IF v_user_id = v_unlock.requester_id THEN
    UPDATE public.contact_unlocks
    SET requester_approved = true, updated_at = now()
    WHERE id = p_unlock_id;
  ELSE
    UPDATE public.contact_unlocks
    SET target_approved = true, updated_at = now()
    WHERE id = p_unlock_id;
  END IF;

  PERFORM public.maybe_open_paid_contact_unlock(p_unlock_id);
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.approve_contact_unlock(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.approve_contact_unlock(uuid) TO authenticated;

-- Keep the existing payment finalizers and all their other purposes intact.
-- Their contact branch may open a conversation only after the exact unlock
-- has received its independent administrative approval as well.
DO $migration$
DECLARE
  v_name text;
  v_sig regprocedure;
  v_def text;
  v_old text := 'AND v_unlock.requester_approved AND v_unlock.target_approved';
  v_new text := 'AND v_unlock.requester_approved AND v_unlock.target_approved AND v_unlock.admin_review_status = ''approved''';
BEGIN
  FOREACH v_name IN ARRAY ARRAY['finalize_esaalat_payment','finalize_manual_wallet_payment'] LOOP
    v_sig := to_regprocedure(format('public.%I(uuid,text,text,timestamptz)',v_name));
    IF v_sig IS NULL THEN
      RAISE EXCEPTION 'Missing payment finalizer %',v_name;
    END IF;
    SELECT pg_get_functiondef(v_sig) INTO v_def;
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'Contact approval gate not found in %',v_name;
    END IF;
    v_def := replace(v_def,v_old,v_new);
    IF position(v_new IN v_def) = 0 THEN
      RAISE EXCEPTION 'Failed to add administrative contact gate in %',v_name;
    END IF;
    EXECUTE v_def;
  END LOOP;
END;
$migration$;

-- Remove the legacy bulk-approval RPC; the supported workflow is per payment row
-- and per contact_unlock_id only.
DROP FUNCTION IF EXISTS public.approve_all_pending_manual_wallet_payments();
