
-- One-level referrals: 50 YER for the first verified paid publication only.
create table if not exists public.referral_codes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.referral_relationships (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_user_id uuid not null unique references public.profiles(id) on delete cascade,
  referral_code text not null,
  created_at timestamptz not null default now(),
  constraint referral_no_self_referral check (referrer_id <> referred_user_id)
);
create index if not exists referral_relationships_referrer_created_idx
  on public.referral_relationships(referrer_id, created_at desc);

create table if not exists public.referral_commissions (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete restrict,
  referred_user_id uuid not null unique references public.profiles(id) on delete restrict,
  payment_transaction_id uuid not null unique references public.payment_transactions(id) on delete restrict,
  amount_yer numeric(12,2) not null default 50 check (amount_yer = 50),
  status text not null default 'pending'
    check (status in ('pending','approved','paid','reversed')),
  period_month date not null,
  qualified_at timestamptz not null,
  approved_at timestamptz,
  approved_by uuid references public.profiles(id) on delete set null,
  paid_at timestamptz,
  paid_by uuid references public.profiles(id) on delete set null,
  payout_id uuid,
  reversal_note text,
  created_at timestamptz not null default now()
);
create index if not exists referral_commissions_referrer_month_idx
  on public.referral_commissions(referrer_id, period_month, status);

create table if not exists public.referral_payouts (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete restrict,
  period_month date not null,
  amount_yer numeric(12,2) not null check (amount_yer > 0),
  commission_count integer not null check (commission_count > 0),
  payment_reference text,
  note text,
  status text not null default 'paid' check (status = 'paid'),
  paid_at timestamptz not null default now(),
  paid_by uuid not null references public.profiles(id) on delete restrict,
  constraint referral_one_monthly_payout unique(referrer_id, period_month)
);

alter table public.referral_codes enable row level security;
alter table public.referral_relationships enable row level security;
alter table public.referral_commissions enable row level security;
alter table public.referral_payouts enable row level security;
revoke all on public.referral_codes, public.referral_relationships,
  public.referral_commissions, public.referral_payouts from anon, authenticated, public;
grant select on public.referral_codes to authenticated;
create policy referral_codes_owner_read on public.referral_codes
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.create_referral_code_for_profile()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_code text;
begin
  if exists(select 1 from public.referral_codes where user_id = new.id) then
    return new;
  end if;
  loop
    v_code := 'F' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 9));
    begin
      insert into public.referral_codes(user_id, code) values(new.id, v_code);
      exit;
    exception when unique_violation then
      if exists(select 1 from public.referral_codes where user_id = new.id) then
        exit;
      end if;
    end;
  end loop;
  return new;
end;
$$;

drop trigger if exists create_referral_code_after_profile_insert on public.profiles;
create trigger create_referral_code_after_profile_insert
after insert on public.profiles
for each row execute function public.create_referral_code_for_profile();

insert into public.referral_codes(user_id, code)
select p.id, 'F' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 9))
from public.profiles p
where not exists(select 1 from public.referral_codes rc where rc.user_id=p.id)
on conflict do nothing;

-- The referral is captured only once, at Auth user creation. Later metadata edits cannot change it.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer
set search_path = public
as $function$
declare
  requested_role text;
  requested_referral_code text;
  v_referrer_id uuid;
begin
  requested_role := coalesce(new.raw_user_meta_data ->> 'account_type', 'job_seeker');
  insert into public.profiles(id, role, display_name, phone_number, email)
  values (
    new.id,
    case when requested_role = 'employer' then 'employer'::public.account_role else 'job_seeker'::public.account_role end,
    coalesce(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(new.phone, ''),
    nullif(new.email, '')
  )
  on conflict (id) do nothing;

  requested_referral_code := upper(nullif(btrim(new.raw_user_meta_data ->> 'referral_code'), ''));
  if requested_referral_code is not null then
    select rc.user_id into v_referrer_id
    from public.referral_codes rc
    where rc.code = requested_referral_code
    limit 1;

    if v_referrer_id is not null and v_referrer_id <> new.id then
      insert into public.referral_relationships(referrer_id, referred_user_id, referral_code)
      values(v_referrer_id, new.id, requested_referral_code)
      on conflict (referred_user_id) do nothing;

      insert into public.notifications(user_id,title,body,kind,related_id)
      values(v_referrer_id, 'انضم شخص عبر رابط دعوتك',
        'تم تسجيل حساب جديد عبر رابطك. تُحتسب عمولة 50 ريالاً بعد أول نشر مدفوع ومؤكد لهذا الحساب.',
        'referral_signup', new.id);
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.record_first_referral_publication_commission()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_referrer_id uuid;
  v_publication_owner uuid;
  v_valid_publication boolean := false;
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

  insert into public.referral_commissions(
    referrer_id,referred_user_id,payment_transaction_id,amount_yer,
    status,period_month,qualified_at
  )
  values(
    v_referrer_id,new.payer_id,new.id,50,'pending',
    date_trunc('month',new.verified_at)::date,coalesce(new.verified_at,now())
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

drop trigger if exists referral_commission_after_verified_publication on public.payment_transactions;
create constraint trigger referral_commission_after_verified_publication
after update on public.payment_transactions
deferrable initially deferred
for each row
when (new.status = 'verified' and old.status is distinct from new.status)
execute function public.record_first_referral_publication_commission();

create or replace function public.reverse_referral_commission_on_refund()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.status='refunded' and old.status is distinct from new.status then
    update public.referral_commissions
    set status='reversed',
        reversal_note='تم استرداد عملية النشر المدفوعة',
        paid_at=null,
        paid_by=null
    where payment_transaction_id=new.id and status <> 'reversed';
  end if;
  return new;
end;
$$;
drop trigger if exists reverse_referral_commission_after_refund on public.payment_transactions;
create trigger reverse_referral_commission_after_refund
after update of status on public.payment_transactions
for each row execute function public.reverse_referral_commission_on_refund();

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
    'pending_yer',coalesce((select sum(amount_yer) from public.referral_commissions where referrer_id=v_user and status='pending'),0),
    'approved_yer',coalesce((select sum(amount_yer) from public.referral_commissions where referrer_id=v_user and status='approved'),0),
    'paid_yer',coalesce((select sum(amount_yer) from public.referral_commissions where referrer_id=v_user and status='paid'),0),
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

create or replace function public.admin_list_referral_commissions()
returns table(
  referral_id uuid, referrer_id uuid, referrer_name text, referral_code text,
  referred_user_id uuid, referred_name text, referred_role text, registered_at timestamptz,
  commission_id uuid, amount_yer numeric, commission_status text, period_month date,
  publication_type text, payment_status text, payment_verified_at timestamptz,
  paid_at timestamptz, payment_reference text
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  return query
  select rr.id,rr.referrer_id,coalesce(rp.display_name,'مستخدم'),rr.referral_code,
    rr.referred_user_id,coalesce(dp.display_name,'مستخدم'),dp.role::text,rr.created_at,
    c.id,c.amount_yer,c.status,c.period_month,
    case when pt.purpose='job_publish' then 'نشر وظيفة'
         when pt.purpose='seeker_request_publish' then 'نشر طلب باحث عن عمل'
         else null end,
    pt.status::text,pt.verified_at,c.paid_at,po.payment_reference
  from public.referral_relationships rr
  join public.profiles rp on rp.id=rr.referrer_id
  join public.profiles dp on dp.id=rr.referred_user_id
  left join public.referral_commissions c on c.referred_user_id=rr.referred_user_id
  left join public.payment_transactions pt on pt.id=c.payment_transaction_id
  left join public.referral_payouts po on po.id=c.payout_id
  order by rr.created_at desc
  limit 2000;
end;
$$;

create or replace function public.admin_approve_referral_commission(p_commission_id uuid, p_note text default null)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_owner uuid;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  update public.referral_commissions
  set status='approved',approved_at=now(),approved_by=auth.uid()
  where id=p_commission_id and status='pending'
  returning referrer_id into v_owner;
  if not found then raise exception 'العمولة غير موجودة أو ليست قيد المراجعة'; end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'referral_commission_approved','referral_commission',p_commission_id::text,
    jsonb_build_object('note',p_note,'referrer_id',v_owner));
  insert into public.notifications(user_id,title,body,kind,related_id)
  values(v_owner,'تم اعتماد عمولتك','اعتمدت الإدارة عمولة دعوة بقيمة 50 ريالاً وأصبحت ضمن المبلغ المعتمد للصرف.','referral_commission_approved',p_commission_id);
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

revoke all on function public.get_my_referral_wallet() from public, anon;
grant execute on function public.get_my_referral_wallet() to authenticated;
revoke all on function public.admin_list_referral_commissions() from public, anon;
grant execute on function public.admin_list_referral_commissions() to authenticated;
revoke all on function public.admin_approve_referral_commission(uuid,text) from public, anon;
grant execute on function public.admin_approve_referral_commission(uuid,text) to authenticated;
revoke all on function public.admin_mark_referral_month_paid(uuid,date,text,text) from public, anon;
grant execute on function public.admin_mark_referral_month_paid(uuid,date,text,text) to authenticated;
