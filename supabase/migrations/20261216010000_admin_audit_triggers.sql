-- Record authenticated platform changes, administrative actions, and trusted payment-system mutations.
-- This migration only adds audit triggers; it does not rewrite existing rows.

create or replace function public.write_admin_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
  v_entity_id text;
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_value jsonb;
  v_actor_role text;
begin
  -- Attribute admin changes to administrators, normal authenticated changes
  -- to their account owner, and background payment changes to the system.
  v_actor_role := case
    when coalesce(auth.role(), '') = 'service_role' then 'service_role'
    when public.is_admin() then 'admin'
    else coalesce(auth.role(), 'system')
  end;
  if v_actor_role not in ('service_role', 'admin', 'authenticated') then
    if TG_OP = 'DELETE' then return OLD; end if;
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    v_new := to_jsonb(NEW);
    v_entity_id := coalesce(v_new ->> 'id', v_new ->> 'user_id');
  elsif TG_OP = 'DELETE' then
    v_old := to_jsonb(OLD);
    v_entity_id := coalesce(v_old ->> 'id', v_old ->> 'user_id');
  else
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_entity_id := coalesce(v_new ->> 'id', v_new ->> 'user_id');
  end if;

  for v_key, v_value in
    select key, value from jsonb_each(v_new)
  loop
    if v_key not in (
      'id', 'user_id', 'created_at', 'updated_at',
        'email', 'email_address', 'phone', 'phone_number', 'display_name', 'city', 'address',
        'avatar_url', 'resume_path', 'cv_path', 'date_of_birth', 'age', 'bio', 'skills',
        'profession_fields', 'details', 'cover_message',
        'actor_id', 'payer_id', 'applicant_id', 'employer_id', 'requester_id',
        'target_user_id', 'reporter_id', 'reviewed_by', 'sender_id',
        'identity_document_path', 'work_card_path', 'commercial_register_path',
        'receipt_path', 'provider_reference',
        'esaalat_intent_id', 'esaalat_order_id', 'esaalat_payment_code',
        'esaalat_wallet_id', 'esaalat_provider'
    ) and (v_old -> v_key) is distinct from v_value then
      v_changes := v_changes || jsonb_build_object(
        v_key,
        jsonb_build_object('before', v_old -> v_key, 'after', v_value)
      );
    end if;
  end loop;

  if TG_OP = 'DELETE' then
    for v_key, v_value in
      select key, value from jsonb_each(v_old)
    loop
      if v_key not in (
        'id', 'user_id', 'created_at', 'updated_at',
        'email', 'email_address', 'phone', 'phone_number', 'display_name', 'city', 'address',
        'avatar_url', 'resume_path', 'cv_path', 'date_of_birth', 'age', 'bio', 'skills',
        'profession_fields', 'details', 'cover_message',
        'actor_id', 'payer_id', 'applicant_id', 'employer_id', 'requester_id',
        'target_user_id', 'reporter_id', 'reviewed_by', 'sender_id',
        'identity_document_path', 'work_card_path', 'commercial_register_path',
        'receipt_path', 'provider_reference',
        'esaalat_intent_id', 'esaalat_order_id', 'esaalat_payment_code',
        'esaalat_wallet_id', 'esaalat_provider'
      ) then
        v_changes := v_changes || jsonb_build_object(
          v_key,
          jsonb_build_object('before', v_value, 'after', null)
        );
      end if;
    end loop;
  end if;

  if v_changes = '{}'::jsonb then
    if TG_OP = 'DELETE' then return OLD; end if;
    return NEW;
  end if;

  insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    lower(TG_TABLE_NAME) || '_' || lower(TG_OP),
    TG_TABLE_NAME,
    v_entity_id,
    jsonb_build_object(
      'actor_role', v_actor_role,
      'changed_fields', v_changes
    )
  );

  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$function$;

revoke all on function public.write_admin_audit_log() from public, anon, authenticated;

drop trigger if exists audit_admin_jobs on public.jobs;
create trigger audit_admin_jobs
after insert or update or delete on public.jobs
for each row execute function public.write_admin_audit_log();

drop trigger if exists audit_admin_applications on public.applications;
create trigger audit_admin_applications
after insert or update or delete on public.applications
for each row execute function public.write_admin_audit_log();

drop trigger if exists audit_admin_payment_transactions on public.payment_transactions;
create trigger audit_admin_payment_transactions
after insert or update or delete on public.payment_transactions
for each row execute function public.write_admin_audit_log();

drop trigger if exists audit_admin_contact_unlocks on public.contact_unlocks;
create trigger audit_admin_contact_unlocks
after insert or update or delete on public.contact_unlocks
for each row execute function public.write_admin_audit_log();

drop trigger if exists audit_admin_reports on public.reports;
create trigger audit_admin_reports
after insert or update or delete on public.reports
for each row execute function public.write_admin_audit_log();

drop trigger if exists audit_admin_job_categories on public.job_categories;
create trigger audit_admin_job_categories
after insert or update or delete on public.job_categories
for each row execute function public.write_admin_audit_log();

drop trigger if exists audit_admin_profiles on public.profiles;
create trigger audit_admin_profiles
after insert or update or delete on public.profiles
for each row execute function public.write_admin_audit_log();

drop trigger if exists audit_admin_job_seeker_requests on public.job_seeker_requests;
create trigger audit_admin_job_seeker_requests
after insert or update or delete on public.job_seeker_requests
for each row execute function public.write_admin_audit_log();

-- Capture the institution's initial verification submission. Review decisions
-- are separately recorded by the review RPC to avoid duplicate audit entries.
drop trigger if exists audit_employer_profile_submission on public.employer_profiles;
create trigger audit_employer_profile_submission
after insert on public.employer_profiles
for each row execute function public.write_admin_audit_log();

comment on function public.write_admin_audit_log() is
  'Writes sanitized audit entries for authenticated user changes, admin actions, and trusted service-role mutations.';
