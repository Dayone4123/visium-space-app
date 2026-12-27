-- Edge adapter contract for project deletion. Synthetic rows, then ROLLBACK.
-- Checks RPC names, argument types, safe return shapes, and claim ownership.

BEGIN;

INSERT INTO public.profiles (id, role) VALUES
  ('d1111111-1111-4111-8111-111111111111', 'ADMIN'),
  ('d2222222-2222-4222-8222-222222222222', 'DESIGNER'),
  ('d3333333-3333-4333-8333-333333333333', 'CLIENT');

INSERT INTO public.projects (id, client_id, designer_id) VALUES (
  'd5555555-5555-4555-8555-555555555555',
  'd3333333-3333-4333-8333-333333333333',
  'd2222222-2222-4222-8222-222222222222'
);

INSERT INTO public.files (id, project_id, storage_path, uploader_id) VALUES (
  'd7777777-7777-4777-8777-777777777777',
  'd5555555-5555-4555-8555-555555555555',
  'd3333333-3333-4333-8333-333333333333/projects/d5555555-5555-4555-8555-555555555555/COVER/keep',
  'd2222222-2222-4222-8222-222222222222'
);

DO $$
DECLARE
  admin uuid := 'd1111111-1111-4111-8111-111111111111';
  project uuid := 'd5555555-5555-4555-8555-555555555555';
  job uuid;
  item uuid;
  token uuid;
  seen text;
  result_type text;
BEGIN
  IF to_regprocedure('public.begin_project_deletion(uuid,uuid)') IS NULL
     OR to_regprocedure('public.commit_project_deletion(uuid)') IS NULL
     OR to_regprocedure('public.project_deletion_job_summary(uuid)') IS NULL
     OR to_regprocedure('public.project_deletion_copy_batch(uuid,integer)') IS NULL
     OR to_regprocedure('public.project_deletion_cleanup_batch(uuid,integer)') IS NULL
     OR to_regprocedure('public.project_deletion_mark_item_copied(uuid,uuid)') IS NULL
     OR to_regprocedure('public.project_deletion_mark_item_copy_failed(uuid,uuid,text)') IS NULL
     OR to_regprocedure('public.project_deletion_mark_item_cleaned(uuid,uuid)') IS NULL
     OR to_regprocedure('public.project_deletion_mark_item_cleanup_failed(uuid,uuid,text)') IS NULL
     OR to_regprocedure('public.project_deletion_finish_archive(uuid)') IS NULL
     OR to_regprocedure('public.project_deletion_finish_cleanup(uuid)') IS NULL
     OR to_regprocedure('public.project_deletion_mark_item_copied(uuid)') IS NOT NULL
  THEN
    RAISE EXCEPTION 'contract_signatures';
  END IF;

  SELECT pg_get_function_result(p.oid) INTO result_type
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'begin_project_deletion';
  IF result_type ILIKE '%path%' OR result_type ILIKE '%bucket%' THEN
    RAISE EXCEPTION 'contract_begin_leaks';
  END IF;

  SELECT pg_get_function_result(p.oid) INTO result_type
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'project_deletion_job_summary';
  IF result_type ILIKE '%path%' OR result_type ILIKE '%bucket%' OR result_type NOT ILIKE '%error_code%' THEN
    RAISE EXCEPTION 'contract_summary_shape';
  END IF;

  SELECT pg_get_function_result(p.oid) INTO result_type
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'project_deletion_copy_batch';
  IF result_type NOT ILIKE '%claim_token%' THEN
    RAISE EXCEPTION 'contract_claim_column';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', admin::text, true);
  SELECT b.job_id INTO job FROM public.begin_project_deletion(NULL, project) b;
  SELECT s.status INTO seen FROM public.project_deletion_job_summary(job) s;
  IF seen IS DISTINCT FROM 'archive_preparing' THEN
    RAISE EXCEPTION 'contract_begin_status';
  END IF;

  SELECT b.item_id, b.claim_token INTO item, token
  FROM public.project_deletion_copy_batch(job, 25) b;
  IF item IS NULL OR token IS NULL THEN
    RAISE EXCEPTION 'contract_claim';
  END IF;

  BEGIN
    PERFORM public.project_deletion_mark_item_copied(item, '00000000-0000-4000-8000-000000000099');
    RAISE EXCEPTION 'contract_token_not_enforced';
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM IS DISTINCT FROM 'project_deletion_claim_lost' THEN
        RAISE EXCEPTION 'contract_token_code';
      END IF;
  END;

  PERFORM public.project_deletion_mark_item_copy_failed(item, token, 'archive_source_missing');
  SELECT status INTO seen FROM public.project_deletion_jobs WHERE id = job;
  IF to_regprocedure('public.list_project_deletion_jobs(integer,timestamptz)') IS NULL
     OR has_function_privilege('anon', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE')
     OR has_function_privilege('public', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE') IS NOT TRUE
  THEN
    RAISE EXCEPTION 'contract_list_grants';
  END IF;
  SELECT pg_get_function_result(p.oid) INTO result_type
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'list_project_deletion_jobs';
  IF result_type ILIKE '%path%' OR result_type ILIKE '%snapshot%' OR result_type ILIKE '%email%' THEN
    RAISE EXCEPTION 'contract_list_leaks';
  END IF;

  IF seen IS DISTINCT FROM 'failed_manual_review' THEN
    RAISE EXCEPTION 'contract_manual_review';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.list_project_deletion_jobs(20, NULL) l
    WHERE l.job_id = job
      AND l.project_id = project
      AND l.request_id IS NULL
      AND l.status = 'failed_manual_review'
      AND l.can_continue IS FALSE
      AND l.error_code = 'archive_source_missing'
  ) THEN
    RAISE EXCEPTION 'contract_list_row';
  END IF;
  BEGIN
    PERFORM * FROM public.list_project_deletion_jobs(51, NULL);
    RAISE EXCEPTION 'contract_list_limit';
  EXCEPTION
    WHEN SQLSTATE '22023' THEN
      NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', 'd2222222-2222-4222-8222-222222222222', true);
  BEGIN
    PERFORM * FROM public.list_project_deletion_jobs(20, NULL);
    RAISE EXCEPTION 'contract_list_non_admin';
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      NULL;
  END;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = project) IS NOT TRUE THEN
    RAISE EXCEPTION 'contract_deleted_early';
  END IF;
END $$;

ROLLBACK;
