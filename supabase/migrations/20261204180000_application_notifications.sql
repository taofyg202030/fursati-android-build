-- Generate user-facing notifications for application and employer-verification events.
-- Notifications are written by trusted database triggers; clients cannot create or forge them.

create or replace function public.notify_application_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  job_owner uuid;
  job_title text;
begin
  select employer_id, title
    into job_owner, job_title
  from public.jobs
  where id = new.job_id;

  if job_owner is not null then
    insert into public.notifications(user_id, title, body, kind, related_id)
    values (
      job_owner,
      'طلب تقديم جديد',
      'وصل طلب تقديم جديد إلى وظيفة: ' || coalesce(job_title, 'وظيفة منشورة'),
      'application_received',
      new.id
    );
  end if;

  return new;
end;
$$;

drop trigger if exists notify_employer_after_application_insert on public.applications;
create trigger notify_employer_after_application_insert
  after insert on public.applications
  for each row execute procedure public.notify_application_created();


create or replace function public.notify_applicant_status_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  job_title text;
  status_label text;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  select title into job_title
  from public.jobs
  where id = new.job_id;

  status_label := case new.status
    when 'reviewing' then 'قيد المراجعة'
    when 'shortlisted' then 'ضمن القائمة المختصرة'
    when 'accepted' then 'مقبول'
    when 'rejected' then 'غير مقبول'
    when 'withdrawn' then 'تم سحب الطلب'
    else new.status::text
  end;

  insert into public.notifications(user_id, title, body, kind, related_id)
  values (
    new.applicant_id,
    'تحديث حالة طلب التقديم',
    'تم تحديث طلبك لوظيفة ' || coalesce(job_title, '') || ' إلى: ' || status_label,
    'application_status',
    new.id
  );

  return new;
end;
$$;

drop trigger if exists notify_applicant_after_application_status_update on public.applications;
create trigger notify_applicant_after_application_status_update
  after update of status on public.applications
  for each row execute procedure public.notify_applicant_status_changed();


create or replace function public.notify_employer_verification_changed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  notification_title text;
  notification_body text;
  notification_kind text;
begin
  if new.verification_status is not distinct from old.verification_status then
    return new;
  end if;

  if new.verification_status = 'verified' then
    notification_title := 'تم توثيق مؤسستك';
    notification_body := 'تم اعتماد بيانات المؤسسة، ويمكنك الآن نشر الوظائف.';
    notification_kind := 'employer_verified';
  elsif new.verification_status = 'rejected' then
    notification_title := 'طلب التوثيق يحتاج إلى تعديل';
    notification_body := 'راجع ملاحظة الإدارة في ملف المؤسسة وأكمل البيانات المطلوبة.';
    notification_kind := 'employer_verification_rejected';
  else
    return new;
  end if;

  insert into public.notifications(user_id, title, body, kind, related_id)
  values (new.user_id, notification_title, notification_body, notification_kind, new.user_id);

  return new;
end;
$$;

drop trigger if exists notify_employer_after_verification_update on public.employer_profiles;
create trigger notify_employer_after_verification_update
  after update of verification_status on public.employer_profiles
  for each row execute procedure public.notify_employer_verification_changed();
