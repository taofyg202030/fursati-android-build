-- Allow a participant who already paid their 200 YER share to cover
-- the remaining participant share with one additional 200 YER payment.
-- The migration is additive and does not rewrite existing payment rows.

alter table public.payment_transactions
  add column if not exists covers_other_share boolean not null default false;

create or replace function public.validate_payment_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  unlock_request record;
  verified_total numeric(12,2);
  is_service_role boolean := coalesce(auth.role(), '') = 'service_role';
  payer_share_paid boolean;
  other_share_paid boolean;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending'
       or new.verified_by is not null
       or new.verified_at is not null then
      raise exception 'New payment transactions must start as pending and unverified';
    end if;

    if new.purpose = 'registration' then
      if new.amount_yer <> 200 or new.contact_unlock_id is not null
         or new.covers_other_share then
        raise exception 'Registration payment must be exactly 200 YER and cannot reference a contact unlock';
      end if;
    elsif new.purpose = 'contact_unlock' then
      if new.contact_unlock_id is null then
        raise exception 'Contact unlock payment requires a contact_unlock_id';
      end if;
      if new.amount_yer not in (200, 400) then
        raise exception 'Contact unlock payment must be 200 or 400 YER';
      end if;

      select id, requester_id, target_user_id, requester_paid, target_paid, status
        into unlock_request
      from public.contact_unlocks
      where id = new.contact_unlock_id
      for update;

      if not found then
        raise exception 'Contact unlock request does not exist';
      end if;
      if unlock_request.status <> 'locked' then
        raise exception 'Contact unlock request is not awaiting payment';
      end if;
      if new.payer_id not in (unlock_request.requester_id, unlock_request.target_user_id) then
        raise exception 'Payer must be a participant in the contact unlock request';
      end if;

      if new.payer_id = unlock_request.requester_id then
        payer_share_paid := unlock_request.requester_paid;
        other_share_paid := unlock_request.target_paid;
      else
        payer_share_paid := unlock_request.target_paid;
        other_share_paid := unlock_request.requester_paid;
      end if;

      if new.covers_other_share then
        if new.amount_yer <> 200 or not payer_share_paid or other_share_paid then
          raise exception 'The additional 200 YER share may only be paid after the payer share is verified and before the other share is paid';
        end if;
      else
        if new.amount_yer = 400 and (unlock_request.requester_paid or unlock_request.target_paid) then
          raise exception 'The 400 YER both-participants option is available only before either participant has paid';
        end if;
        if new.amount_yer = 200 and payer_share_paid then
          raise exception 'The payer share has already been verified; use the additional other-share option';
        end if;
      end if;

      select coalesce(sum(amount_yer), 0)
        into verified_total
      from public.payment_transactions
      where contact_unlock_id = new.contact_unlock_id
        and purpose = 'contact_unlock'
        and status = 'verified';

      if verified_total + new.amount_yer > 400 then
        raise exception 'Contact unlock payments cannot exceed 400 YER';
      end if;
    else
      raise exception 'Unsupported payment purpose';
    end if;
    return new;
  end if;

  if not is_service_role and not public.is_admin() then
    raise exception 'Only trusted payment reviewers may update payment transactions';
  end if;

  if new.payer_id is distinct from old.payer_id
     or new.purpose is distinct from old.purpose
     or new.amount_yer is distinct from old.amount_yer
     or new.provider is distinct from old.provider
     or new.receipt_path is distinct from old.receipt_path
     or new.contact_unlock_id is distinct from old.contact_unlock_id
     or new.covers_other_share is distinct from old.covers_other_share
     or new.created_at is distinct from old.created_at then
    raise exception 'Payment details cannot be changed after submission';
  end if;

  if new.provider_reference is distinct from old.provider_reference then
    if not (
      is_service_role
      and old.provider_reference is null
      and new.provider_reference is not null
      and old.status in ('pending', 'under_review')
      and new.status = 'verified'
    ) then
      raise exception 'Provider reference may only be attached during trusted verification';
    end if;
  end if;

  if new.status = 'verified' then
    if new.verified_at is null then
      raise exception 'Verified payments require verified_at';
    end if;
    if not is_service_role and new.verified_by is null then
      raise exception 'Administrator-verified payments require verified_by';
    end if;
    if not is_service_role and new.verified_by <> auth.uid() then
      raise exception 'verified_by must be the current administrator';
    end if;

    if new.purpose = 'contact_unlock' then
      select id, requester_id, target_user_id, requester_paid, target_paid, status
        into unlock_request
      from public.contact_unlocks
      where id = new.contact_unlock_id
      for update;

      if not found or unlock_request.status <> 'locked' then
        raise exception 'Contact unlock request is not awaiting payment';
      end if;

      if new.payer_id = unlock_request.requester_id then
        payer_share_paid := unlock_request.requester_paid;
        other_share_paid := unlock_request.target_paid;
      elsif new.payer_id = unlock_request.target_user_id then
        payer_share_paid := unlock_request.target_paid;
        other_share_paid := unlock_request.requester_paid;
      else
        raise exception 'Payment payer is not a participant in the contact request';
      end if;

      if new.covers_other_share and (new.amount_yer <> 200 or not payer_share_paid or other_share_paid) then
        raise exception 'The other participant share is no longer eligible for this payment';
      end if;
      if not new.covers_other_share and new.amount_yer = 200 and payer_share_paid then
        raise exception 'The payer share has already been verified';
      end if;
      if new.amount_yer = 400 and (unlock_request.requester_paid or unlock_request.target_paid) then
        raise exception 'The 400 YER both-participants option is no longer eligible';
      end if;

      select coalesce(sum(amount_yer), 0)
        into verified_total
      from public.payment_transactions
      where contact_unlock_id = new.contact_unlock_id
        and purpose = 'contact_unlock'
        and status = 'verified'
        and id <> new.id;

      if verified_total + new.amount_yer > 400 then
        raise exception 'Verified contact unlock payments cannot exceed 400 YER';
      end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.finalize_esaalat_payment(
  p_payment_id uuid,
  p_provider_reference text,
  p_receipt_number text,
  p_verified_at timestamptz
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payment_transactions%rowtype;
  v_unlock public.contact_unlocks%rowtype;
  v_other_user_id uuid;
  v_conversation_id uuid;
  v_payer_body text;
  v_other_body text;
  v_both_paid boolean := false;
begin
  update public.payment_transactions
  set status = 'verified',
      provider_reference = p_provider_reference,
      receipt_number = p_receipt_number,
      verified_at = p_verified_at,
      updated_at = p_verified_at,
      review_note = null
  where id = p_payment_id
    and status in ('pending', 'under_review')
  returning * into v_payment;

  if not found then
    return false;
  end if;

  if v_payment.purpose = 'contact_unlock' then
    if v_payment.contact_unlock_id is null then
      raise exception 'Contact unlock payment has no request id';
    end if;

    select * into v_unlock
    from public.contact_unlocks
    where id = v_payment.contact_unlock_id
    for update;

    if not found or v_unlock.status <> 'locked' then
      raise exception 'Contact unlock request is not awaiting payment';
    end if;

    if v_payment.amount_yer = 400 then
      update public.contact_unlocks
      set requester_paid = true,
          target_paid = true,
          updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    elsif v_payment.covers_other_share then
      if v_payment.payer_id = v_unlock.requester_id then
        update public.contact_unlocks
        set target_paid = true, updated_at = p_verified_at
        where id = v_payment.contact_unlock_id;
      elsif v_payment.payer_id = v_unlock.target_user_id then
        update public.contact_unlocks
        set requester_paid = true, updated_at = p_verified_at
        where id = v_payment.contact_unlock_id;
      else
        raise exception 'Payment payer is not a participant in the contact request';
      end if;
    elsif v_payment.payer_id = v_unlock.requester_id then
      update public.contact_unlocks
      set requester_paid = true, updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    elsif v_payment.payer_id = v_unlock.target_user_id then
      update public.contact_unlocks
      set target_paid = true, updated_at = p_verified_at
      where id = v_payment.contact_unlock_id;
    else
      raise exception 'Payment payer is not a participant in the contact request';
    end if;

    select * into v_unlock
    from public.contact_unlocks
    where id = v_payment.contact_unlock_id
    for update;

    v_other_user_id := case
      when v_payment.payer_id = v_unlock.requester_id then v_unlock.target_user_id
      else v_unlock.requester_id
    end;
    v_both_paid := v_unlock.requester_paid and v_unlock.target_paid;

    if v_payment.amount_yer = 400 then
      v_payer_body := 'تم تأكيد دفع 400 ريال عن الطرفين. سُجلت حصة كل طرف (200 ريال)، ولا يلزم الطرف الآخر دفع أي مبلغ إضافي.';
      v_other_body := 'تم دفع 400 ريال نيابة عنك وعن الطرف الآخر. سُجلت حصتك 200 ريال ولا يلزمك الدفع مرة أخرى.';
    elsif v_payment.covers_other_share then
      v_payer_body := 'تم تأكيد دفع 200 ريال إضافية عن الطرف الآخر. اكتملت رسوم الطرفين بإجمالي 400 ريال.';
      v_other_body := 'دفع الطرف الآخر 200 ريال إضافية نيابة عنك. اكتملت رسوم الطرفين بإجمالي 400 ريال ولا يلزمك الدفع مرة أخرى.';
    elsif v_both_paid then
      v_payer_body := 'تم تأكيد دفع 200 ريال، واكتملت رسوم فتح التواصل للطرفين بإجمالي 400 ريال.';
      v_other_body := 'اكتملت رسوم فتح التواصل للطرفين بإجمالي 400 ريال بعد تأكيد آخر دفعة بقيمة 200 ريال.';
    else
      v_payer_body := 'تم تأكيد دفع 200 ريال لحصتك. تبقى 200 ريال على الطرف الآخر. هل تريد دفع 200 ريال إضافية نيابة عنه؟';
      v_other_body := 'تم دفع 200 ريال من الطرف الآخر. تبقى حصتك 200 ريال لإكمال رسوم فتح التواصل.';
    end if;

    if v_both_paid and v_unlock.requester_approved and v_unlock.target_approved then
      insert into public.conversations(contact_unlock_id, word_limit, is_open)
        values (v_unlock.id, 1000, true)
        on conflict (contact_unlock_id) do update set is_open = true
        returning id into v_conversation_id;

      insert into public.conversation_members(conversation_id, user_id)
        values (v_conversation_id, v_unlock.requester_id),
               (v_conversation_id, v_unlock.target_user_id)
        on conflict (conversation_id, user_id) do nothing;

      update public.contact_unlocks
        set status = 'available', updated_at = p_verified_at
        where id = v_unlock.id;
    end if;

    insert into public.notifications(user_id, title, body, kind, related_id)
    values
      (v_payment.payer_id, 'تم تأكيد الدفع وإصدار الإيصال', v_payer_body || ' رقم الإيصال: ' || p_receipt_number, 'payment_verified', v_payment.id),
      (v_other_user_id, 'تحديث رسوم فتح التواصل', v_other_body || ' رقم الإيصال: ' || p_receipt_number, 'contact_payment_progress', v_payment.id);
  end if;

  return true;
end;
$$;

revoke all on function public.finalize_esaalat_payment(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.finalize_esaalat_payment(uuid, text, text, timestamptz) to service_role;
