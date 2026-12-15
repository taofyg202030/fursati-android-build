-- Remove registration as a supported payment purpose.
-- Keep seeker_request_publish in the historical enum-like check so existing
-- pending/reviewed transactions can still be finalized without data loss.
alter table public.payment_transactions
  drop constraint if exists payment_transactions_purpose_check;

alter table public.payment_transactions
  add constraint payment_transactions_purpose_check
  check (purpose = any (array[
    'contact_unlock'::text,
    'job_publish'::text,
    'seeker_request_publish'::text,
    'job_promote'::text
  ]));
