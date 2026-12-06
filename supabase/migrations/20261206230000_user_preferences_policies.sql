-- Per-user preferences. Safe to apply when the table already exists.
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  privacy_settings jsonb not null default '{"hide_name":false,"show_read_status":true}'::jsonb,
  notification_settings jsonb not null default '{"messages":true,"applications":true,"payments":true,"email":false}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_preferences
  add column if not exists privacy_settings jsonb not null default '{"hide_name":false,"show_read_status":true}'::jsonb,
  add column if not exists notification_settings jsonb not null default '{"messages":true,"applications":true,"payments":true,"email":false}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

alter table public.user_preferences enable row level security;

drop policy if exists "users read own preferences" on public.user_preferences;
create policy "users read own preferences"
  on public.user_preferences for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "users insert own preferences" on public.user_preferences;
create policy "users insert own preferences"
  on public.user_preferences for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "users update own preferences" on public.user_preferences;
create policy "users update own preferences"
  on public.user_preferences for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

grant select, insert, update on public.user_preferences to authenticated;
