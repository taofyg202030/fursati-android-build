-- Let administrators close a published job-seeker work request without deleting its record
-- or bypassing the existing publication payment workflow.
create or replace function public.admin_close_job_seeker_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_owner_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  update public.job_seeker_requests
  set status = 'closed', updated_at = now()
  where id = p_request_id and status = 'published'
  returning user_id into v_owner_id;

  if not found then
    raise exception 'Published work request not found or already closed';
  end if;

  insert into public.notifications(user_id, title, body, kind, related_id)
  values (
    v_owner_id,
    'تم إغلاق طلب العمل',
    'أغلقت إدارة المنصة طلب العمل المنشور. يمكنك مراجعة ملفك وإنشاء طلب جديد عند الحاجة.',
    'seeker_request_closed',
    p_request_id
  );
end;
$function$;

revoke all on function public.admin_close_job_seeker_request(uuid) from public, anon;
grant execute on function public.admin_close_job_seeker_request(uuid) to authenticated;

comment on function public.admin_close_job_seeker_request(uuid) is
  'Allows active administrators to close a published seeker work request while preserving its history.';
