# Fursati independent referral service

This service is intentionally independent of Supabase. It uses Cloudflare Workers + D1 only.

## D1 setup
Run `schema.sql` against the existing `fursati-referrals-db`. All statements are idempotent and do not drop existing data.

## Worker bindings and secrets
- D1 binding: `DB` -> `fursati-referrals-db`
- Variable: `APP_URL` -> the real public app URL / deep-link landing URL (must be set before production)
- Secret: `ADMIN_API_TOKEN` -> a long random secret (never put it in the mobile app)

## Current API
- `GET /health`
- `GET /r/:code`
- `POST /api/accounts/register`
- `POST /api/referral/link`
- `POST /api/referral/stats`
- `POST /api/payout-profile`
- `POST /admin/qualification/verify` (accepts a referral code, then qualifies the oldest unqualified referred account internally; no referred-user ID is returned or required)
- `GET /admin/summary` (aggregate counts and payout destination details; never returns referred-user identities)\n- `GET /admin/payouts` (payout history)
- `POST /admin/payouts/request`
- `POST /admin/payouts/mark-paid`
- `POST /admin/payouts/reject` (releases reserved commissions back to the available balance)

## Important security boundary
The app calls `POST /api/accounts/register` once after creating its own app account, sending only an optional `referral_code`. The Worker creates an independent random referral account ID and 256-bit secret and returns them once. Store both securely on-device; never log the secret or send it to analytics. The secret is stored as SHA-256 in D1. Do not derive referral identity from a Supabase ID. Admin operations require the Worker secret and must only be called by a protected admin console; do not ship the admin token in the app.

A referred account is attributed once, at first registration. Later logins cannot overwrite attribution. Self-referrals are rejected. Commission creation is idempotent by referred account. The administrator manually verifies both a 200 YER payment and successful publication of either `job_publish` or `seeker_request_publish`. To preserve referred-user privacy, qualification accepts only the referrer code and internally selects the oldest unqualified registration for that code; the admin UI must process confirmed referrals in registration order. Each qualified referred account creates at most one 50 YER commission.

## Known next integration work
The current app's sign-in still uses Supabase for its existing core identity. This referral service does not call Supabase, but the app adapter still needs to be implemented and tested so each app account has a stable independent referral account credential. Until that adapter and the protected admin UI are integrated, do not advertise this Worker as a production-complete referral system.

## Deployment
Use the existing Cloudflare Worker and its D1 binding. Set `APP_URL` to the actual application URL and set `ADMIN_API_TOKEN` as a Worker secret, then deploy. Never paste the secret into source control.
