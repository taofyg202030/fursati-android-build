-- First seeker work request is free; every additional request costs 200 YER.
-- Preserve all existing payment records and allow only new, subsequent requests to be charged.

create or replace function public.reject_nonbillable_publication_payment_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.purpose = 'registration' then
    raise exception 'Account registration is free. No registration payment is accepted.';
  end if;
  if new.purpose = 'seeker_request_publish' then
    if new.amount_yer <> 200 or new.seeker_request_id is null
       or not exists (
         select 1
         from public.job_seeker_requests r
         where r.id = new.seeker_request_id
           and r.user_id = new.payer_id
           and r.status = 'draft'
       )
       or not exists (
         select 1
         from public.job_seeker_requests r
         where r.user_id = new.payer_id
           and r.status = 'published'
       ) then
      raise exception 'Additional seeker requests require a 200 YER payment; the first request is free.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.publish_my_seeker_request_free(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $func$
declare
  v_published_id uuid;
  v_published_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'job_seeker'
  ) then
    raise exception 'Only job seekers can publish a work request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  select count(*) into v_published_count
  from public.job_seeker_requests
  where user_id = auth.uid() and status = 'published';

  if v_published_count > 0 then
    raise exception 'ADDITIONAL_REQUEST_REQUIRES_PAYMENT';
  end if;

  update public.job_seeker_requests
  set status = 'published', published_at = now(), updated_at = now()
  where id = p_request_id
    and user_id = auth.uid()
    and status = 'draft'
  returning id into v_published_id;

  if v_published_id is null then
    raise exception 'Draft not found or it is no longer publishable';
  end if;
  return v_published_id;
end;
$func$;

revoke all on function public.publish_my_seeker_request_free(uuid) from public, anon;
grant execute on function public.publish_my_seeker_request_free(uuid) to authenticated;
