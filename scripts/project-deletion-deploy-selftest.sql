-- Production-safe project deletion contract. One transaction, then ROLLBACK.
-- No user-table reads, no Storage, no notifications, no printed paths or ids.

BEGIN;

DO $$
DECLARE
  job_id uuid;
  item_id uuid;
  result_type text;
  actor text := current_user;
BEGIN
  IF to_regclass('public.project_deletion_jobs') IS NULL
     OR to_regclass('public.project_deletion_job_items') IS NULL THEN
    RAISE EXCEPTION 'schema_missing';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('project_deletion_jobs', 'project_deletion_job_items')
      AND (c.relrowsecurity IS NOT TRUE OR c.relforcerowsecurity IS NOT TRUE)
  ) THEN
    RAISE EXCEPTION 'rls_not_forced';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'begin_project_deletion',
        'commit_project_deletion',
        'list_project_deletion_jobs',
        'project_deletion_job_summary',
        'project_deletion_copy_batch',
        'project_deletion_manifest_hash',
        'project_deletion_archive_destination_ok',
        'project_deletion_finish_archive',
        'project_deletion_finish_cleanup'
      )
      AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg = 'search_path=pg_catalog'
      )
  ) THEN
    RAISE EXCEPTION 'search_path';
  END IF;

  IF has_function_privilege('anon', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('public', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE') IS NOT TRUE
     OR has_function_privilege('service_role', 'public.commit_project_deletion(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE') IS NOT TRUE
     OR has_function_privilege('anon', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.project_deletion_copy_batch(uuid,integer)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.project_deletion_copy_batch(uuid,integer)', 'EXECUTE') IS NOT TRUE
     OR has_function_privilege('anon', 'public.project_deletion_archive_destination_ok(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.project_deletion_archive_destination_ok(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.project_deletion_archive_destination_ok(uuid)', 'EXECUTE')
  THEN
    RAISE EXCEPTION 'grants';
  END IF;

  SELECT pg_get_function_result(p.oid) INTO result_type
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'list_project_deletion_jobs';
  IF result_type ILIKE '%path%' OR result_type ILIKE '%snapshot%' OR result_type ILIKE '%email%' THEN
    RAISE EXCEPTION 'list_leaks';
  END IF;

  IF length(public.project_deletion_manifest_hash('vizium-a')) <> 64
     OR public.project_deletion_manifest_hash('vizium-a') IS NOT DISTINCT FROM public.project_deletion_manifest_hash('vizium-b') THEN
    RAISE EXCEPTION 'manifest_hash';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'deletion_archives'
      AND t.tgname = 'protect_deletion_archive_history'
      AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'archive_trigger';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000000', true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    PERFORM public.begin_project_deletion(NULL, '00000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'non_admin_begin';
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      NULL;
    WHEN OTHERS THEN
      PERFORM set_config('role', actor, true);
      RAISE EXCEPTION 'non_admin_begin_unexpected';
  END;
  BEGIN
    PERFORM public.project_deletion_copy_batch('00000000-0000-4000-8000-000000000001', 1);
    RAISE EXCEPTION 'authenticated_copy_batch';
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      NULL;
    WHEN OTHERS THEN
      PERFORM set_config('role', actor, true);
      RAISE EXCEPTION 'authenticated_copy_batch_unexpected';
  END;
  PERFORM set_config('role', actor, true);

  PERFORM set_config('role', 'service_role', true);
  BEGIN
    PERFORM public.begin_project_deletion(NULL, '00000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'service_begin';
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      NULL;
    WHEN OTHERS THEN
      PERFORM set_config('role', actor, true);
      RAISE EXCEPTION 'service_begin_unexpected';
  END;
  PERFORM set_config('role', actor, true);

  INSERT INTO public.project_deletion_jobs (
    project_id, operation_key, initiator_admin_id, status
  ) VALUES (
    gen_random_uuid(), 'vizium-deploy-selftest', gen_random_uuid(), 'archive_preparing'
  ) RETURNING id INTO job_id;

  BEGIN
    UPDATE public.project_deletion_jobs
    SET status = 'completed'
    WHERE id = job_id;
    RAISE EXCEPTION 'bad_transition_allowed';
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      NULL;
    WHEN OTHERS THEN
      RAISE EXCEPTION 'bad_transition_unexpected';
  END;

  item_id := gen_random_uuid();
  BEGIN
    INSERT INTO public.project_deletion_job_items (
      id, job_id, source_bucket, source_object_path, archive_object_path
    ) VALUES (
      item_id, job_id, 'project-files', 'fixture', 'rejected'
    );
    RAISE EXCEPTION 'path_not_rejected';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
    WHEN OTHERS THEN
      RAISE EXCEPTION 'path_reject_unexpected';
  END;

  IF EXISTS (
    SELECT 1 FROM public.project_deletion_jobs
    WHERE id = job_id AND status IS DISTINCT FROM 'archive_preparing'
  ) THEN
    RAISE EXCEPTION 'transition_mutated';
  END IF;
END $$;

ROLLBACK;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_jobs WHERE operation_key = 'vizium-deploy-selftest'
  ) THEN
    RAISE EXCEPTION 'fixture_left';
  END IF;
END $$;

SELECT 'PROJECT_DELETION_DEPLOY_SELFTEST_OK' AS project_deletion_deploy_selftest;
