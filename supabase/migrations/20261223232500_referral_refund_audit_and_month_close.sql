
create or replace function public.reverse_referral_commission_on_refund()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_referrer_id uuid;
  v_commission_id uuid;
  v_amount numeric(12,2);
  v_was_paid boolean := false;
begin
  if new.status='refunded' and old.status is distinct from new.status then
    select c.id,c.referrer_id,c.amount_yer,(c.payout_id is not null)
      into v_commission_id,v_referrer_id,v_amount,v_was_paid
    from public.referral_commissions c
    where c.payment_transaction_id=new.id and c.status <> 'reversed'
    for update;
    if found then
      update public.referral_commissions
      set status='reversed',
          reversal_note='تم استرداد عملية النشر المدفوعة'
      where id=v_commission_id;

      insert into public.notifications(user_id,title,body,kind,related_id)
      values(v_referrer_id,'عكس عمولة إحالة',
        case when v_was_paid
          then 'تم استرداد رسوم النشر المرتبطة بإحدى عمولات الدعوة بعد تسجيل صرفها. احتفظت المنصة بسجل الصرف والعكس لمراجعة الإدارة.'
          else 'تم استرداد رسوم النشر المرتبطة بإحدى عمولات الدعوة، ولذلك عُكست العمولة من رصيدك.'
        end,
        'referral_commission_reversed',v_commission_id);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.reverse_referral_commission_on_refund() from public, anon, authenticated;

create or replace function public.admin_mark_referral_month_paid(
  p_referrer_id uuid, p_period_month date, p_payment_reference text default null, p_note text default null
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_payout_id uuid;
  v_total numeric(12,2);
  v_count integer;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_period_month <> date_trunc('month',p_period_month)::date then
    raise exception 'يجب تحديد أول يوم من الشهر';
  end if;
  if p_period_month >= date_trunc('month',now())::date then
    raise exception 'يمكن تسجيل صرف الشهر بعد انتهائه فقط';
  end if;
  perform 1 from public.profiles where id=p_referrer_id for update;
  if not found then raise exception 'صاحب رابط الدعوة غير موجود'; end if;
  if exists(select 1 from public.referral_commissions
    where referrer_id=p_referrer_id and period_month=p_period_month and status='pending') then
    raise exception 'اعتمد أو راجع جميع عمولات هذا الشهر قبل تسجيل الصرف';
  end if;
  select coalesce(sum(amount_yer),0),count(*) into v_total,v_count
  from public.referral_commissions
  where referrer_id=p_referrer_id and period_month=p_period_month and status='approved';
  if v_count=0 or v_total<=0 then raise exception 'لا توجد عمولات معتمدة للصرف لهذا الشهر'; end if;

  insert into public.referral_payouts(referrer_id,period_month,amount_yer,commission_count,payment_reference,note,paid_by)
  values(p_referrer_id,p_period_month,v_total,v_count,nullif(btrim(p_payment_reference),''),nullif(btrim(p_note),''),auth.uid())
  returning id into v_payout_id;

  update public.referral_commissions
  set status='paid',paid_at=now(),paid_by=auth.uid(),payout_id=v_payout_id
  where referrer_id=p_referrer_id and period_month=p_period_month and status='approved';

  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'referral_month_paid','referral_payout',v_payout_id::text,
    jsonb_build_object('referrer_id',p_referrer_id,'period_month',p_period_month,'amount_yer',v_total,'commission_count',v_count));
  insert into public.notifications(user_id,title,body,kind,related_id)
  values(p_referrer_id,'تم صرف عمولات الدعوات',
    'تم تسجيل صرف عمولات شهر '||to_char(p_period_month,'YYYY-MM')||' بمبلغ '||v_total::text||' ريال.',
    'referral_month_paid',v_payout_id);
  return v_payout_id;
end;
$$;
revoke all on function public.admin_mark_referral_month_paid(uuid,date,text,text) from public, anon;
grant execute on function public.admin_mark_referral_month_paid(uuid,date,text,text) to authenticated;

create or replace function public.get_my_referral_wallet()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_code text;
  v_result jsonb;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select code into v_code from public.referral_codes where user_id=v_user;
  select jsonb_build_object(
    'referral_code',v_code,
    'referred_count',(select count(*) from public.referral_relationships where referrer_id=v_user),
    'qualified_count',(select count(*) from public.referral_commissions where referrer_id=v_user and status <> 'reversed'),
    'earned_yer',coalesce((select sum(amount_yer) from public.referral_commissions where referrer_id=v_user and status in ('pending','approved','paid')),0),
    'pending_yer',coalesce((select sum(amount_yer) from public.referral_commissions where referrer_id=v_user and status='pending'),0),
    'approved_yer',coalesce((select sum(amount_yer) from public.referral_commissions where referrer_id=v_user and status='approved'),0),
    'paid_yer',coalesce((select sum(amount_yer) from public.referral_payouts where referrer_id=v_user),0),
    'reversed_yer',coalesce((select sum(amount_yer) from public.referral_commissions where referrer_id=v_user and status='reversed'),0),
    'commissions',coalesce((
      select jsonb_agg(jsonb_build_object(
        'amount_yer',c.amount_yer,'status',c.status,'period_month',c.period_month,
        'qualified_at',c.qualified_at
      ) order by c.qualified_at desc)
      from (
        select amount_yer,status,period_month,qualified_at
        from public.referral_commissions
        where referrer_id=v_user
        order by qualified_at desc limit 50
      ) c
    ),'[]'::jsonb),
    'payouts',coalesce((
      select jsonb_agg(jsonb_build_object(
        'amount_yer',p.amount_yer,'period_month',p.period_month,
        'paid_at',p.paid_at,'payment_reference',p.payment_reference
      ) order by p.period_month desc)
      from (
        select amount_yer,period_month,paid_at,payment_reference
        from public.referral_payouts where referrer_id=v_user
        order by period_month desc limit 24
      ) p
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.get_my_referral_wallet() from public, anon;
grant execute on function public.get_my_referral_wallet() to authenticated;
