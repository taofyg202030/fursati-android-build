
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
     or new.purpose not in ('job_publish','seeker_request_publish','employer_search') then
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
  elsif new.purpose = 'employer_search' and new.employer_search_session_id is not null then
    select s.employer_id into v_publication_owner
    from public.employer_search_sessions s
    where s.id=new.employer_search_session_id
      and s.employer_id=new.payer_id
      and s.status='paid'
      and s.payment_transaction_id=new.id;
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
      'استحققت عمولة 50 ريالاً عن أول عملية نشر أو بحث مدفوع ومؤكد لشخص دعوته. أُضيفت إلى رصيدك قيد المراجعة.',
      'referral_commission_pending',new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.record_first_referral_publication_commission() from public, anon, authenticated;
