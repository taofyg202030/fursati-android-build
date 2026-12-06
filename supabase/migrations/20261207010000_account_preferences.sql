-- Per-user privacy and notification preferences. Applied separately by an authorized operator.
create table if not exists public.account_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  privacy_settings jsonb not null default '{"hide_profile_from_directory":false,"show_online_status":false,"read_receipts":true,"allow_contact_requests":true}'::jsonb,
  notification_settings jsonb not null default '{"applications":true,"application_updates":true,"messages":true,"contact_requests":true,"payments":true,"verification":true,"marketing":false,"email":false}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint account_preferences_privacy_object check (jsonb_typeof(privacy_settings) = 'object'),
  constraint account_preferences_notifications_object check (jsonb_typeof(notification_settings) = 'object')
);

alter table public.account_preferences enable row level security;
revoke all on public.account_preferences from anon;
grant select, insert, update on public.account_preferences to authenticated;

drop policy if exists "Users read own account preferences" on public.account_preferences;
create policy "Users read own account preferences"
  on public.account_preferences for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users insert own account preferences" on public.account_preferences;
create policy "Users insert own account preferences"
  on public.account_preferences for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users update own account preferences" on public.account_preferences;
create policy "Users update own account preferences"
  on public.account_preferences for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists account_preferences_updated_at_idx
  on public.account_preferences (updated_at desc);
