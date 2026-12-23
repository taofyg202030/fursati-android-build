# Supabase migration history reconciliation

Project: `hjgfanngpczyuwbtdkvf` (`fursati-alamal`)

## Current state

- The remote migration ledger contains 55 applied versions.
- Every one of those 55 versions now has a matching SQL file in `supabase/migrations/`.
- The five migrations applied during the December 24, 2026 update are recorded as:
  - `20261223213748_restrict_public_employer_directory.sql`
  - `20261223213800_secure_public_seeker_preview_and_private_requests.sql`
  - `20261223213807_add_profile_account_serial.sql`
  - `20261223213820_manual_payment_review_and_employer_search.sql`
  - `20261223213825_repair_security_grants_and_indexes.sql`
- The additional founder-support authorization patch is recorded as:
  - `20261223214545_founder_support_admin_access_guard.sql`

## Legacy files requiring a separate audit

There are 27 older SQL files in `supabase/migrations/` whose version numbers are not present in the remote ledger. They predate the first version recorded remotely and appear to be part of the original database bootstrap/history.

They were intentionally preserved. They were not re-run and were not falsely marked as applied. Before running `supabase db push`, inspect these 27 files against the live schema and decide whether each should be recorded as applied, retained as a bootstrap sequence, or superseded by the recorded migration history.

Do not use `supabase db push` against production until that audit is complete. The current live database already has the 55 recorded migrations and the six updates listed above.
