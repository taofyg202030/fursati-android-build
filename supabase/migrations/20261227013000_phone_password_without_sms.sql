CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

CREATE TABLE IF NOT EXISTS private.phone_signup_rate_limits (
  bucket_key text NOT NULL,
  window_started_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts > 0),
  PRIMARY KEY (bucket_key, window_started_at)
);
REVOKE ALL ON private.phone_signup_rate_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.consume_phone_signup_rate_limit(
  p_ip_hash text,
  p_phone_hash text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, pg_temp
AS $function$
DECLARE
  v_window timestamptz := date_trunc('hour', clock_timestamp());
  v_ip_attempts integer;
  v_phone_attempts integer;
BEGIN
  IF p_ip_hash !~ '^[0-9a-f]{64}$' OR p_phone_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid rate-limit key';
  END IF;

  INSERT INTO private.phone_signup_rate_limits(bucket_key, window_started_at, attempts)
  VALUES ('ip:' || p_ip_hash, v_window, 1)
  ON CONFLICT (bucket_key, window_started_at)
  DO UPDATE SET attempts = private.phone_signup_rate_limits.attempts + 1
  RETURNING attempts INTO v_ip_attempts;

  INSERT INTO private.phone_signup_rate_limits(bucket_key, window_started_at, attempts)
  VALUES ('phone:' || p_phone_hash, v_window, 1)
  ON CONFLICT (bucket_key, window_started_at)
  DO UPDATE SET attempts = private.phone_signup_rate_limits.attempts + 1
  RETURNING attempts INTO v_phone_attempts;

  DELETE FROM private.phone_signup_rate_limits
  WHERE window_started_at < v_window - interval '48 hours';

  RETURN v_ip_attempts <= 10 AND v_phone_attempts <= 3;
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_phone_signup_rate_limit(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_phone_signup_rate_limit(text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  requested_role text;
  requested_referral_code text;
  v_referrer_id uuid;
  v_phone text;
  v_email text;
BEGIN
  requested_role := coalesce(new.raw_user_meta_data ->> 'account_type', 'job_seeker');
  v_phone := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'phone_number'), ''),
    nullif(new.phone, '')
  );
  v_email := CASE
    WHEN new.raw_user_meta_data ->> 'auth_method' = 'phone' THEN NULL
    ELSE nullif(new.email, '')
  END;

  INSERT INTO public.profiles(id, role, display_name, phone_number, email)
  VALUES (
    new.id,
    CASE WHEN requested_role = 'employer' THEN 'employer'::public.account_role
         ELSE 'job_seeker'::public.account_role END,
    coalesce(new.raw_user_meta_data ->> 'display_name', ''),
    v_phone,
    v_email
  )
  ON CONFLICT (id) DO NOTHING;

  requested_referral_code := upper(nullif(btrim(new.raw_user_meta_data ->> 'referral_code'), ''));
  IF requested_referral_code IS NOT NULL THEN
    SELECT rc.user_id INTO v_referrer_id
    FROM public.referral_codes rc
    JOIN public.profiles inviter ON inviter.id = rc.user_id
    WHERE rc.code = requested_referral_code
      AND rc.user_id <> new.id
      AND (v_phone IS NULL OR inviter.phone_number IS DISTINCT FROM v_phone)
      AND (v_email IS NULL OR lower(inviter.email) IS DISTINCT FROM lower(v_email))
    LIMIT 1;

    IF v_referrer_id IS NOT NULL THEN
      INSERT INTO public.referral_relationships(referrer_id, referred_user_id, referral_code)
      VALUES (v_referrer_id, new.id, requested_referral_code)
      ON CONFLICT (referred_user_id) DO NOTHING;

      IF FOUND THEN
        INSERT INTO public.notifications(user_id,title,body,kind,related_id)
        VALUES (
          v_referrer_id,
          'انضم شخص عبر رابط دعوتك',
          'تم تسجيل حساب جديد عبر رابطك. تُحتسب عمولة 50 ريالاً بعد أول نشر مدفوع ومؤكد لهذا الحساب.',
          'referral_signup',
          new.id
        );
      END IF;
    END IF;
  END IF;

  RETURN new;
END;
$function$;
