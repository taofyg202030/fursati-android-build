-- Free founder support for signed-in users and visitors, isolated from paid contact chats.
create table if not exists public.founder_guest_support_conversations (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id) on delete restrict,
  guest_name text not null check (char_length(btrim(guest_name)) between 2 and 120),
  guest_token_hash text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.founder_guest_support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.founder_guest_support_conversations(id) on delete cascade,
  sender_role text not null check (sender_role in ('guest','admin')),
  sender_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists founder_guest_support_updated_idx
  on public.founder_guest_support_conversations(updated_at desc);
create index if not exists founder_guest_support_messages_idx
  on public.founder_guest_support_messages(conversation_id, created_at);
alter table public.founder_guest_support_conversations enable row level security;
alter table public.founder_guest_support_messages enable row level security;
revoke all on public.founder_guest_support_conversations, public.founder_guest_support_messages from public, anon, authenticated;

create or replace function public.guest_start_founder_support(p_guest_name text,p_guest_token text,p_message text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_thread uuid; v_admin uuid; v_hash text := md5(coalesce(p_guest_token,''));
begin
  if char_length(btrim(coalesce(p_guest_name,''))) not between 2 and 120 then raise exception 'أدخل اسمك بشكل صحيح'; end if;
  if char_length(coalesce(p_guest_token,'')) < 32 then raise exception 'رمز الجلسة غير صالح'; end if;
  if char_length(btrim(coalesce(p_message,''))) not between 1 and 5000 then raise exception 'اكتب رسالتك أولاً'; end if;
  select id into v_thread from public.founder_guest_support_conversations where guest_token_hash=v_hash;
  if v_thread is null then
    select id into v_admin from public.profiles where role::text='admin' and is_active=true limit 1;
    if v_admin is null then raise exception 'إدارة المنصة غير متاحة حالياً'; end if;
    insert into public.founder_guest_support_conversations(admin_id,guest_name,guest_token_hash)
    values(v_admin,btrim(p_guest_name),v_hash) returning id into v_thread;
  else
    update public.founder_guest_support_conversations set guest_name=btrim(p_guest_name),updated_at=now() where id=v_thread;
  end if;
  insert into public.founder_guest_support_messages(conversation_id,sender_role,body)
  values(v_thread,'guest',btrim(p_message));
  update public.founder_guest_support_conversations set updated_at=now() where id=v_thread;
  return v_thread;
end $$;

create or replace function public.guest_get_founder_support_messages(p_thread_id uuid,p_guest_token text)
returns table(id uuid,sender_role text,body text,created_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.founder_guest_support_conversations where id=p_thread_id and guest_token_hash=md5(coalesce(p_guest_token,''))) then
    raise exception 'تعذر العثور على المحادثة';
  end if;
  return query select m.id,m.sender_role,m.body,m.created_at
    from public.founder_guest_support_messages m where m.conversation_id=p_thread_id order by m.created_at;
end $$;

create or replace function public.guest_send_founder_support_message(p_thread_id uuid,p_guest_token text,p_message text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if char_length(btrim(coalesce(p_message,''))) not between 1 and 5000 then raise exception 'اكتب رسالتك أولاً'; end if;
  if not exists(select 1 from public.founder_guest_support_conversations where id=p_thread_id and guest_token_hash=md5(coalesce(p_guest_token,''))) then
    raise exception 'تعذر العثور على المحادثة';
  end if;
  insert into public.founder_guest_support_messages(conversation_id,sender_role,body)
  values(p_thread_id,'guest',btrim(p_message));
  update public.founder_guest_support_conversations set updated_at=now() where id=p_thread_id;
  return true;
end $$;

create or replace function public.admin_list_founder_guest_support()
returns table(id uuid,guest_name text,updated_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required'; end if;
  return query select c.id,c.guest_name,c.updated_at from public.founder_guest_support_conversations c
    where c.admin_id=auth.uid() order by c.updated_at desc;
end $$;

create or replace function public.admin_get_founder_guest_support_messages(p_thread_id uuid)
returns table(id uuid,sender_role text,body text,created_at timestamptz)
language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists(select 1 from public.founder_guest_support_conversations where id=p_thread_id and admin_id=auth.uid()) then
    raise exception 'Support conversation not found';
  end if;
  return query select m.id,m.sender_role,m.body,m.created_at
    from public.founder_guest_support_messages m where m.conversation_id=p_thread_id order by m.created_at;
end $$;

create or replace function public.admin_send_founder_guest_support_message(p_thread_id uuid,p_message text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Administrator access required'; end if;
  if char_length(btrim(coalesce(p_message,''))) not between 1 and 5000 then raise exception 'اكتب الرد أولاً'; end if;
  if not exists(select 1 from public.founder_guest_support_conversations where id=p_thread_id and admin_id=auth.uid()) then
    raise exception 'Support conversation not found';
  end if;
  insert into public.founder_guest_support_messages(conversation_id,sender_role,sender_id,body)
  values(p_thread_id,'admin',auth.uid(),btrim(p_message));
  update public.founder_guest_support_conversations set updated_at=now() where id=p_thread_id;
  return true;
end $$;

revoke all on function public.guest_start_founder_support(text,text,text) from public;
revoke all on function public.guest_get_founder_support_messages(uuid,text) from public;
revoke all on function public.guest_send_founder_support_message(uuid,text,text) from public;
revoke all on function public.admin_list_founder_guest_support() from public;
revoke all on function public.admin_get_founder_guest_support_messages(uuid) from public;
revoke all on function public.admin_send_founder_guest_support_message(uuid,text) from public;
grant execute on function public.guest_start_founder_support(text,text,text) to anon,authenticated;
grant execute on function public.guest_get_founder_support_messages(uuid,text) to anon,authenticated;
grant execute on function public.guest_send_founder_support_message(uuid,text,text) to anon,authenticated;
grant execute on function public.admin_list_founder_guest_support() to authenticated;
grant execute on function public.admin_get_founder_guest_support_messages(uuid) to authenticated;
grant execute on function public.admin_send_founder_guest_support_message(uuid,text) to authenticated;
