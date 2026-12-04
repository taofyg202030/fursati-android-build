-- Employer verification workflow: private documents, controlled submission and admin review.
-- Apply after the preceding payment/business guard migrations.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('employer-verification', 'employer-verification', false, 10485760,
        array['image/jpeg','image/png','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "employers upload own verification documents" on storage.objects;
create policy "employers upload own verification documents"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'employer-verification'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'employer' and p.is_active)
);

drop policy if exists "employers read own verification documents" on storage.objects;
create policy "employers read own verification documents"
on storage.objects for select to authenticated
using (
  bucket_id = 'employer-verification'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_admin()
  )
);

drop policy if exists "employers replace own verification documents" on storage.objects;
create policy "employers replace own verification documents"
on storage.objects for update to authenticated
using (bucket_id = 'employer-verification' and (storage.foldername(name))[1] = auth.uid()::text and public.is_admin() = false)
with check (bucket_id = 'employer-verification' and (storage.foldername(name))[1] = auth.uid()::text);

-- Allow only the SECURITY DEFINER workflow functions below to change review metadata.
create or replace function public.guard_employer_profile_write()
returns trigger language plpgsql security definer set search_path = public as $guard$
begin
  if coalesce(auth.role(), '') = 'service_role' or public.is_admin()
     or current_setting('app.employer_verification_workflow', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.user_id <> auth.uid() or new.verification_status <> 'not_submitted'
       or new.verification_notes is not null or new.submitted_at is not null or new.verified_at is not null then
      raise exception 'Employer verification metadata is controlled by reviewers';
    end if;
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.verification_status is distinct from old.verification_status
     or new.verification_notes is distinct from old.verification_notes or new.submitted_at is distinct from old.submitted_at
     or new.verified_at is distinct from old.verified_at then
    raise exception 'Employer verification state can only be changed by trusted reviewers';
  end if;
  return new;
end;
$guard$;

drop trigger if exists guard_employer_profile_write_before_write on public.employer_profiles;
create trigger guard_employer_profile_write_before_write
before insert or update on public.employer_profiles
for each row execute procedure public.guard_employer_profile_write();

-- Only verified employers and administrators can browse the seeker directory.
create or replace function public.is_verified_employer(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    join public.employer_profiles ep on ep.user_id = p.id
    where p.id = p_user_id and p.role = 'employer' and p.is_active
      and ep.verification_status = 'verified'
  );
$$;

create or replace view public.public_job_seekers
with (security_barrier = true)
as
  select p.id as user_id,
         case when jsp.hide_name then 'باحث عن عمل' else p.display_name end as display_name,
         p.city, p.avatar_url, jsp.profession, jsp.age, jsp.experience_years,
         jsp.work_shift, jsp.employment_type, jsp.skills, jsp.bio, jsp.profession_fields
  from public.profiles p
  join public.job_seeker_profiles jsp on jsp.user_id = p.id
  where p.is_active = true
    and (public.is_admin() or public.is_verified_employer(auth.uid()));

revoke all on public.public_job_seekers from anon;
grant select on public.public_job_seekers to authenticated;

create or replace function public.submit_employer_verification()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  employer_row public.employer_profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'employer' and is_active) then
    raise exception 'Only active employer accounts may submit verification';
  end if;

  select * into employer_row from public.employer_profiles where user_id = auth.uid() for update;
  if not found then raise exception 'Save employer information first'; end if;
  if length(trim(employer_row.organization_name)) < 2 then raise exception 'Organization name is required'; end if;
  if employer_row.identity_document_path is null or employer_row.work_card_path is null then
    raise exception 'Identity document and work card are required';
  end if;
  if employer_row.verification_status not in ('not_submitted', 'rejected') then
    raise exception 'A verification request is already pending or approved';
  end if;

  perform set_config('app.employer_verification_workflow', 'on', true);
  update public.employer_profiles
  set verification_status = 'pending', verification_notes = null,
      submitted_at = now(), verified_at = null, updated_at = now()
  where user_id = auth.uid();

  insert into public.notifications(user_id, title, body, kind, related_id)
  select id, 'طلب توثيق مؤسسة جديد', 'تم استلام طلب توثيق مؤسسة لمراجعته.', 'employer_verification', auth.uid()
  from public.profiles where role = 'admin' and is_active = true;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id)
  values (auth.uid(), 'employer_verification_submitted', 'employer_profile', auth.uid()::text);
end;
$$;

revoke all on function public.submit_employer_verification() from public;
grant execute on function public.submit_employer_verification() to authenticated;

create or replace function public.review_employer_verification(
  p_user_id uuid,
  p_decision text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_name text;
begin
  if not public.is_admin() then raise exception 'Administrator access required'; end if;
  if p_decision not in ('verified', 'rejected') then raise exception 'Invalid review decision'; end if;
  if p_decision = 'rejected' and length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'Add a clear reason when rejecting a request';
  end if;

  perform set_config('app.employer_verification_workflow', 'on', true);
  update public.employer_profiles
  set verification_status = p_decision::public.employer_verification_status,
      verification_notes = nullif(trim(p_note), ''),
      verified_at = case when p_decision = 'verified' then now() else null end,
      updated_at = now()
  where user_id = p_user_id and verification_status = 'pending';

  if not found then raise exception 'No pending verification request found'; end if;

  select display_name into target_name from public.profiles where id = p_user_id;
  insert into public.notifications(user_id, title, body, kind, related_id)
  values (
    p_user_id,
    case when p_decision = 'verified' then 'تم توثيق المؤسسة' else 'طلب التوثيق يحتاج إلى استكمال' end,
    case when p_decision = 'verified' then 'تم اعتماد توثيق مؤسستك ويمكنك متابعة نشر الوظائف.'
         else 'يرجى مراجعة ملاحظة الإدارة وتحديث بيانات التوثيق: ' || coalesce(nullif(trim(p_note), ''), 'يرجى التواصل مع الدعم') end,
    'employer_verification_result', p_user_id
  );

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
  values (auth.uid(), 'employer_verification_' || p_decision, 'employer_profile', p_user_id::text,
          jsonb_build_object('note', p_note));
end;
$$;

revoke all on function public.review_employer_verification(uuid, text, text) from public;
grant execute on function public.review_employer_verification(uuid, text, text) to authenticated;
