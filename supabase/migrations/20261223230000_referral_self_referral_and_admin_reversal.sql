
-- Reject direct referrals that reuse the inviter's own phone or email.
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
    join public.profiles inviter on inviter.id=rc.user_id
    where rc.code = requested_referral_code
      and rc.user_id <> new.id
      and (new.phone is null or inviter.phone_number is distinct from new.phone)
      and (new.email is null or lower(inviter.email) is distinct from lower(new.email))
    limit 1;

    if v_referrer_id is not null then
      insert into public.referral_relationships(referrer_id, referred_user_id, referral_code)
      values(v_referrer_id, new.id, requested_referral_code)
      on conflict (referred_user_id) do nothing;

      if found then
        insert into public.notifications(user_id,title,body,kind,related_id)
        values(v_referrer_id, 'انضم شخص عبر رابط دعوتك',
          'تم تسجيل حساب جديد عبر رابطك. تُحتسب عمولة 50 ريالاً بعد أول نشر مدفوع ومؤكد لهذا الحساب.',
          'referral_signup', new.id);
      end if;
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

create or replace function public.admin_reverse_referral_commission(p_commission_id uuid, p_note text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_owner uuid;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if length(btrim(coalesce(p_note,''))) < 3 then
    raise exception 'اكتب سبب استبعاد العمولة';
  end if;
  update public.referral_commissions
  set status='reversed',reversal_note=btrim(p_note)
  where id=p_commission_id and status in ('pending','approved')
  returning referrer_id into v_owner;
  if not found then raise exception 'لا يمكن استبعاد هذه العمولة؛ ربما تم صرفها أو عكسها سابقاً'; end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'referral_commission_reversed','referral_commission',p_commission_id::text,
    jsonb_build_object('note',btrim(p_note),'referrer_id',v_owner));
  insert into public.notifications(user_id,title,body,kind,related_id)
  values(v_owner,'تحديث عمولة دعوة',
    'لم يتم اعتماد إحدى عمولات الدعوة. يمكنك مراجعة تفاصيل رصيدك أو التواصل مع دعم المنصة.',
    'referral_commission_reversed',p_commission_id);
end;
$$;
revoke all on function public.admin_reverse_referral_commission(uuid,text) from public, anon;
grant execute on function public.admin_reverse_referral_commission(uuid,text) to authenticated;
