# Supabase Auth setup — Fursati

The Android build reads two GitHub Actions repository secrets at build time:

- `VITE_SUPABASE_URL`: `https://hjgfanngpczyuwbtdkvf.supabase.co`
- `VITE_SUPABASE_ANON_KEY`: the project's publishable/anon client key only.

Add them under **Repository → Settings → Secrets and variables → Actions → New repository secret**. Never use the `service_role` key in the app or GitHub Actions build variables.

In Supabase **Authentication → Providers**, enable Email OTP and configure the email template to include the six-digit token (`{{ .Token }}`). Enable Phone and configure a supported SMS provider before using phone OTP. Phone numbers must be entered in E.164 format, e.g. `+9677XXXXXXXX`.

The client sends `display_name` and `account_type` metadata. The existing `on_auth_user_created_fursati` database trigger creates the corresponding profile. Registration/login does not charge the user; registration payment is a separate workflow and must only be requested after account verification.

After adding or changing either secret, run the **Android APK** GitHub Actions workflow again so the values are embedded in the new web build. The secrets are not exposed in the repository source.
