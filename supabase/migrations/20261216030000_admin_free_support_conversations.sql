-- Separate, free administrator support conversations. They never use paid chat tables.
create table if not exists public.admin_support_conversations (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles(id) on delete restrict,
  participant_id uuid not null references public.profiles(id) on delete cascade,
  participant_role text not null check (participant_role in ('job_seeker','employer')),
  subject text not null default 'رسالة من إدارة فرصتي للعمل',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(admin_id, participant_id),
  check (admin_id <> participant_id)
);
create table if not exists public.admin_support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.admin_support_conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists admin_support_conversations_admin_idx
  on public.admin_support_conversations(admin_id, updated_at desc);
create index if not exists admin_support_conversations_participant_idx
  on public.admin_support_conversations(participant_id, updated_at desc);
create index if not exists admin_support_messages_thread_idx
  on public.admin_support_messages(conversation_id, created_at);
alter table public.admin_support_conversations enable row level security;
alter table public.admin_support_messages enable row level security;

drop policy if exists "support conversation participants read" on public.admin_support_conversations;
create policy "support conversation participants read"
on public.admin_support_conversations for select to authenticated
using (admin_id = auth.uid() or participant_id = auth.uid() or public.is_admin());

drop policy if exists "support conversation members read messages" on public.admin_support_messages;
create policy "support conversation members read messages"
on public.admin_support_messages for select to authenticated
using (exists (
  select 1 from public.admin_support_conversations c
  where c.id = conversation_id and (c.admin_id = auth.uid() or c.participant_id = auth.uid())
));

create or replace function public.guard_admin_support_message()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_thread public.admin_support_conversations%rowtype;
declare v_other uuid;
begin
  select * into v_thread from public.admin_support_conversations
  where id = new.conversation_id for update;
  if not found then raise exception 'Support conversation not found'; end if;
  if new.sender_id <> auth.uid() then raise exception 'Sender identity mismatch'; end if;
  if new.sender_id = v_thread.admin_id then
    if not public.is_admin() then raise exception 'Only an administrator can send as administrator'; end if;
    v_other := v_thread.participant_id;
  elsif new.sender_id = v_thread.participant_id then
    v_other := v_thread.admin_id;
  else
    raise exception 'Not a member of this support conversation';
  end if;
  update public.admin_support_conversations set updated_at=now() where id=v_thread.id;
  insert into public.notifications(user_id,title,body,kind,related_id)
  values(v_other,
    case when new.sender_id=v_thread.admin_id then 'رسالة من إدارة فرصتي للعمل' else 'رد جديد على رسالة إدارية' end,
    left(new.body,500),'admin_support_message',v_thread.id);
  return new;
end $$;
drop trigger if exists guard_admin_support_message_before_insert on public.admin_support_messages;
create trigger guard_admin_support_message_before_insert
before insert on public.admin_support_messages
for each row execute function public.guard_admin_support_message();

create or replace function public.admin_start_support_conversation(p_target_user_id uuid,p_message text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_admin uuid := auth.uid(); v_role text; v_thread uuid;
begin
  if v_admin is null or not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_target_user_id is null or p_target_user_id=v_admin then raise exception 'Invalid recipient'; end if;
  if char_length(btrim(coalesce(p_message,''))) not between 1 and 5000 then raise exception 'Message is required'; end if;
  select role::text into v_role from public.profiles where id=p_target_user_id and is_active=true;
  if v_role not in ('job_seeker','employer') then raise exception 'Recipient account is unavailable'; end if;
  insert into public.admin_support_conversations(admin_id,participant_id,participant_role)
  values(v_admin,p_target_user_id,v_role)
  on conflict(admin_id,participant_id) do update set updated_at=now()
  returning id into v_thread;
  insert into public.admin_support_messages(conversation_id,sender_id,body)
  values(v_thread,v_admin,btrim(p_message));
  return v_thread;
end $$;
revoke all on function public.admin_start_support_conversation(uuid,text) from public,anon;
grant execute on function public.admin_start_support_conversation(uuid,text) to authenticated;

drop policy if exists "support members send messages" on public.admin_support_messages;
create policy "support members send messages"
on public.admin_support_messages for insert to authenticated
with check (
 sender_id=auth.uid() and exists (
   select 1 from public.admin_support_conversations c
   where c.id=conversation_id and (c.admin_id=auth.uid() or c.participant_id=auth.uid())
 )
);
drop policy if exists "support recipients mark messages read" on public.admin_support_messages;
create policy "support recipients mark messages read"
on public.admin_support_messages for update to authenticated
using (exists (
 select 1 from public.admin_support_conversations c
 where c.id=conversation_id and (c.admin_id=auth.uid() or c.participant_id=auth.uid())
))
with check (read_at is not null and sender_id <> auth.uid());
