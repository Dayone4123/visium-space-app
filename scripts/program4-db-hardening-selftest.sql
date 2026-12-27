-- Program 4 DB hardening self-test. No PII printed.

BEGIN;

DO $$
DECLARE
  disabled text;
  trunc_ok boolean;
  view_exists boolean;
  policy_true boolean;
  definer_nopath bigint;
  anon_projects bigint;
  fake_profiles bigint;
  net_http boolean;
BEGIN
  SELECT string_agg(c.relname, ',' ORDER BY c.relname)
    INTO disabled
  FROM pg_class c
  JOIN pg_namespace nsp ON nsp.oid = c.relnamespace
  WHERE nsp.nspname = 'public'
    AND c.relkind = 'r'
    AND NOT c.relrowsecurity;
  IF disabled IS NOT NULL THEN
    RAISE EXCEPTION 'P4 RLS disabled on %', disabled;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace nsp ON nsp.oid = c.relnamespace
    JOIN pg_roles r ON r.rolname = 'anon'
    WHERE nsp.nspname = 'public'
      AND c.relkind = 'r'
      AND has_table_privilege(r.oid, c.oid, 'TRUNCATE')
  ) INTO trunc_ok;
  IF trunc_ok THEN
    RAISE EXCEPTION 'P4 anon still has TRUNCATE on a public table';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace nsp ON nsp.oid = c.relnamespace
    WHERE nsp.nspname = 'public' AND c.relname = 'admin_users_legal_status'
  ) INTO view_exists;
  IF view_exists THEN
    RAISE EXCEPTION 'P4 leak view admin_users_legal_status still present';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'projects' AND policyname = 'Allow Select Projects'
  ) INTO policy_true;
  IF policy_true THEN
    RAISE EXCEPTION 'P4 Allow Select Projects still present';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname = 'Public profiles are viewable by everyone'
  ) INTO policy_true;
  IF policy_true THEN
    RAISE EXCEPTION 'P4 profiles SELECT true policy still present';
  END IF;

  SELECT count(*) INTO definer_nopath
  FROM pg_proc p
  JOIN pg_namespace nsp ON nsp.oid = p.pronamespace
  WHERE p.prosecdef
    AND nsp.nspname IN ('public', 'storage')
    AND (
      p.proconfig IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg LIKE 'search_path=%'
      )
    );
  IF definer_nopath <> 0 THEN
    RAISE EXCEPTION 'P4 SECURITY DEFINER missing search_path: %', definer_nopath;
  END IF;

  IF has_function_privilege('anon', 'public.delete_user_securely(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4 anon can EXECUTE delete_user_securely';
  END IF;
  IF has_function_privilege('anon', 'public.block_user(uuid, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4 anon can EXECUTE block_user';
  END IF;
  IF has_table_privilege('anon', 'public.debug_logs', 'SELECT') THEN
    RAISE EXCEPTION 'P4 anon can SELECT debug_logs';
  END IF;
  IF has_table_privilege('anon', 'public.projects', 'SELECT') THEN
    RAISE EXCEPTION 'P4 anon still has table SELECT on projects';
  END IF;
  IF has_table_privilege('anon', 'public.knowledge_helpful', 'INSERT')
     OR has_table_privilege('anon', 'public.knowledge_helpful', 'UPDATE')
     OR has_table_privilege('anon', 'public.knowledge_helpful', 'DELETE') THEN
    RAISE EXCEPTION 'P4 anon still has DML on knowledge_helpful';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace nsp ON nsp.oid = c.relnamespace
    JOIN pg_roles r ON r.rolname = 'anon'
    WHERE nsp.nspname = 'public'
      AND c.relkind = 'r'
      AND has_table_privilege(r.oid, c.oid, 'MAINTAIN')
  ) THEN
    RAISE EXCEPTION 'P4 anon still has MAINTAIN on a public table';
  END IF;
  IF NOT has_table_privilege('anon', 'public.legal_documents', 'SELECT') THEN
    RAISE EXCEPTION 'P4 anon missing intentional SELECT on legal_documents';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace nsp ON nsp.oid = p.pronamespace
    WHERE nsp.nspname = 'public'
      AND p.proname = 'create_organization'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'P4 authenticated lost EXECUTE on create_organization';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.preview_invite(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P4 authenticated lost EXECUTE on preview_invite';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace nsp ON nsp.oid = p.pronamespace
    WHERE nsp.nspname = 'public'
      AND p.proname IN (
        'claim_telegram_dispatch',
        'claim_telegram_dispatch_batch',
        'claim_telegram_dispatch_enabled',
        'claim_telegram_dispatch_batch_enabled',
        'enforce_telegram_outbound_pause',
        'consume_telegram_link_token',
        'otp_captcha_budget_ok',
        'consume_abuse_budget',
        'consume_otp_captcha',
        'delete_user_internal'
      )
      AND (
        has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
      )
  ) THEN
    RAISE EXCEPTION 'P4 service_role-only RPC executable by API role';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace nsp ON nsp.oid = p.pronamespace
    WHERE nsp.nspname = 'net'
      AND p.proname LIKE 'http_%'
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
  ) INTO net_http;
  IF net_http THEN
    RAISE EXCEPTION 'P4 anon can EXECUTE net.http_*';
  END IF;

  BEGIN
    SET LOCAL ROLE anon;
    SELECT count(*) INTO anon_projects FROM public.projects;
    RESET ROLE;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    anon_projects := 0;
  END;
  IF anon_projects IS NULL THEN
    anon_projects := 0;
  END IF;
  IF anon_projects <> 0 THEN
    RAISE EXCEPTION 'P4 anon visible projects = %', anon_projects;
  END IF;

  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000aaaa', true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    SELECT count(*) INTO fake_profiles FROM public.profiles;
    RESET ROLE;
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    fake_profiles := 0;
  END;
  IF fake_profiles IS NULL THEN
    fake_profiles := 0;
  END IF;
  IF fake_profiles <> 0 THEN
    RAISE EXCEPTION 'P4 unprivileged authenticated visible profiles = %', fake_profiles;
  END IF;

  RAISE NOTICE 'P4 selftest OK';
END $$;

ROLLBACK;
