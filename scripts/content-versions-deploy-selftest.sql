\set ON_ERROR_STOP on

DO $$
DECLARE
  fn oid;
BEGIN
  IF to_regclass('public.file_versions') IS NULL
     OR to_regclass('public.file_remarks') IS NULL
     OR to_regclass('public.file_remark_events') IS NULL
     OR to_regclass('public.app_deep_links') IS NULL THEN
    RAISE EXCEPTION 'content version tables are incomplete';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.files f
    WHERE f.current_version_id IS NULL
       OR (
         f.review_version_id IS NULL
         AND EXISTS (
           SELECT 1 FROM public.file_versions v WHERE v.file_id = f.id AND v.origin = 'MIGRATED_BASELINE'
         )
       )
  ) THEN
    RAISE EXCEPTION 'existing file baseline backfill is incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'file_approval_events'
      AND c.conname = 'file_approval_events_version_fk' AND c.confdeltype = 'n'
  ) THEN
    RAISE EXCEPTION 'approval event version FK must preserve snapshots with ON DELETE SET NULL';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.files f
    JOIN public.file_versions v ON v.id IN (f.current_version_id, f.review_version_id)
    WHERE v.file_id <> f.id
  ) THEN
    RAISE EXCEPTION 'file version pointer crosses material boundary';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'file_versions'
      AND indexname = 'file_versions_storage_path_unique'
      AND indexdef ILIKE 'CREATE UNIQUE INDEX%'
  ) THEN
    RAISE EXCEPTION 'content version storage path is not unique';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[
      'files_hide_unsubmitted_materials',
      'file_comments_version_select',
      'file_comments_version_insert'
    ]) expected(policyname)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public'
        AND p.policyname = expected.policyname
        AND p.permissive = 'RESTRICTIVE'
    )
  ) THEN
    RAISE EXCEPTION 'required restrictive content-version policy is missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[
      'files_protect_version_managed_fields',
      'files_create_initial_content_version',
      'files_sync_initial_content_version'
    ]) expected(trigger_name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_trigger t
      WHERE t.tgname = expected.trigger_name AND t.tgenabled = 'O' AND NOT t.tgisinternal
    )
  ) THEN
    RAISE EXCEPTION 'content-version protection trigger is missing';
  END IF;

  IF has_table_privilege('authenticated', 'public.file_versions', 'INSERT')
     OR has_table_privilege('authenticated', 'public.file_versions', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.file_versions', 'DELETE')
     OR has_table_privilege('authenticated', 'public.file_remarks', 'INSERT')
     OR has_table_privilege('authenticated', 'public.file_remarks', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.file_remarks', 'DELETE')
     OR has_table_privilege('authenticated', 'public.file_remark_events', 'INSERT')
     OR has_table_privilege('authenticated', 'public.file_remark_events', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.file_remark_events', 'DELETE')
     OR has_table_privilege('authenticated', 'public.app_deep_links', 'SELECT') THEN
    RAISE EXCEPTION 'server-managed version data is directly writable or deep links are exposed';
  END IF;

  FOREACH fn IN ARRAY ARRAY[
    to_regprocedure('public.register_file_version(uuid,uuid,text,text,text,text,bigint)'),
    to_regprocedure('public.submit_file_version_for_review(uuid)'),
    to_regprocedure('public.record_file_version_decision(uuid,text,text)'),
    to_regprocedure('public.create_file_remark(uuid,text,uuid)'),
    to_regprocedure('public.change_file_remark_status(uuid,text,uuid,text,uuid)'),
    to_regprocedure('public.get_next_required_action(uuid)'),
    to_regprocedure('public.resolve_own_app_deep_link(uuid)')
  ]
  LOOP
    IF fn IS NULL THEN RAISE EXCEPTION 'required content-version RPC is missing'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc
      WHERE oid = fn AND prosecdef
        AND proconfig IS NOT NULL
        AND array_to_string(proconfig, ',') LIKE 'search_path=%'
    ) THEN
      RAISE EXCEPTION 'content-version RPC % lacks SECURITY DEFINER or fixed search_path', fn;
    END IF;
    IF has_function_privilege('anon', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'anonymous role can execute content-version RPC %', fn;
    END IF;
    IF NOT has_function_privilege('authenticated', fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated role cannot execute content-version RPC %', fn;
    END IF;
  END LOOP;
END
$$;

SELECT 'CONTENT_VERSIONS_DEPLOY_SELFTEST_OK' AS result;
