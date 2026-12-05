-- Enforce the 1000-word limit across the entire conversation, not per message.
-- The conversation row lock serializes concurrent sends for the same conversation.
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
  v_new_word_count integer := 0;
begin
  select word_limit, is_open
    into v_limit, v_is_open
  from public.conversations
  where id = new.conversation_id
  for update;

  if not found or not v_is_open then
    raise exception 'This conversation is not open';
  end if;

  if not exists (
    select 1
    from public.conversation_members
    where conversation_id = new.conversation_id
      and user_id = new.sender_id
  ) then
    raise exception 'Sender is not a member of this conversation';
  end if;

  -- Image/audio placeholder bodies do not consume the text conversation quota.
  if new.message_type = 'text' then
    v_new_word_count := cardinality(regexp_split_to_array(btrim(new.body), E'\\s+'));
  end if;

  select coalesce(
    sum(cardinality(regexp_split_to_array(btrim(m.body), E'\\s+'))),
    0
  )::integer
    into v_word_count
  from public.messages m
  where m.conversation_id = new.conversation_id
    and m.message_type = 'text'
    and btrim(m.body) <> '';

  if v_word_count + v_new_word_count > v_limit then
    raise exception 'Conversation exceeds the total % word limit', v_limit;
  end if;

  return new;
end;
$$;

-- Permit cleanup only for the uploader's own unlinked chat-media objects.
-- Once a message references an object, clients cannot delete that media.
drop policy if exists "senders delete unlinked chat media" on storage.objects;
create policy "senders delete unlinked chat media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'chat-media'
    and cardinality(string_to_array(name, '/')) = 3
    and split_part(name, '/', 2) = auth.uid()::text
    and not exists (
      select 1
      from public.messages m
      where m.media_path = name
    )
  );
