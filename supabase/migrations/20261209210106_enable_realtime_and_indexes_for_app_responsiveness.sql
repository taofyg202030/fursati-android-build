do $$
declare t text;
begin
  foreach t in array array['payment_transactions','contact_unlocks','conversation_members','conversations','messages','notifications','applications'] loop
    if to_regclass('public.' || t) is not null
       and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create index if not exists idx_contact_unlocks_requester_created
  on public.contact_unlocks (requester_id, created_at desc);
create index if not exists idx_contact_unlocks_target_created
  on public.contact_unlocks (target_user_id, created_at desc);
create index if not exists idx_conversation_members_user_conversation
  on public.conversation_members (user_id, conversation_id);
create index if not exists idx_messages_conversation_created
  on public.messages (conversation_id, created_at desc);
create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);
create index if not exists idx_payment_transactions_payer_status
  on public.payment_transactions (payer_id, status, updated_at desc);
create index if not exists idx_applications_applicant_created
  on public.applications (applicant_id, created_at desc);