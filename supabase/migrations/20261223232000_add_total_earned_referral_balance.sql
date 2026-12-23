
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
revoke all on function public.get_my_referral_wallet() from public, anon;
grant execute on function public.get_my_referral_wallet() to authenticated;
