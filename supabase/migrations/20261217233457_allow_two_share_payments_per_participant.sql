
-- Permit one participant to submit a separate payment for their own share
-- and the other share, while reserving each participant's share only once.

DROP INDEX IF EXISTS public.one_active_contact_unlock_payment_per_payer;

CREATE UNIQUE INDEX one_active_contact_unlock_payment_per_payer
ON public.payment_transactions (contact_unlock_id, payer_id, covers_other_share)
WHERE purpose = 'contact_unlock'
  AND contact_unlock_id IS NOT NULL
  AND status IN ('pending', 'under_review', 'verified');

CREATE OR REPLACE FUNCTION public.enforce_contact_payment_reserved_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_reserved_total numeric(12,2);
  v_unlock public.contact_unlocks%rowtype;
  v_share_user uuid;
BEGIN
  IF NEW.purpose <> 'contact_unlock'
     OR NEW.contact_unlock_id IS NULL
     OR NEW.status NOT IN ('pending', 'under_review', 'verified') THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_unlock
  FROM public.contact_unlocks
  WHERE id = NEW.contact_unlock_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Contact unlock request does not exist';
  END IF;

  IF NEW.payer_id NOT IN (v_unlock.requester_id, v_unlock.target_user_id)
     OR NEW.amount_yer NOT IN (200, 400) THEN
    RAISE EXCEPTION 'Invalid contact payment payer or amount';
  END IF;

  IF NEW.amount_yer = 400 THEN
    IF NEW.covers_other_share OR v_unlock.requester_paid OR v_unlock.target_paid THEN
      RAISE EXCEPTION 'A 400 YER payment is allowed only before either share is paid';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.payment_transactions p
      WHERE p.contact_unlock_id = NEW.contact_unlock_id
        AND p.purpose = 'contact_unlock'
        AND p.status IN ('pending', 'under_review')
        AND p.id IS DISTINCT FROM NEW.id
    ) THEN
      RAISE EXCEPTION 'Another contact payment is already pending';
    END IF;

  ELSE
    IF NEW.covers_other_share THEN
      IF NEW.payer_id = v_unlock.requester_id THEN
        IF NOT v_unlock.requester_paid OR v_unlock.target_paid THEN
          RAISE EXCEPTION 'The payer share must be paid and the other share unpaid';
        END IF;
        v_share_user := v_unlock.target_user_id;
      ELSE
        IF NOT v_unlock.target_paid OR v_unlock.requester_paid THEN
          RAISE EXCEPTION 'The payer share must be paid and the other share unpaid';
        END IF;
        v_share_user := v_unlock.requester_id;
      END IF;
    ELSE
      v_share_user := NEW.payer_id;
      IF (v_share_user = v_unlock.requester_id AND v_unlock.requester_paid)
         OR (v_share_user = v_unlock.target_user_id AND v_unlock.target_paid) THEN
        RAISE EXCEPTION 'This participant share is already paid';
      END IF;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.payment_transactions p
      WHERE p.contact_unlock_id = NEW.contact_unlock_id
        AND p.purpose = 'contact_unlock'
        AND p.status IN ('pending', 'under_review')
        AND p.id IS DISTINCT FROM NEW.id
        AND (
          p.amount_yer = 400
          OR (
            CASE
              WHEN p.covers_other_share THEN
                CASE
                  WHEN p.payer_id = v_unlock.requester_id THEN v_unlock.target_user_id
                  ELSE v_unlock.requester_id
                END
              ELSE p.payer_id
            END
          ) = v_share_user
        )
    ) THEN
      RAISE EXCEPTION 'A payment for this participant share is already pending';
    END IF;
  END IF;

  SELECT COALESCE(SUM(amount_yer), 0)
  INTO v_reserved_total
  FROM public.payment_transactions
  WHERE contact_unlock_id = NEW.contact_unlock_id
    AND purpose = 'contact_unlock'
    AND status IN ('pending', 'under_review', 'verified')
    AND id IS DISTINCT FROM NEW.id;

  IF v_reserved_total + NEW.amount_yer > 400 THEN
    RAISE EXCEPTION 'Contact unlock reserved payments cannot exceed 400 YER';
  END IF;

  RETURN NEW;
END;
$function$;
