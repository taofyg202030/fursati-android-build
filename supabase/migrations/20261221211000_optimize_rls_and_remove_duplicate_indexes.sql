-- Optimize RLS auth helper evaluation and remove verified duplicate indexes.
BEGIN;

DO $$
DECLARE
  p record;
  v_roles text;
  v_qual text;
  v_check text;
  v_sql text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) ~* 'auth\.(uid|role|jwt)\(\)'
  LOOP
    SELECT string_agg(
      CASE WHEN role_name = 'public' THEN 'PUBLIC' ELSE quote_ident(role_name) END,
      ', '
    )
    INTO v_roles
    FROM unnest(p.roles) AS role_name;

    v_qual := CASE WHEN p.qual IS NULL THEN NULL ELSE
      regexp_replace(
        regexp_replace(
          regexp_replace(p.qual, 'auth\.uid\(\)', '(select auth.uid())', 'gi'),
          'auth\.role\(\)', '(select auth.role())', 'gi'
        ),
        'auth\.jwt\(\)', '(select auth.jwt())', 'gi'
      )
    END;

    v_check := CASE WHEN p.with_check IS NULL THEN NULL ELSE
      regexp_replace(
        regexp_replace(
          regexp_replace(p.with_check, 'auth\.uid\(\)', '(select auth.uid())', 'gi'),
          'auth\.role\(\)', '(select auth.role())', 'gi'
        ),
        'auth\.jwt\(\)', '(select auth.jwt())', 'gi'
      )
    END;

    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);

    v_sql := format(
      'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s',
      p.policyname, p.schemaname, p.tablename, p.permissive, p.cmd, v_roles
    );
    IF v_qual IS NOT NULL THEN
      v_sql := v_sql || format(' USING (%s)', v_qual);
    END IF;
    IF v_check IS NOT NULL THEN
      v_sql := v_sql || format(' WITH CHECK (%s)', v_check);
    END IF;
    EXECUTE v_sql;
  END LOOP;
END
$$;

-- These are exact duplicate non-unique btree indexes; retain the idx_* equivalents.
DROP INDEX IF EXISTS public.applications_applicant_idx;
DROP INDEX IF EXISTS public.notifications_user_idx;

COMMIT;
