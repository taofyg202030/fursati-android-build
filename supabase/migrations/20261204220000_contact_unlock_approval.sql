-- Participant approval for contact unlocks. The RPC never exposes contact data;
-- it only records each participant's consent and opens the conversation after all gates pass.
create or replace function public.approve_contact_unlock(p_unlock_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_unlock public.contact_unlocks%rowtype;
  v_conversation_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into v_unlock
  from public.contact_unlocks
  where id = p_unlock_id
  for update;

  if not found then
    raise exception 'Contact request not found';
  end if;

  if v_user_id not in (v_unlock.requester_id, v_unlock.target_user_id) then
    raise exception 'Only participants may approve this request';
  end if;

  if v_unlock.status = 'revoked' then
    raise exception 'This contact request is revoked';
  end if;

  if v_user_id = v_unlock.requester_id then
    update public.contact_unlocks
      set requester_approved = true, updated_at = now()
      where id = p_unlock_id;
  else
    update public.contact_unlocks
      set target_approved = true, updated_at = now()
      where id = p_unlock_id;
  end if;

  select * into v_unlock
  from public.contact_unlocks
  where id = p_unlock_id
  for update;

  if v_unlock.requester_paid and v_unlock.target_paid
     and v_unlock.requester_approved and v_unlock.target_approved then
    insert into public.conversations(contact_unlock_id, word_limit, is_open)
      values (p_unlock_id, 1000, true)
      on conflict (contact_unlock_id) do update set is_open = true
      returning id into v_conversation_id;

    if v_conversation_id is null then
      select id into v_conversation_id from public.conversations
      where contact_unlock_id = p_unlock_id;
    end if;

    insert into public.conversation_members(conversation_id, user_id)
      values (v_conversation_id, v_unlock.requester_id),
             (v_conversation_id, v_unlock.target_user_id)
      on conflict (conversation_id, user_id) do nothing;

    update public.contact_unlocks
      set status = 'available', updated_at = now()
      where id = p_unlock_id;
  end if;

  return true;
end;
$$;

revoke all on function public.approve_contact_unlock(uuid) from public, anon;
grant execute on function public.approve_contact_unlock(uuid) to authenticated;


-- Only the employer that owns a job may request contact with a candidate
-- who has an accepted application for that exact job.
create or replace function public.validate_contact_unlock_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.jobs j
    join public.profiles p on p.id = j.employer_id and p.role = 'employer'
    join public.applications a
      on a.job_id = j.id
     and a.applicant_id = new.target_user_id
     and a.status = 'accepted'
    where j.id = new.related_job_id
      and j.employer_id = new.requester_id
      and j.status = 'published'
  ) then
    raise exception 'Only the job owner may request an accepted applicant for that job';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_contact_unlock_request_before_insert on public.contact_unlocks;
create trigger validate_contact_unlock_request_before_insert
  before insert on public.contact_unlocks
  for each row execute function public.validate_contact_unlock_request();

