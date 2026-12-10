-- Referral rewards: immutable first-touch attribution and one-time commissions.
-- 10 YER for each trusted verified 200 YER job/work-request publication payment.
-- Reversal requires a trusted server-side reconciliation to set payment status = 'refunded'.
-- This migration does not assume or implement an Esaalat refund webhook/event.
-- Existing application data is preserved.

create table if not exists public.referral_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  referral_code text not null unique,
  referred_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint referral_accounts_no_self_referral check (referred_by is null or referred_by <> user_id)
);

create index if not exists referral_accounts_referred_by_idx
  on public.referral_accounts(referred_by) where referred_by is not null;

create table if not exists public.referral_commissions (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete restrict,
  referred_user_id uuid not null references public.profiles(id) on delete restrict,
  payment_transaction_id uuid not null unique references public.payment_transactions(id) on delete restrict,
  payment_purpose text not null check (payment_purpose in ('job_publish','seeker_request_publish')),
  payment_amount_yer numeric(12,2) not null check (payment_amount_yer = 200),
  commission_amount_yer numeric(12,2) not null default 10 check (commission_amount_yer = 10),
  status text not null default 'earned' check (status in ('earned','reversed')),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  constraint referral_commissions_no_self check (referrer_id <> referred_user_id)
);

create index if not exists referral_commissions_referrer_created_idx
  on public.referral_commissions(referrer_id, created_at desc);

alter table public.referral_accounts enable row level security;
alter table public.referral_commissions enable row level security;

drop policy if exists "users view own referral account" on public.referral_accounts;
create policy "users view own referral account"
  on public.referral_accounts for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists "referrers view own commissions" on public.referral_commissions;
create policy "referrers view own commissions"
  on public.referral_commissions for select to authenticated
  using (referrer_id = (select auth.uid()) or public.is_admin());

grant select on public.referral_accounts to authenticated;
grant select on public.referral_commissions to authenticated;


-- Return only the authenticated user's invite count; never expose invited user IDs.
create or replace function public.get_my_referral_invite_count()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::bigint
  from public.referral_accounts ra
  where auth.uid() is not null
    and ra.referred_by = auth.uid();
$$;

revoke all on function public.get_my_referral_invite_count() from public, anon;
grant execute on function public.get_my_referral_invite_count() to authenticated;


-- Provision stable invite codes for all existing accounts without changing profile data.
insert into public.referral_accounts(user_id, referral_code)
select p.id, upper(replace(gen_random_uuid()::text, '-', ''))
from public.profiles p
on conflict (user_id) do nothing;

-- Capture the first valid invitation once, at account creation.
create or replace function public.capture_new_user_referral()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  supplied_code text;
  inviter_id uuid;
  generated_code text;
begin
  supplied_code := upper(trim(coalesce(new.raw_user_meta_data ->> 'referral_code', '')));
  if supplied_code <> '' and length(supplied_code) <= 32 then
    select user_id into inviter_id
    from public.referral_accounts
    where referral_code = supplied_code
      and user_id <> new.id
    limit 1;
  end if;

  generated_code := upper(replace(gen_random_uuid()::text, '-', ''));
  insert into public.referral_accounts(user_id, referral_code, referred_by)
  values (new.id, generated_code, inviter_id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

-- The existing on_auth_user_created_fursati trigger creates public.profiles first.
-- PostgreSQL orders same-event triggers by name; keep this name after that profile trigger.
drop trigger if exists on_auth_user_referral_created on auth.users;
create trigger on_auth_user_referral_created
  after insert on auth.users
  for each row execute procedure public.capture_new_user_referral();

-- Award exactly once, only after a trusted payment transition to verified.
create or replace function public.award_referral_commission_on_verified_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  inviter_id uuid;
begin
  if new.status = 'verified'
     and old.status is distinct from 'verified'
     and new.amount_yer = 200
     and new.purpose in ('job_publish','seeker_request_publish') then

    select referred_by into inviter_id
    from public.referral_accounts
    where user_id = new.payer_id;

    if inviter_id is not null and inviter_id <> new.payer_id then
      insert into public.referral_commissions(
        referrer_id, referred_user_id, payment_transaction_id,
        payment_purpose, payment_amount_yer, commission_amount_yer
      )
      values (
        inviter_id, new.payer_id, new.id,
        new.purpose, new.amount_yer, 10
      )
      on conflict (payment_transaction_id) do nothing;
    end if;
  end if;

  -- Reverse only after a trusted backend/admin reconciliation changes the payment status to refunded.
  -- Esaalat's documented payment.verified webhook is not treated as a refund notification.
  if new.status = 'refunded' and old.status is distinct from 'refunded' then
    update public.referral_commissions
    set status = 'reversed', reversed_at = now()
    where payment_transaction_id = new.id and status = 'earned';
  end if;

  return new;
end;
$$;

drop trigger if exists award_referral_commission_after_payment on public.payment_transactions;
create trigger award_referral_commission_after_payment
  after update of status on public.payment_transactions
  for each row execute procedure public.award_referral_commission_on_verified_payment();

-- Attribution is first-touch: neither users nor privileged application code may rewrite it.
create or replace function public.prevent_referral_account_rewrite()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Referral account attribution and invite code are immutable';
end;
$$;

drop trigger if exists referral_accounts_immutable on public.referral_accounts;
create trigger referral_accounts_immutable
  before update on public.referral_accounts
  for each row execute function public.prevent_referral_account_rewrite();

-- Commission facts cannot be edited; the only permitted mutation is earned -> reversed.
alter table public.referral_commissions
  drop constraint if exists referral_commissions_reversal_consistency;
alter table public.referral_commissions
  add constraint referral_commissions_reversal_consistency
  check (
    (status = 'earned' and reversed_at is null)
    or (status = 'reversed' and reversed_at is not null)
  );

create or replace function public.protect_referral_commission()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.referrer_id is distinct from old.referrer_id
     or new.referred_user_id is distinct from old.referred_user_id
     or new.payment_transaction_id is distinct from old.payment_transaction_id
     or new.payment_purpose is distinct from old.payment_purpose
     or new.payment_amount_yer is distinct from old.payment_amount_yer
     or new.commission_amount_yer is distinct from old.commission_amount_yer
     or new.created_at is distinct from old.created_at
     or old.status <> 'earned'
     or new.status <> 'reversed'
     or new.reversed_at is null
     or not exists (
       select 1
       from public.payment_transactions pt
       where pt.id = old.payment_transaction_id
         and pt.status = 'refunded'
     ) then
    raise exception 'Referral commission facts are immutable; only earned commissions for refunded payments may be reversed';
  end if;
  new.reversed_at := now();
  return new;
end;
$$;

drop trigger if exists referral_commissions_immutable on public.referral_commissions;
create trigger referral_commissions_immutable
  before update on public.referral_commissions
  for each row execute function public.protect_referral_commission();

-- These SECURITY DEFINER routines are trigger-only, never callable as public RPC endpoints.
revoke all on function public.capture_new_user_referral() from public, anon, authenticated;
revoke all on function public.award_referral_commission_on_verified_payment() from public, anon, authenticated;
revoke all on function public.prevent_referral_account_rewrite() from public, anon, authenticated;
revoke all on function public.protect_referral_commission() from public, anon, authenticated;

comment on table public.referral_accounts is
  'One immutable first-touch referral attribution and unique invitation code per account. Profile deletion is restricted while referral attribution or commission records reference that profile; deactivate the profile instead of deleting referral history.';
comment on table public.referral_commissions is
  'One 10 YER commission per trusted verified 200 YER job/work-request publication payment; refunded payments reverse the commission.';
