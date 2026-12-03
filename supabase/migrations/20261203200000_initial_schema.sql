-- Fursati Al Amal: initial production-oriented schema for Supabase/PostgreSQL.
-- Apply only to a NEW Supabase project after reviewing the policies. No credentials belong in Git.

create extension if not exists pgcrypto;

do $$ begin
  create type public.account_role as enum ('job_seeker', 'employer', 'admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.job_status as enum ('draft', 'published', 'paused', 'closed', 'rejected');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.application_status as enum ('submitted', 'reviewing', 'shortlisted', 'accepted', 'rejected', 'withdrawn');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.payment_status as enum ('pending', 'under_review', 'verified', 'failed', 'refunded');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.employer_verification_status as enum ('not_submitted', 'pending', 'verified', 'rejected');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.account_role not null default 'job_seeker',
  display_name text not null default '',
  phone_number text,
  email text,
  city text,
  avatar_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_length check (char_length(display_name) <= 120)
);

create unique index if not exists profiles_phone_unique
  on public.profiles(phone_number) where phone_number is not null and phone_number <> '';

create table if not exists public.job_seeker_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  profession text,
  age smallint check (age is null or age between 15 and 100),
  experience_years numeric(4,1) check (experience_years is null or experience_years between 0 and 80),
  previous_work text,
  work_shift text[] not null default '{}',
  employment_type text[] not null default '{}',
  skills text[] not null default '{}',
  bio text,
  hide_name boolean not null default false,
  profession_fields jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.employer_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  organization_name text not null default '',
  organization_type text,
  description text,
  verification_status public.employer_verification_status not null default 'not_submitted',
  verification_notes text,
  identity_document_path text,
  work_card_path text,
  commercial_register_path text,
  submitted_at timestamptz,
  verified_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.job_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null,
  parent_id uuid references public.job_categories(id) on delete set null,
  profession_fields jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  employer_id uuid not null references public.profiles(id) on delete restrict,
  category_id uuid references public.job_categories(id) on delete set null,
  title text not null,
  description text not null,
  city text not null,
  district text,
  workplace_address text,
  employment_type text not null,
  work_shift text,
  salary_min numeric(12,2),
  salary_max numeric(12,2),
  salary_currency text not null default 'YER',
  experience_min numeric(4,1),
  requirements text[] not null default '{}',
  profession_fields jsonb not null default '{}'::jsonb,
  status public.job_status not null default 'draft',
  published_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jobs_salary_range check (salary_min is null or salary_max is null or salary_min <= salary_max)
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  applicant_id uuid not null references public.profiles(id) on delete cascade,
  cover_message text,
  status public.application_status not null default 'submitted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(job_id, applicant_id)
);

create table if not exists public.saved_jobs (
  user_id uuid not null references public.profiles(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id, job_id)
);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  payer_id uuid not null references public.profiles(id) on delete restrict,
  purpose text not null check (purpose in ('registration', 'contact_unlock')),
  amount_yer numeric(12,2) not null check (amount_yer > 0),
  provider text not null check (provider in ('jeeb', 'alkuraimi', 'jawali', 'one_cash', 'floosak', 'manual')),
  provider_reference text,
  receipt_path text,
  status public.payment_status not null default 'pending',
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists payment_provider_reference_unique
  on public.payment_transactions(provider, provider_reference)
  where provider_reference is not null and provider_reference <> '';

create table if not exists public.contact_unlocks (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  related_job_id uuid references public.jobs(id) on delete set null,
  requester_paid boolean not null default false,
  target_paid boolean not null default false,
  requester_approved boolean not null default false,
  target_approved boolean not null default false,
  status text not null default 'locked' check (status in ('locked', 'available', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contact_unlock_distinct_users check (requester_id <> target_user_id),
  unique(requester_id, target_user_id, related_job_id)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  contact_unlock_id uuid not null unique references public.contact_unlocks(id) on delete restrict,
  word_limit integer not null default 1000 check (word_limit between 1 and 10000),
  is_open boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key(conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 10000),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  kind text not null,
  related_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_user_id uuid references public.profiles(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  reason text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists jobs_status_city_idx on public.jobs(status, city, published_at desc);
create index if not exists jobs_category_idx on public.jobs(category_id, status);
create index if not exists applications_applicant_idx on public.applications(applicant_id, created_at desc);
create index if not exists applications_job_idx on public.applications(job_id, created_at desc);
create index if not exists messages_conversation_idx on public.messages(conversation_id, created_at);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active = true
  );
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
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
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_fursati on auth.users;
create trigger on_auth_user_created_fursati
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

alter table public.profiles enable row level security;
alter table public.job_seeker_profiles enable row level security;
alter table public.employer_profiles enable row level security;
alter table public.job_categories enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;
alter table public.saved_jobs enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.contact_unlocks enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.audit_logs enable row level security;

create policy "profiles are visible to authenticated users"
  on public.profiles for select to authenticated
  using (is_active = true or id = auth.uid() or public.is_admin());
create policy "users create own profile"
  on public.profiles for insert to authenticated
  with check (id = auth.uid() and role in ('job_seeker', 'employer'));
create policy "users update own profile"
  on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

create policy "seekers manage own professional profile"
  on public.job_seeker_profiles for all to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy "employers read own verification profile"
  on public.employer_profiles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "employers submit own verification profile"
  on public.employer_profiles for insert to authenticated
  with check (user_id = auth.uid());
create policy "employers update own unverified profile"
  on public.employer_profiles for update to authenticated
  using (user_id = auth.uid() and verification_status in ('not_submitted', 'rejected') or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy "active categories are public"
  on public.job_categories for select
  using (is_active = true or public.is_admin());
create policy "admins manage categories"
  on public.job_categories for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "published jobs are public; owners and admins see own drafts"
  on public.jobs for select
  using (status = 'published' or employer_id = auth.uid() or public.is_admin());
create policy "verified employers create jobs"
  on public.jobs for insert to authenticated
  with check (
    employer_id = auth.uid()
    and exists (select 1 from public.employer_profiles ep where ep.user_id = auth.uid() and ep.verification_status = 'verified')
  );
create policy "employers update own jobs"
  on public.jobs for update to authenticated
  using (employer_id = auth.uid() or public.is_admin())
  with check (employer_id = auth.uid() or public.is_admin());
create policy "admins delete jobs"
  on public.jobs for delete to authenticated using (public.is_admin());

create policy "applicants and job owners can view applications"
  on public.applications for select to authenticated
  using (
    applicant_id = auth.uid()
    or exists (select 1 from public.jobs j where j.id = job_id and j.employer_id = auth.uid())
    or public.is_admin()
  );
create policy "seekers apply to published jobs"
  on public.applications for insert to authenticated
  with check (
    applicant_id = auth.uid()
    and exists (select 1 from public.jobs j where j.id = job_id and j.status = 'published')
  );
create policy "applicants withdraw own applications"
  on public.applications for update to authenticated
  using (applicant_id = auth.uid() or exists (select 1 from public.jobs j where j.id = job_id and j.employer_id = auth.uid()) or public.is_admin())
  with check (applicant_id = auth.uid() or exists (select 1 from public.jobs j where j.id = job_id and j.employer_id = auth.uid()) or public.is_admin());

create policy "users manage saved jobs"
  on public.saved_jobs for all to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy "users view own payments"
  on public.payment_transactions for select to authenticated
  using (payer_id = auth.uid() or public.is_admin());
create policy "users create pending own payments"
  on public.payment_transactions for insert to authenticated
  with check (payer_id = auth.uid() and status = 'pending' and verified_by is null and verified_at is null);
create policy "admins manage payments"
  on public.payment_transactions for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "participants view contact unlocks"
  on public.contact_unlocks for select to authenticated
  using (requester_id = auth.uid() or target_user_id = auth.uid() or public.is_admin());
create policy "requesters create contact unlocks"
  on public.contact_unlocks for insert to authenticated
  with check (requester_id = auth.uid() and status = 'locked');
create policy "participants update approval only via trusted backend"
  on public.contact_unlocks for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "conversation participants view conversations"
  on public.conversations for select to authenticated
  using (exists (select 1 from public.conversation_members cm where cm.conversation_id = id and cm.user_id = auth.uid()) or public.is_admin());
create policy "admins manage conversations"
  on public.conversations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "members view membership"
  on public.conversation_members for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "admins manage membership"
  on public.conversation_members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "conversation members read messages"
  on public.messages for select to authenticated
  using (exists (select 1 from public.conversation_members cm where cm.conversation_id = conversation_id and cm.user_id = auth.uid()) or public.is_admin());
create policy "open conversation members send messages"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversations c
      join public.conversation_members cm on cm.conversation_id = c.id
      where c.id = conversation_id and c.is_open = true and cm.user_id = auth.uid()
    )
  );

create policy "users view own notifications"
  on public.notifications for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "users mark own notifications read"
  on public.notifications for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
create policy "users submit reports"
  on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());
create policy "reporters and admins view reports"
  on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());
create policy "admins manage reports"
  on public.reports for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "admins view audit logs"
  on public.audit_logs for select to authenticated using (public.is_admin());

-- Important operational notes:
-- 1) Assign the first admin manually using a trusted SQL session; never from the client.
-- 2) Payment verification, contact-unlock state changes, and conversation creation must run
--    in a trusted Edge Function/server using the service role key (never in the Android app).
-- 3) Configure email/SMS OTP providers and storage bucket policies before enabling registration.
-- 4) Do not store raw identity documents in a public bucket.
