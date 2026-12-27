\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'max_user_id'
  ) THEN RAISE EXCEPTION 'profiles.max_user_id missing'; END IF;

  IF to_regclass('public.max_link_tokens') IS NULL THEN
    RAISE EXCEPTION 'max_link_tokens missing';
  END IF;
  IF to_regclass('public.max_dispatch_log') IS NULL THEN
    RAISE EXCEPTION 'max_dispatch_log missing';
  END IF;
  IF to_regclass('public.max_inbound_support_events') IS NULL THEN
    RAISE EXCEPTION 'max_inbound_support_events missing';
  END IF;
  IF to_regclass('public.max_notification_preferences') IS NULL THEN
    RAISE EXCEPTION 'max_notification_preferences missing';
  END IF;
  IF has_table_privilege('authenticated', 'public.max_notification_preferences', 'SELECT')
     OR has_table_privilege('authenticated', 'public.max_notification_preferences', 'INSERT')
     OR has_table_privilege('authenticated', 'public.max_notification_preferences', 'UPDATE') THEN
    RAISE EXCEPTION 'MAX notification preferences exposed to browser roles';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'max_nudge_opt_out'
  ) THEN RAISE EXCEPTION 'profiles.max_nudge_opt_out missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'beta_notice_opt_out'
  ) THEN RAISE EXCEPTION 'profiles.beta_notice_opt_out missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'profiles_protect_max_fields' AND NOT tgisinternal
  ) THEN RAISE EXCEPTION 'profiles MAX protection trigger missing'; END IF;

  IF has_function_privilege('anon', 'public.consume_max_link_token(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.consume_max_link_token(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.claim_max_dispatch(text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.claim_max_dispatch(text,text,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.clear_own_app_notifications()', 'EXECUTE') THEN
    RAISE EXCEPTION 'MAX server-only functions are exposed';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.clear_own_app_notifications()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.dismiss_own_max_nudge()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.dismiss_own_beta_notice()', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated notification controls missing';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY['projects', 'files', 'file_comments']) AS expected(tablename)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_publication_tables p
      WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename = expected.tablename
    )
  ) THEN RAISE EXCEPTION 'workspace realtime publication incomplete'; END IF;

  IF NOT has_function_privilege('service_role', 'public.consume_max_link_token(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.claim_max_dispatch(text,text,uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mark_max_dispatch(text,text,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role MAX function access missing';
  END IF;
END;
$$;

SELECT 'MAX_NOTIFICATIONS_DEPLOY_SELFTEST_OK' AS result;
