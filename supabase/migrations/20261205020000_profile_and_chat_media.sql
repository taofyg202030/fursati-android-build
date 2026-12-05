-- Profile avatars and private chat media (images + voice notes).
-- Apply after the existing conversation and registration/payment migrations.

alter table public.messages
  add column if not exists message_type text not null default 'text',
  add column if not exists media_path text,
  add column if not exists media_mime_type text,
  add column if not exists media_size_bytes bigint;

DO $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_message_type_allowed'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages add constraint messages_message_type_allowed
      check (message_type in ('text', 'image', 'audio'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_media_shape_valid'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages add constraint messages_media_shape_valid check (
      (
        message_type = 'text'
        and media_path is null
        and media_mime_type is null
        and media_size_bytes is null
      )
      or
      (
        message_type = 'image'
        and media_path is not null
        and media_mime_type is not null
        and media_size_bytes is not null
        and media_mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
        and media_size_bytes between 1 and 15728640
      )
      or
      (
        message_type = 'audio'
        and media_path is not null
        and media_mime_type is not null
        and media_size_bytes is not null
        and media_mime_type in (
          'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg',
          'audio/aac', 'audio/wav'
        )
        and media_size_bytes between 1 and 15728640
      )
    );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_media_size_valid'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages add constraint messages_media_size_valid
      check (media_size_bytes is null or media_size_bytes between 1 and 15728640);
  end if;
end;
$$;

-- A media object must use exactly: conversation_id/sender_id/filename.
-- Validate inserts and changes to the message's media identity.
create or replace function public.validate_message_media_path()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_parts text[];
begin
  if new.message_type in ('image', 'audio') then
    if new.media_path is null then
      raise exception 'Media path is required for image and audio messages';
    end if;

    v_parts := string_to_array(new.media_path, '/');

    if cardinality(v_parts) <> 3
       or v_parts[1] <> new.conversation_id::text
       or v_parts[2] <> new.sender_id::text
       or coalesce(v_parts[3], '') in ('', '.', '..')
       or position(chr(92) in v_parts[3]) > 0 then
      raise exception 'Media path must belong to the sender and conversation';
    end if;
  elsif new.message_type = 'text' then
    if new.media_path is not null
       or new.media_mime_type is not null
       or new.media_size_bytes is not null then
      raise exception 'Text messages cannot contain media metadata';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists validate_message_media_path_before_insert on public.messages;
drop trigger if exists validate_message_media_path_before_write on public.messages;
create trigger validate_message_media_path_before_write
  before insert or update of message_type, media_path, media_mime_type, media_size_bytes,
    conversation_id, sender_id
  on public.messages
  for each row execute function public.validate_message_media_path();

-- Avatars are intentionally public because they appear in public profile cards
-- and conversation headers. Each user may write only inside their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 5242880,
        array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "profile avatars are publicly readable" on storage.objects;
create policy "profile avatars are publicly readable"
  on storage.objects for select
  using (bucket_id = 'profile-avatars');

drop policy if exists "users upload own profile avatar" on storage.objects;
create policy "users upload own profile avatar"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "users update own profile avatar" on storage.objects;
create policy "users update own profile avatar"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "users delete own profile avatar" on storage.objects;
create policy "users delete own profile avatar"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Chat media is private. Members can read media in their conversations only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 15728640,
        array['image/jpeg','image/png','image/webp','image/gif',
              'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/aac','audio/wav'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "conversation members read private chat media" on storage.objects;
create policy "conversation members read private chat media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'chat-media'
    and cardinality(string_to_array(name, '/')) = 3
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id::text = split_part(name, '/', 1)
        and cm.user_id = auth.uid()
    )
  );

drop policy if exists "participants upload media to open paid conversations" on storage.objects;
create policy "participants upload media to open paid conversations"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chat-media'
    and cardinality(string_to_array(name, '/')) = 3
    and split_part(name, '/', 2) = auth.uid()::text
    and coalesce(split_part(name, '/', 3), '') not in ('', '.', '..')
    and exists (
      select 1
      from public.conversations c
      join public.conversation_members cm on cm.conversation_id = c.id
      join public.contact_unlocks cu on cu.id = c.contact_unlock_id
      where c.id::text = split_part(name, '/', 1)
        and c.is_open = true
        and cm.user_id = auth.uid()
        and cu.requester_paid = true
        and cu.target_paid = true
        and cu.requester_approved = true
        and cu.target_approved = true
        and cu.status = 'available'
    )
  );

-- No client-side updates or deletes: message media remains immutable after sending.

-- Return only the other participant's chat identity to an authenticated member.
-- This avoids exposing hidden profile names through the general public directory view.
create or replace function public.get_conversation_participant_profiles(p_conversation_ids uuid[])
returns table (
  conversation_id uuid,
  user_id uuid,
  display_name text,
  avatar_url text
)
language sql
stable
security definer
set search_path = public
as $$
  select cm.conversation_id, p.id, p.display_name, p.avatar_url
  from public.conversation_members mine
  join public.conversation_members cm
    on cm.conversation_id = mine.conversation_id
   and cm.user_id <> auth.uid()
  join public.profiles p on p.id = cm.user_id
  where mine.user_id = auth.uid()
    and mine.conversation_id = any(coalesce(p_conversation_ids, array[]::uuid[]));
$$;

revoke all on function public.get_conversation_participant_profiles(uuid[]) from public, anon;
grant execute on function public.get_conversation_participant_profiles(uuid[]) to authenticated;
