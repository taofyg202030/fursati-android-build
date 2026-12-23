-- Private account identifiers: never expose serials to account owners.

CREATE SEQUENCE IF NOT EXISTS public.private_account_serial_seq
  AS bigint
  START WITH 10000001
  INCREMENT BY 1
  NO CYCLE;

CREATE TABLE IF NOT EXISTS public.private_account_identifiers (
  user_id uuid PRIMARY KEY
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  account_serial bigint NOT NULL
    DEFAULT nextval('public.private_account_serial_seq'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT private_account_serial_unique UNIQUE (account_serial)
);

ALTER SEQUENCE public.private_account_serial_seq
  OWNED BY public.private_account_identifiers.account_serial;

-- Backfill existing accounts without changing their account IDs.
INSERT INTO public.private_account_identifiers (user_id)
SELECT p.id
FROM public.profiles AS p
WHERE NOT EXISTS (
  SELECT 1
  FROM public.private_account_identifiers AS x
  WHERE x.user_id = p.id
)
ORDER BY p.created_at, p.id
ON CONFLICT (user_id) DO NOTHING;

-- New profiles receive their private serial automatically.
CREATE OR REPLACE FUNCTION public.create_private_account_serial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  INSERT INTO public.private_account_identifiers (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS create_private_account_serial_after_profile_insert
  ON public.profiles;

CREATE TRIGGER create_private_account_serial_after_profile_insert
AFTER INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.create_private_account_serial();

-- Only administrators may read serials. No client may insert, update or delete.
ALTER TABLE public.private_account_identifiers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins read private account identifiers"
  ON public.private_account_identifiers;

CREATE POLICY "admins read private account identifiers"
ON public.private_account_identifiers
FOR SELECT
TO authenticated
USING (public.is_admin());

REVOKE ALL ON public.private_account_identifiers
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.private_account_identifiers
  TO authenticated;

REVOKE ALL ON SEQUENCE public.private_account_serial_seq
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.create_private_account_serial()
  FROM PUBLIC, anon, authenticated;
