-- Scale the text-only chat path and add missing FK indexes.
-- Existing message history was verified to contain no media rows before this migration.

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_message_type_allowed;

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_media_shape_valid;

ALTER TABLE public.messages
  ADD CONSTRAINT messages_text_only_payload
  CHECK (
    message_type = 'text'
    AND media_path IS NULL
    AND media_mime_type IS NULL
    AND media_size_bytes IS NULL
  ) NOT VALID;

ALTER TABLE public.messages
  VALIDATE CONSTRAINT messages_text_only_payload;

-- Foreign-key indexes reported missing by the Supabase database linter.
CREATE INDEX IF NOT EXISTS idx_admin_support_messages_sender_id
  ON public.admin_support_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id
  ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS idx_contact_unlocks_admin_reviewed_by
  ON public.contact_unlocks (admin_reviewed_by);
CREATE INDEX IF NOT EXISTS idx_contact_unlocks_renewal_for_conversation_id
  ON public.contact_unlocks (renewal_for_conversation_id);
CREATE INDEX IF NOT EXISTS idx_founder_guest_support_conversations_admin_id
  ON public.founder_guest_support_conversations (admin_id);
CREATE INDEX IF NOT EXISTS idx_founder_guest_support_messages_sender_id
  ON public.founder_guest_support_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_job_categories_parent_id
  ON public.job_categories (parent_id);
CREATE INDEX IF NOT EXISTS idx_job_seeker_requests_publication_reviewed_by
  ON public.job_seeker_requests (publication_reviewed_by);
CREATE INDEX IF NOT EXISTS idx_jobs_employer_id
  ON public.jobs (employer_id);
CREATE INDEX IF NOT EXISTS idx_jobs_publication_reviewed_by
  ON public.jobs (publication_reviewed_by);
CREATE INDEX IF NOT EXISTS idx_messages_sender_id
  ON public.messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_verified_by
  ON public.payment_transactions (verified_by);
CREATE INDEX IF NOT EXISTS idx_profiles_verification_reviewed_by
  ON public.profiles (verification_reviewed_by);
CREATE INDEX IF NOT EXISTS idx_reports_job_id
  ON public.reports (job_id);
CREATE INDEX IF NOT EXISTS idx_reports_reporter_id
  ON public.reports (reporter_id);
CREATE INDEX IF NOT EXISTS idx_reports_reviewed_by
  ON public.reports (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_reports_target_user_id
  ON public.reports (target_user_id);
CREATE INDEX IF NOT EXISTS idx_saved_jobs_job_id
  ON public.saved_jobs (job_id);

-- Private per-user topics: clients can receive only their own chat events.
CREATE POLICY "users receive own private chat events"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  extension = 'broadcast'
  AND (SELECT realtime.topic()) = 'user:' || (SELECT auth.uid())::text || ':chat'
);

CREATE OR REPLACE FUNCTION public.broadcast_chat_message_to_members()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_member record;
BEGIN
  FOR v_member IN
    SELECT cm.user_id
    FROM public.conversation_members AS cm
    WHERE cm.conversation_id = NEW.conversation_id
  LOOP
    PERFORM realtime.send(
      jsonb_build_object(
        'id', NEW.id,
        'conversation_id', NEW.conversation_id,
        'sender_id', NEW.sender_id,
        'body', NEW.body,
        'created_at', NEW.created_at,
        'read_at', NEW.read_at
      ),
      'message_created',
      'user:' || v_member.user_id::text || ':chat',
      true
    );
  END LOOP;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.broadcast_chat_message_to_members() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS broadcast_chat_message_to_members ON public.messages;
CREATE TRIGGER broadcast_chat_message_to_members
AFTER INSERT ON public.messages
FOR EACH ROW
EXECUTE FUNCTION public.broadcast_chat_message_to_members();

CREATE OR REPLACE FUNCTION public.broadcast_new_conversation_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM realtime.send(
    jsonb_build_object('conversation_id', NEW.conversation_id),
    'conversation_added',
    'user:' || NEW.user_id::text || ':chat',
    true
  );
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.broadcast_new_conversation_membership() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS broadcast_new_conversation_membership ON public.conversation_members;
CREATE TRIGGER broadcast_new_conversation_membership
AFTER INSERT ON public.conversation_members
FOR EACH ROW
EXECUTE FUNCTION public.broadcast_new_conversation_membership();
