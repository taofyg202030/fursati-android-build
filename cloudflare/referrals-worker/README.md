# Fursati independent referral service

This service is intentionally independent of Supabase. It uses Cloudflare Workers + D1 only.

## D1 setup
Run `schema.sql` against the existing `fursati-referrals-db`. All statements are idempotent and do not drop existing data.

## Worker bindings and secrets
- D1 binding: `DB` -> `fursati-referrals-db`
- Optional variable: `APP_URL` -> set only to a verified public app landing URL. Leave it unset until that URL is confirmed; the Worker then serves a referral-code landing page instead of redirecting to a placeholder domain.
- Secret: `ADMIN_API_TOKEN` -> a long random secret (never put it in the mobile app)

## Current API
- `GET /health`
- `GET /admin` (standalone Arabic admin console; the page is public, but all data/actions require the Worker `ADMIN_API_TOKEN`, entered by the authorized administrator and kept only in page memory)
- `GET /r/:code`
- `POST /api/accounts/register` (idempotent registration using app-generated `account_id` and 256-bit `account_secret`)
- `POST /api/referral/link`
- `POST /api/referral/stats`
- `POST /api/payout-profile`\n- `POST /api/payout-profile/get` (owner-only read)
- `POST /admin/qualification/verify` (accepts the referred user's private qualification code, never an identity or account ID)
- `GET /admin/summary` (aggregate counts and payout destination details; never returns referred-user identities)\n- `GET /admin/payouts` (payout history)
- `POST /admin/payouts/request`
- `POST /admin/payouts/mark-paid`
- `POST /admin/payouts/reject` (releases reserved commissions back to the available balance)

## Important security boundary
The app generates an independent random referral account ID and 256-bit secret, saves them in Android Keystore-backed secure storage before the first request, then calls `POST /api/accounts/register` with those credentials and an optional `referral_code`. Repeating the request with the same credentials is idempotent. The Worker stores only the SHA-256 secret hash. The referral service does not call Supabase and does not derive referral identity from a Supabase ID. On web preview, credentials are held only in memory; native Android is required for persistent secure storage. The current independent identity is device-bound: reinstalling the app or using another device creates a new referral account. Do not release this integration broadly until a safe cross-device account recovery/transfer design is added; otherwise one real app user could appear as more than one referral registration. Admin operations require the Worker secret and must only be called by a protected admin console; do not ship the admin token in the app.

A referred account is attributed once, at first registration. Later logins cannot overwrite attribution. Invalid and self-referrals are rejected. Each referred account receives a random private qualification code; the account owner can show this code to the administrator, who verifies the 200 YER payment and successful publication of either `job_publish` or `seeker_request_publish` using that code. The API never returns the referred account ID or identity. Commission creation is idempotent by referred account and creates at most one 50 YER commission.

## Integration status
The account panel is wired into the signed-in account screen. It creates/loads the independent referral account, displays the personal link and aggregate statistics, and saves payout details. A referral code is captured from `?ref=CODE` or entered during signup. When no public app URL is configured, the referral link shows a landing page with the code and instructions to enter it during signup. The administrator console is provided at `/admin` on the Worker. Its HTML can be opened publicly, but the data APIs require the `ADMIN_API_TOKEN`; enter the token only on a trusted administrator device. The page does not save the token in browser storage. Never place the token in the mobile app or source control. The Worker changes and admin page are prepared in the feature branch but have not yet been deployed or tested against production D1. Apply `schema.sql` before deployment. The `/health` response reports database schema readiness separately from whether `ADMIN_API_TOKEN` and a real `APP_URL` are configured. A missing `APP_URL` is an intentional safe landing-page mode, not a fake redirect.

## Deployment
Use the existing Cloudflare Worker and its D1 binding. Set `APP_URL` to the actual application URL and set `ADMIN_API_TOKEN` as a Worker secret, then deploy. Never paste the secret into source control.
