
-- Trigger functions are not public RPC endpoints. Their triggers run with the table write.
revoke all on function public.create_referral_code_for_profile() from public, anon, authenticated;
revoke all on function public.record_first_referral_publication_commission() from public, anon, authenticated;
revoke all on function public.reverse_referral_commission_on_refund() from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

create index if not exists referral_commissions_approved_by_idx
  on public.referral_commissions(approved_by) where approved_by is not null;
create index if not exists referral_commissions_paid_by_idx
  on public.referral_commissions(paid_by) where paid_by is not null;
create index if not exists referral_payouts_paid_by_idx
  on public.referral_payouts(paid_by);

create or replace function public.record_first_referral_publication_commission()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_referrer_id uuid;
  v_publication_owner uuid;
  v_valid_publication boolean := false;
  v_qualified_at timestamptz := coalesce(new.verified_at, now());
begin
  if new.status <> 'verified' or old.status = 'verified'
     or new.amount_yer <> 200
     or new.purpose not in ('job_publish','seeker_request_publish') then
    return new;
  end if;

  if new.purpose = 'job_publish' and new.job_id is not null then
    select j.employer_id into v_publication_owner
    from public.jobs j
    where j.id=new.job_id and j.employer_id=new.payer_id
      and j.status='draft' and j.publication_review_status='pending';
    v_valid_publication := found;
  elsif new.purpose = 'seeker_request_publish' and new.seeker_request_id is not null then
    select r.user_id into v_publication_owner
    from public.job_seeker_requests r
    where r.id=new.seeker_request_id and r.user_id=new.payer_id
      and r.status='draft' and r.publication_review_status='pending';
    v_valid_publication := found;
  end if;

  if not v_valid_publication or v_publication_owner is distinct from new.payer_id then
    return new;
  end if;

  select rr.referrer_id into v_referrer_id
  from public.referral_relationships rr
  where rr.referred_user_id=new.payer_id;

  if v_referrer_id is null or v_referrer_id = new.payer_id then
    return new;
  end if;

  -- Serialize commission creation against other operations on this referrer's wallet.
  perform 1 from public.profiles where id=v_referrer_id for update;

  insert into public.referral_commissions(
    referrer_id,referred_user_id,payment_transaction_id,amount_yer,
    status,period_month,qualified_at
  )
  values(
    v_referrer_id,new.payer_id,new.id,50,'pending',
    date_trunc('month',v_qualified_at)::date,v_qualified_at
  )
  on conflict do nothing;

  if found then
    insert into public.notifications(user_id,title,body,kind,related_id)
    values(v_referrer_id,'تم تسجيل عمولة دعوة جديدة',
      'استحققت عمولة 50 ريالاً عن أول نشر مدفوع ومؤكد لشخص دعوته. أُضيفت إلى رصيدك قيد المراجعة.',
      'referral_commission_pending',new.id);
  end if;
  return new;
end;
$$;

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
revoke all on function public.record_first_referral_publication_commission() from public, anon, authenticated;
revoke all on function public.admin_mark_referral_month_paid(uuid,date,text,text) from public, anon;
grant execute on function public.admin_mark_referral_month_paid(uuid,date,text,text) to authenticated;
