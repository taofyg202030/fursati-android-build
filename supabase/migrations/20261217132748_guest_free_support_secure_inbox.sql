
create table if not exists public.guest_support_conversations (
  id uuid primary key default gen_random_uuid(),
  guest_name text not null check (char_length(btrim(guest_name)) between 2 and 80),
  session_token_hash text not null unique check (session_token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_guest_message_at timestamptz not null default now(),
  admin_last_read_at timestamptz,
  guest_last_read_at timestamptz
);

create table if not exists public.guest_support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.guest_support_conversations(id) on delete cascade,
  sender_type text not null check (sender_type in ('guest','admin')),
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create table if not exists public.guest_support_rate_limits (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0)
);

create index if not exists guest_support_messages_conversation_created_idx
  on public.guest_support_messages(conversation_id, created_at);

create index if not exists guest_support_conversations_updated_idx
  on public.guest_support_conversations(updated_at desc);

alter table public.guest_support_conversations enable row level security;
alter table public.guest_support_conversations force row level security;
alter table public.guest_support_messages enable row level security;
alter table public.guest_support_messages force row level security;
alter table public.guest_support_rate_limits enable row level security;
alter table public.guest_support_rate_limits force row level security;

revoke all on public.guest_support_conversations, public.guest_support_messages, public.guest_support_rate_limits from public, anon, authenticated;
grant all on public.guest_support_conversations, public.guest_support_messages, public.guest_support_rate_limits to service_role;

create or replace function public.guest_support_consume_rate_limit(
  p_ip_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  allowed boolean;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$'
     or p_limit < 1 or p_window_seconds < 1 then
    return false;
  end if;

  insert into public.guest_support_rate_limits(ip_hash, window_started_at, request_count)
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
    set window_started_at = case
          when public.guest_support_rate_limits.window_started_at
               + make_interval(secs => p_window_seconds) <= now()
          then now()
          else public.guest_support_rate_limits.window_started_at
        end,
        request_count = case
          when public.guest_support_rate_limits.window_started_at
               + make_interval(secs => p_window_seconds) <= now()
          then 1
          else public.guest_support_rate_limits.request_count + 1
        end
  returning request_count <= p_limit into allowed;

  return coalesce(allowed, false);
end;
$$;

revoke all on function public.guest_support_consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.guest_support_consume_rate_limit(text, integer, integer) to service_role;
