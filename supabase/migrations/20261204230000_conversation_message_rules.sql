-- Enforce the configured per-message word limit and notify the other participant.
create or replace function public.enforce_conversation_message_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer;
  v_is_open boolean;
  v_word_count integer;
begin
  select word_limit, is_open into v_limit, v_is_open
  from public.conversations
  where id = new.conversation_id
  for update;

  if not found or not v_is_open then
    raise exception 'This conversation is not open';
  end if;

  if not exists (
    select 1 from public.conversation_members
    where conversation_id = new.conversation_id and user_id = new.sender_id
  ) then
    raise exception 'Sender is not a member of this conversation';
  end if;

  v_word_count := cardinality(regexp_split_to_array(btrim(new.body), E'\\s+'));
  if v_word_count > v_limit then
    raise exception 'Message exceeds the % word limit', v_limit;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_conversation_message_rules_before_insert on public.messages;
create trigger enforce_conversation_message_rules_before_insert
  before insert on public.messages
  for each row execute function public.enforce_conversation_message_rules();

create or replace function public.notify_conversation_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications(user_id, title, body, kind, related_id)
  select cm.user_id,
         'رسالة جديدة',
         'لديك رسالة جديدة في محادثة العمل.',
         'chat_message',
         new.conversation_id
  from public.conversation_members cm
  where cm.conversation_id = new.conversation_id
    and cm.user_id <> new.sender_id;

  return new;
end;
$$;

drop trigger if exists notify_conversation_message_after_insert on public.messages;
create trigger notify_conversation_message_after_insert
  after insert on public.messages
  for each row execute function public.notify_conversation_message();

