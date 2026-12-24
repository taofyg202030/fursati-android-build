begin;

-- Private payout destination details: readable only by the owner and authorized admins.
create table if not exists public.referral_payout_profiles (
  referrer_id uuid primary key references public.profiles(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 3 and 160),
  wallet_provider text not null check (wallet_provider in ('jeeb','alkuraimi','other')),
  wallet_account_number text not null check (char_length(btrim(wallet_account_number)) between 5 and 64),
  payout_frequency text not null default 'monthly' check (payout_frequency in ('weekly','monthly')),
  updated_at timestamptz not null default now()
);

alter table public.referral_payout_profiles enable row level security;
revoke all on table public.referral_payout_profiles from anon, authenticated;
grant select, insert, update on table public.referral_payout_profiles to authenticated;

drop policy if exists referral_payout_profiles_owner_read on public.referral_payout_profiles;
drop policy if exists referral_payout_profiles_owner_insert on public.referral_payout_profiles;
drop policy if exists referral_payout_profiles_owner_update on public.referral_payout_profiles;
drop policy if exists referral_payout_profiles_admin_read on public.referral_payout_profiles;

create policy referral_payout_profiles_owner_read
  on public.referral_payout_profiles for select to authenticated
  using (referrer_id = (select auth.uid()));
create policy referral_payout_profiles_admin_read
  on public.referral_payout_profiles for select to authenticated
  using (public.is_admin());
create policy referral_payout_profiles_owner_insert
  on public.referral_payout_profiles for insert to authenticated
  with check (referrer_id = (select auth.uid()));
create policy referral_payout_profiles_owner_update
  on public.referral_payout_profiles for update to authenticated
  using (referrer_id = (select auth.uid()))
  with check (referrer_id = (select auth.uid()));

-- Weekly periods need their own boundaries; the old monthly uniqueness blocked
-- more than one weekly payout in the same calendar month.
alter table public.referral_payouts
  add column if not exists period_start date,
  add column if not exists period_end date;
drop index if exists public.referral_one_monthly_payout;
create unique index if not exists referral_payouts_unique_period_idx
  on public.referral_payouts(referrer_id, period_start, period_end)
  where period_start is not null and period_end is not null;

create index if not exists referral_commissions_referrer_qualified_status_idx
  on public.referral_commissions(referrer_id, qualified_at, status);

-- Award only after the actual job or seeker request has reached published.
-- Employer-search payments are deliberately excluded from the 50 YER referral reward.
create or replace function public.record_first_referral_publication_commission()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_payment_id uuid;
  v_payment public.payment_transactions%rowtype;
  v_referrer_id uuid;
  v_publication_owner uuid;
  v_valid_publication boolean := false;
  v_qualified_at timestamptz := now();
begin
  if tg_table_name = 'payment_transactions' then
    if new.status::text <> 'verified' or old.status is not distinct from new.status then
      return new;
    end if;
    v_payment_id := new.id;
  elsif tg_table_name = 'jobs' then
    if new.status::text <> 'published' or old.status is not distinct from new.status then
      return new;
    end if;
    select pt.id into v_payment_id
    from public.payment_transactions pt
    where pt.job_id = new.id
      and pt.purpose = 'job_publish'
      and pt.status::text = 'verified'
    order by pt.verified_at desc nulls last, pt.created_at desc
    limit 1;
  elsif tg_table_name = 'job_seeker_requests' then
    if new.status::text <> 'published' or old.status is not distinct from new.status then
      return new;
    end if;
    select pt.id into v_payment_id
    from public.payment_transactions pt
    where pt.seeker_request_id = new.id
      and pt.purpose = 'seeker_request_publish'
      and pt.status::text = 'verified'
    order by pt.verified_at desc nulls last, pt.created_at desc
    limit 1;
  else
    return new;
  end if;

  if v_payment_id is null then
    return new;
  end if;

  select * into v_payment
  from public.payment_transactions
  where id = v_payment_id;
  if not found
     or v_payment.status::text <> 'verified'
     or v_payment.amount_yer <> 200
     or v_payment.purpose not in ('job_publish','seeker_request_publish') then
    return new;
  end if;

  if v_payment.purpose = 'job_publish' and v_payment.job_id is not null then
    select j.employer_id into v_publication_owner
    from public.jobs j
    where j.id = v_payment.job_id
      and j.employer_id = v_payment.payer_id
      and j.status::text = 'published';
    v_valid_publication := found;
  elsif v_payment.purpose = 'seeker_request_publish' and v_payment.seeker_request_id is not null then
    select r.user_id into v_publication_owner
    from public.job_seeker_requests r
    where r.id = v_payment.seeker_request_id
      and r.user_id = v_payment.payer_id
      and r.status::text = 'published';
    v_valid_publication := found;
  end if;

  if not v_valid_publication or v_publication_owner is distinct from v_payment.payer_id then
    return new;
  end if;

  select rr.referrer_id into v_referrer_id
  from public.referral_relationships rr
  where rr.referred_user_id = v_payment.payer_id;

  if v_referrer_id is null or v_referrer_id = v_payment.payer_id then
    return new;
  end if;

  perform 1 from public.profiles where id = v_referrer_id for update;

  insert into public.referral_commissions(
    referrer_id, referred_user_id, payment_transaction_id, amount_yer,
    status, period_month, qualified_at
  )
  values(
    v_referrer_id, v_payment.payer_id, v_payment.id, 50, 'pending',
    date_trunc('month', v_qualified_at)::date, v_qualified_at
  )
  on conflict do nothing;

  if found then
    insert into public.notifications(user_id,title,body,kind,related_id)
    values(
      v_referrer_id,
      'تم تسجيل عمولة دعوة جديدة',
      'استحقت عمولة 50 ريالاً بعد اعتماد الدفع ونشر الوظيفة أو طلب الباحث عن عمل بنجاح. أُضيفت إلى رصيدك قيد المراجعة.',
      'referral_commission_pending',
      v_payment.id
    );
  end if;

  return new;
end;
$function$;

drop trigger if exists referral_commission_after_job_published on public.jobs;
create trigger referral_commission_after_job_published
after update of status on public.jobs
for each row
when (new.status::text = 'published' and old.status is distinct from new.status)
execute function public.record_first_referral_publication_commission();

drop trigger if exists referral_commission_after_seeker_request_published on public.job_seeker_requests;
create trigger referral_commission_after_seeker_request_published
after update of status on public.job_seeker_requests
for each row
when (new.status::text = 'published' and old.status is distinct from new.status)
execute function public.record_first_referral_publication_commission();

revoke all on function public.record_first_referral_publication_commission() from public, anon, authenticated;

-- Admin overview intentionally contains aggregate counts only. No referred user
-- IDs, names, phone numbers, or email addresses are returned.
create or replace function public.admin_list_referral_overview()
returns table(
  referrer_id uuid,
  referrer_name text,
  referral_code text,
  registered_count bigint,
  qualified_count bigint,
  pending_count bigint,
  approved_count bigint,
  paid_count bigint,
  pending_amount numeric,
  approved_amount numeric,
  paid_amount numeric,
  earned_amount numeric,
  remaining_amount numeric,
  payout_frequency text,
  beneficiary_name text,
  wallet_provider text,
  wallet_account_number text,
  last_paid_at timestamptz,
  last_payment_reference text,
  payout_history jsonb
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  return query
  with referral_stats as (
    select rr.referrer_id, count(*)::bigint as registered_count
    from public.referral_relationships rr
    group by rr.referrer_id
  ),
  commission_stats as (
    select
      c.referrer_id,
      count(*) filter (where c.status <> 'reversed')::bigint as qualified_count,
      count(*) filter (where c.status = 'pending')::bigint as pending_count,
      count(*) filter (where c.status = 'approved')::bigint as approved_count,
      count(*) filter (where c.status = 'paid')::bigint as paid_count,
      coalesce(sum(c.amount_yer) filter (where c.status = 'pending'),0) as pending_amount,
      coalesce(sum(c.amount_yer) filter (where c.status = 'approved'),0) as approved_amount,
      coalesce(sum(c.amount_yer) filter (where c.status = 'paid'),0) as paid_amount
    from public.referral_commissions c
    group by c.referrer_id
  )
  select
    rc.user_id,
    coalesce(nullif(btrim(p.display_name),''),'بدون اسم'),
    rc.code,
    coalesce(rs.registered_count,0),
    coalesce(cs.qualified_count,0),
    coalesce(cs.pending_count,0),
    coalesce(cs.approved_count,0),
    coalesce(cs.paid_count,0),
    coalesce(cs.pending_amount,0),
    coalesce(cs.approved_amount,0),
    coalesce(cs.paid_amount,0),
    coalesce(cs.pending_amount,0) + coalesce(cs.approved_amount,0) + coalesce(cs.paid_amount,0),
    coalesce(cs.pending_amount,0) + coalesce(cs.approved_amount,0),
    coalesce(pp.payout_frequency,'monthly'),
    pp.full_name,
    pp.wallet_provider,
    pp.wallet_account_number,
    (select max(po.paid_at) from public.referral_payouts po where po.referrer_id=rc.user_id),
    (select po.payment_reference from public.referral_payouts po where po.referrer_id=rc.user_id and po.payment_reference is not null order by po.paid_at desc limit 1),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'amount_yer',recent.amount_yer,
        'period_start',recent.period_start,
        'period_end',recent.period_end,
        'paid_at',recent.paid_at,
        'payment_reference',recent.payment_reference
      ) order by recent.paid_at desc)
      from (
        select po.amount_yer,po.period_start,po.period_end,po.paid_at,po.payment_reference
        from public.referral_payouts po
        where po.referrer_id=rc.user_id
        order by po.paid_at desc
        limit 12
      ) recent
    ),'[]'::jsonb)
  from public.referral_codes rc
  join public.profiles p on p.id=rc.user_id
  left join referral_stats rs on rs.referrer_id=rc.user_id
  left join commission_stats cs on cs.referrer_id=rc.user_id
  left join public.referral_payout_profiles pp on pp.referrer_id=rc.user_id
  order by coalesce(rs.registered_count,0) desc, p.created_at desc
  limit 2000;
end;
$function$;

revoke all on function public.admin_list_referral_overview() from public, anon;
grant execute on function public.admin_list_referral_overview() to authenticated;

-- Retire the old row-level admin RPC because it returned referred users' names and IDs.
revoke all on function public.admin_list_referral_commissions() from public, anon, authenticated;

create or replace function public.admin_approve_referral_period_commissions(
  p_referrer_id uuid,
  p_period_start date,
  p_period_end date,
  p_note text default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_frequency text;
  v_count integer;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start then
    raise exception 'حدد فترة صحيحة';
  end if;

  select coalesce(rpp.payout_frequency,'monthly') into v_frequency
  from public.profiles p
  left join public.referral_payout_profiles rpp on rpp.referrer_id=p.id
  where p.id=p_referrer_id
  for update of p;
  if not found then raise exception 'صاحب رابط الإحالة غير موجود'; end if;

  if v_frequency='weekly' then
    if extract(isodow from p_period_start) <> 1 or p_period_end <> p_period_start + 6 then
      raise exception 'الفترة الأسبوعية يجب أن تبدأ يوم الاثنين وتنتهي يوم الأحد';
    end if;
  else
    if p_period_start <> date_trunc('month',p_period_start)::date
       or p_period_end <> (p_period_start + interval '1 month - 1 day')::date then
      raise exception 'الفترة الشهرية يجب أن تشمل الشهر كاملاً';
    end if;
  end if;
  if p_period_end >= current_date then raise exception 'لا يمكن اعتماد فترة لم تنته بعد'; end if;

  update public.referral_commissions
  set status='approved', approved_at=now(), approved_by=auth.uid()
  where referrer_id=p_referrer_id
    and qualified_at::date between p_period_start and p_period_end
    and status='pending';
  get diagnostics v_count = row_count;
  if v_count=0 then raise exception 'لا توجد عمولات قيد المراجعة في الفترة المحددة'; end if;

  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'referral_period_commissions_approved','referral_commission_period',p_referrer_id::text,
    jsonb_build_object('period_start',p_period_start,'period_end',p_period_end,'count',v_count,'note',p_note));
  insert into public.notifications(user_id,title,body,kind,related_id)
  values(p_referrer_id,'تم اعتماد عمولات الإحالة',
    'اعتمدت الإدارة العمولات المستحقة عن الفترة المحددة وأصبحت جاهزة للصرف.','referral_commission_approved',p_referrer_id);
  return v_count;
end;
$function$;

create or replace function public.admin_mark_referral_period_paid(
  p_referrer_id uuid,
  p_period_start date,
  p_period_end date,
  p_payment_reference text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_payout_id uuid;
  v_frequency text;
  v_total numeric(12,2);
  v_count integer;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start then
    raise exception 'حدد فترة صحيحة';
  end if;
  if nullif(btrim(p_payment_reference),'') is null then
    raise exception 'مرجع التحويل مطلوب لتوثيق الصرف';
  end if;

  select coalesce(rpp.payout_frequency,'monthly') into v_frequency
  from public.profiles p
  left join public.referral_payout_profiles rpp on rpp.referrer_id=p.id
  where p.id=p_referrer_id
  for update of p;
  if not found then raise exception 'صاحب رابط الإحالة غير موجود'; end if;

  if v_frequency='weekly' then
    if extract(isodow from p_period_start) <> 1 or p_period_end <> p_period_start + 6 then
      raise exception 'الفترة الأسبوعية يجب أن تبدأ يوم الاثنين وتنتهي يوم الأحد';
    end if;
  else
    if p_period_start <> date_trunc('month',p_period_start)::date
       or p_period_end <> (p_period_start + interval '1 month - 1 day')::date then
      raise exception 'الفترة الشهرية يجب أن تشمل الشهر كاملاً';
    end if;
  end if;
  if p_period_end >= current_date then raise exception 'لا يمكن صرف فترة لم تنته بعد'; end if;

  if not exists (
    select 1 from public.referral_payout_profiles rpp
    where rpp.referrer_id=p_referrer_id
      and char_length(btrim(rpp.full_name)) >= 3
      and char_length(btrim(rpp.wallet_account_number)) >= 5
  ) then
    raise exception 'يجب استكمال بيانات الاسم والمحفظة قبل صرف الأرباح';
  end if;

  if exists(
    select 1 from public.referral_commissions c
    where c.referrer_id=p_referrer_id
      and c.qualified_at::date between p_period_start and p_period_end
      and c.status='pending'
  ) then
    raise exception 'اعتمد جميع العمولات قيد المراجعة في الفترة قبل تسجيل الصرف';
  end if;

  select coalesce(sum(c.amount_yer),0),count(*)::integer
  into v_total,v_count
  from public.referral_commissions c
  where c.referrer_id=p_referrer_id
    and c.qualified_at::date between p_period_start and p_period_end
    and c.status='approved';
  if v_count=0 or v_total<=0 then raise exception 'لا توجد عمولات معتمدة للصرف في الفترة المحددة'; end if;

  insert into public.referral_payouts(
    referrer_id,period_month,period_start,period_end,amount_yer,commission_count,
    payment_reference,note,status,paid_at,paid_by
  )
  values(
    p_referrer_id,date_trunc('month',p_period_start)::date,p_period_start,p_period_end,
    v_total,v_count,nullif(btrim(p_payment_reference),''),nullif(btrim(p_note),''),'paid',now(),auth.uid()
  )
  returning id into v_payout_id;

  update public.referral_commissions
  set status='paid',paid_at=now(),paid_by=auth.uid(),payout_id=v_payout_id
  where referrer_id=p_referrer_id
    and qualified_at::date between p_period_start and p_period_end
    and status='approved';

  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'referral_period_paid','referral_payout',v_payout_id::text,
    jsonb_build_object('referrer_id',p_referrer_id,'period_start',p_period_start,'period_end',p_period_end,'amount_yer',v_total,'commission_count',v_count));
  insert into public.notifications(user_id,title,body,kind,related_id)
  values(p_referrer_id,'تم صرف عمولات الدعوات',
    'تم تسجيل صرف عمولات الفترة المحددة بمبلغ '||v_total::text||' ريال.','referral_period_paid',v_payout_id);
  return v_payout_id;
end;
$function$;

revoke all on function public.admin_approve_referral_period_commissions(uuid,date,date,text) from public, anon;
grant execute on function public.admin_approve_referral_period_commissions(uuid,date,date,text) to authenticated;
revoke all on function public.admin_mark_referral_period_paid(uuid,date,date,text,text) from public, anon;
grant execute on function public.admin_mark_referral_period_paid(uuid,date,date,text,text) to authenticated;
revoke all on function public.admin_mark_referral_month_paid(uuid,date,text,text) from public, anon, authenticated;

commit;
