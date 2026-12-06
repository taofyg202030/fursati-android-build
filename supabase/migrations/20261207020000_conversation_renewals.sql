-- Conversation renewal: separate from the initial contact-unlock fee.
-- Additive only. Does not delete or rewrite existing messages or payment history.

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS words_used integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS renewal_cycle integer NOT NULL DEFAULT 0;

UPDATE public.conversations c
SET words_used = COALESCE((
  SELECT SUM(cardinality(regexp_split_to_array(btrim(m.body), E'\\s+')))
  FROM public.messages m
  WHERE m.conversation_id = c.id
    AND m.message_type = 'text'
    AND btrim(m.body) <> ''
), 0)::integer
WHERE c.words_used = 0;

CREATE TABLE IF NOT EXISTS public.conversation_renewals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE RESTRICT,
  cycle_no integer NOT NULL CHECK (cycle_no > 0),
  requester_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  target_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  requester_paid boolean NOT NULL DEFAULT false,
  target_paid boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE(conversation_id, cycle_no),
  CHECK (requester_id <> target_user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_pending_conversation_renewal
  ON public.conversation_renewals(conversation_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.conversation_renewal_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  renewal_id uuid NOT NULL REFERENCES public.conversation_renewals(id) ON DELETE RESTRICT,
  payer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount_yer integer NOT NULL CHECK (amount_yer IN (200,400)),
  provider text NOT NULL DEFAULT 'esaalat' CHECK (provider = 'esaalat'),
  esaalat_order_id uuid NOT NULL UNIQUE,
  esaalat_intent_id uuid UNIQUE,
  esaalat_wallet_id uuid NOT NULL,
  payment_code text,
  provider_reference text UNIQUE,
  receipt_number text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','failed','under_review')),
  verified_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(renewal_id, payer_id, esaalat_order_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_active_renewal_payment_per_payer
  ON public.conversation_renewal_payments(renewal_id, payer_id)
  WHERE status IN ('pending','under_review','verified');

ALTER TABLE public.conversation_renewals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_renewal_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "participants read conversation renewals" ON public.conversation_renewals;
CREATE POLICY "participants read conversation renewals"
  ON public.conversation_renewals FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.conversation_members cm
    WHERE cm.conversation_id = conversation_renewals.conversation_id
      AND cm.user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "participants read renewal payments" ON public.conversation_renewal_payments;
CREATE POLICY "participants read renewal payments"
  ON public.conversation_renewal_payments FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.conversation_renewals r
    JOIN public.conversation_members cm ON cm.conversation_id = r.conversation_id
    WHERE r.id = conversation_renewal_payments.renewal_id
      AND cm.user_id = auth.uid()
  ));

CREATE OR REPLACE FUNCTION public.guard_conversation_renewal_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_renewal public.conversation_renewals%rowtype;
  v_total integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(auth.role(),'') <> 'service_role' THEN
      RAISE EXCEPTION 'Renewal payment reservations are server-managed';
    END IF;
    SELECT * INTO v_renewal FROM public.conversation_renewals
      WHERE id = NEW.renewal_id FOR UPDATE;
    IF NOT FOUND OR v_renewal.status <> 'pending' THEN
      RAISE EXCEPTION 'Conversation renewal is not pending';
    END IF;
    IF NEW.payer_id NOT IN (v_renewal.requester_id, v_renewal.target_user_id) THEN
      RAISE EXCEPTION 'Payer is not a conversation participant';
    END IF;
    SELECT COALESCE(SUM(amount_yer),0) INTO v_total
      FROM public.conversation_renewal_payments
      WHERE renewal_id = NEW.renewal_id AND status = 'verified';
    IF v_total + NEW.amount_yer > 400 THEN
      RAISE EXCEPTION 'Renewal payments cannot exceed 400 YER';
    END IF;
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(),'') <> 'service_role' THEN
    RAISE EXCEPTION 'Renewal payment updates are server-managed';
  END IF;
  IF NEW.renewal_id IS DISTINCT FROM OLD.renewal_id
     OR NEW.payer_id IS DISTINCT FROM OLD.payer_id
     OR NEW.amount_yer IS DISTINCT FROM OLD.amount_yer
     OR NEW.esaalat_order_id IS DISTINCT FROM OLD.esaalat_order_id
     OR NEW.esaalat_wallet_id IS DISTINCT FROM OLD.esaalat_wallet_id THEN
    RAISE EXCEPTION 'Renewal payment identity is immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_conversation_renewal_payment_before_write ON public.conversation_renewal_payments;
CREATE TRIGGER guard_conversation_renewal_payment_before_write
  BEFORE INSERT OR UPDATE ON public.conversation_renewal_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_conversation_renewal_payment();

CREATE OR REPLACE FUNCTION public.finalize_conversation_renewal_payment(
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
  v_payment public.conversation_renewal_payments%rowtype;
  v_renewal public.conversation_renewals%rowtype;
  v_conversation public.conversations%rowtype;
BEGIN
  UPDATE public.conversation_renewal_payments
  SET status='verified', provider_reference=p_provider_reference,
      receipt_number=p_receipt_number, verified_at=p_verified_at, review_note=NULL
  WHERE id=p_payment_id AND status IN ('pending','under_review')
  RETURNING * INTO v_payment;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT * INTO v_renewal FROM public.conversation_renewals
    WHERE id=v_payment.renewal_id FOR UPDATE;
  IF NOT FOUND OR v_renewal.status <> 'pending' THEN
    RAISE EXCEPTION 'Renewal is no longer pending';
  END IF;

  IF v_payment.amount_yer = 400 THEN
    UPDATE public.conversation_renewals SET requester_paid=true,target_paid=true
      WHERE id=v_renewal.id;
  ELSIF v_payment.payer_id = v_renewal.requester_id THEN
    UPDATE public.conversation_renewals SET requester_paid=true WHERE id=v_renewal.id;
  ELSIF v_payment.payer_id = v_renewal.target_user_id THEN
    UPDATE public.conversation_renewals SET target_paid=true WHERE id=v_renewal.id;
  ELSE
    RAISE EXCEPTION 'Payer is not a renewal participant';
  END IF;

  SELECT * INTO v_renewal FROM public.conversation_renewals
    WHERE id=v_payment.renewal_id FOR UPDATE;
  IF v_renewal.requester_paid AND v_renewal.target_paid THEN
    UPDATE public.conversation_renewals
      SET status='completed', completed_at=p_verified_at WHERE id=v_renewal.id;
    UPDATE public.conversations
      SET words_used=0, word_limit=1000, renewal_cycle=v_renewal.cycle_no, is_open=true
      WHERE id=v_renewal.conversation_id;
    INSERT INTO public.notifications(user_id,title,body,kind,related_id)
    VALUES
      (v_renewal.requester_id,'تم تجديد المحادثة','اكتمل سداد رسوم التجديد للطرفين. بدأ رصيد جديد قدره 1000 كلمة.','conversation_renewed',v_renewal.conversation_id),
      (v_renewal.target_user_id,'تم تجديد المحادثة','اكتمل سداد رسوم التجديد للطرفين. بدأ رصيد جديد قدره 1000 كلمة.','conversation_renewed',v_renewal.conversation_id);
  ELSE
    INSERT INTO public.notifications(user_id,title,body,kind,related_id)
    VALUES
      (v_renewal.requester_id,'تم تأكيد دفعة تجديد','تم تأكيد دفعة التجديد. ما زالت حصة الطرف الآخر مطلوبة قبل فتح المحادثة.','conversation_renewal_payment',v_renewal.id),
      (v_renewal.target_user_id,'تم تأكيد دفعة تجديد','تم تأكيد دفعة التجديد. ما زالت حصة الطرف الآخر مطلوبة قبل فتح المحادثة.','conversation_renewal_payment',v_renewal.id);
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_conversation_renewal_payment(uuid,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_conversation_renewal_payment(uuid,text,text,timestamptz) TO service_role;

-- Serialize sends and maintain a single cumulative text-word counter per active cycle.
CREATE OR REPLACE FUNCTION public.enforce_conversation_message_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer;
  v_used integer;
  v_is_open boolean;
  v_new_words integer := 0;
BEGIN
  SELECT word_limit, words_used, is_open INTO v_limit, v_used, v_is_open
    FROM public.conversations WHERE id=NEW.conversation_id FOR UPDATE;
  IF NOT FOUND OR NOT v_is_open THEN
    RAISE EXCEPTION 'This conversation is not open';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.conversation_members
    WHERE conversation_id=NEW.conversation_id AND user_id=NEW.sender_id
  ) THEN RAISE EXCEPTION 'Sender is not a member of this conversation'; END IF;

  IF NEW.message_type='text' AND btrim(NEW.body) <> '' THEN
    v_new_words := cardinality(regexp_split_to_array(btrim(NEW.body), E'\\s+'));
  END IF;
  IF v_used + v_new_words > v_limit THEN
    RAISE EXCEPTION 'Conversation has reached its total % word limit', v_limit;
  END IF;
  UPDATE public.conversations SET words_used=words_used+v_new_words
    WHERE id=NEW.conversation_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_conversation_message_rules() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_conversation_message_rules() TO service_role;

-- The trigger remains installed from the existing cumulative-limit migration.
COMMENT ON TABLE public.conversation_renewals IS
  'One renewal cycle per conversation; two 200 YER shares or one 400 YER payment opens the next 1000-word cycle only after verified payment.';
