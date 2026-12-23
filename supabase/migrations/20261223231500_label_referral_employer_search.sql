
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
         when pt.purpose='employer_search' then 'بحث مدفوع عن موظفين'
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
revoke all on function public.admin_list_referral_commissions() from public, anon;
grant execute on function public.admin_list_referral_commissions() to authenticated;
