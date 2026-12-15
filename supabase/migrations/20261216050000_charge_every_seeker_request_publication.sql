-- All new seeker work-request publications are charged 200 YER.
-- Keep existing historical payment rows intact. Registration remains free.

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
         select 1 from public.job_seeker_requests r
         where r.id = new.seeker_request_id
           and r.user_id = new.payer_id
           and r.status = 'draft'
       ) then
      raise exception 'Each new seeker work-request publication requires a 200 YER payment for its owned draft.';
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
as $$
begin
  raise exception 'PAID_PUBLICATION_REQUIRED: each new seeker work-request publication costs 200 YER.';
end;
$$;

revoke all on function public.publish_my_seeker_request_free(uuid) from public, anon, authenticated;
