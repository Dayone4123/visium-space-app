-- Fail closed unless every item has a real object in deletion-archive.
-- Does not update existing jobs, archives, items, or Storage objects.
-- storage-api v1.60.4 writes storage.objects before the copy response,
-- so this check does not add a consistency retry.

BEGIN;

CREATE OR REPLACE FUNCTION public.project_deletion_archive_destination_ok(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_items integer;
  v_bad_path integer;
  v_not_copied integer;
  v_confirmed integer;
BEGIN
  SELECT count(*) INTO v_items
  FROM public.project_deletion_job_items
  WHERE job_id = p_job_id;
  IF v_items < 1 THEN
    RETURN 'archive_incomplete';
  END IF;

  SELECT count(*) INTO v_bad_path
  FROM public.project_deletion_job_items i
  WHERE i.job_id = p_job_id
    AND (
      i.source_bucket NOT IN ('project-files', 'chat-attachments')
      OR i.archive_object_path IS DISTINCT FROM ('jobs/' || p_job_id::text || '/' || i.id::text)
    );
  IF v_bad_path > 0 THEN
    RETURN 'path_rejected';
  END IF;

  SELECT count(*) INTO v_not_copied
  FROM public.project_deletion_job_items
  WHERE job_id = p_job_id
    AND status NOT IN ('copied', 'cleaned', 'cleanup_failed');

  SELECT count(*) INTO v_confirmed
  FROM public.project_deletion_job_items i
  WHERE i.job_id = p_job_id
    AND i.status IN ('copied', 'cleaned', 'cleanup_failed')
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'deletion-archive'
        AND o.name = i.archive_object_path
    );

  IF v_not_copied > 0 OR v_confirmed IS DISTINCT FROM v_items THEN
    RETURN 'archive_incomplete';
  END IF;
  RETURN 'ok';
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_finish_archive(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
  v_pending integer;
  v_failed integer;
  v_guard text;
BEGIN
  SELECT status INTO v_status
  FROM public.project_deletion_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'ready_for_database_delete' THEN
    RETURN v_status;
  END IF;
  IF v_status NOT IN ('archive_preparing', 'archive_failed_retryable') THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  SELECT
    count(*) FILTER (WHERE status IN ('pending', 'copy_failed')),
    count(*) FILTER (WHERE status = 'copy_failed')
  INTO v_pending, v_failed
  FROM public.project_deletion_job_items
  WHERE job_id = p_job_id;
  IF v_failed > 0 THEN
    UPDATE public.project_deletion_jobs
    SET status = 'archive_failed_retryable',
        error_code = 'storage_unavailable',
        retry_count = retry_count + 1
    WHERE id = p_job_id;
    RETURN 'archive_failed_retryable';
  END IF;
  IF v_pending > 0 THEN
    RAISE EXCEPTION 'project_deletion_archive_incomplete' USING ERRCODE = 'P0001';
  END IF;
  v_guard := public.project_deletion_archive_destination_ok(p_job_id);
  IF v_guard IS DISTINCT FROM 'ok' THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review',
        error_code = CASE WHEN v_guard = 'path_rejected' THEN 'path_rejected' ELSE 'archive_copy_failed' END
    WHERE id = p_job_id;
    RETURN 'failed_manual_review';
  END IF;
  UPDATE public.project_deletion_jobs
  SET status = 'ready_for_database_delete',
      error_code = NULL,
      archive_ready_at = coalesce(archive_ready_at, now())
  WHERE id = p_job_id;
  RETURN 'ready_for_database_delete';
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_project_deletion(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  uid uuid;
  v_job public.project_deletion_jobs%ROWTYPE;
  v_request public.deletion_requests%ROWTYPE;
  v_owner uuid;
  v_archive uuid;
  v_files integer;
  v_messages integer;
  v_comments integer;
  v_questions integer;
  v_targets integer;
  v_items integer;
  v_checksum text;
  v_snapshot jsonb;
  v_guard text;
BEGIN
  uid := public.project_deletion_require_admin();
  SELECT * INTO v_job
  FROM public.project_deletion_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vizium-project-deletion'), hashtext(v_job.project_id::text));

  IF v_job.status IN (
    'storage_cleanup_pending',
    'storage_cleanup_failed_retryable',
    'completed'
  ) THEN
    RETURN v_job.status;
  END IF;
  IF v_job.status IS DISTINCT FROM 'ready_for_database_delete' THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = v_job.id AND status IS DISTINCT FROM 'copied'
  ) THEN
    RAISE EXCEPTION 'project_deletion_archive_incomplete' USING ERRCODE = 'P0001';
  END IF;
  v_guard := public.project_deletion_archive_destination_ok(v_job.id);
  IF v_guard IS DISTINCT FROM 'ok' THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review',
        error_code = CASE WHEN v_guard = 'path_rejected' THEN 'path_rejected' ELSE 'archive_copy_failed' END
    WHERE id = v_job.id;
    RETURN 'failed_manual_review';
  END IF;

  PERFORM 1 FROM public.projects WHERE id = v_job.project_id FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = 'project_missing'
    WHERE id = v_job.id;
    RETURN 'failed_manual_review';
  END IF;

  IF v_job.deletion_request_id IS NOT NULL THEN
    SELECT * INTO v_request
    FROM public.deletion_requests
    WHERE id = v_job.deletion_request_id
    FOR UPDATE;
    IF NOT FOUND OR v_request.target_project_id IS DISTINCT FROM v_job.project_id THEN
      RAISE EXCEPTION 'project_deletion_mismatch' USING ERRCODE = 'P0001';
    END IF;
    IF v_request.request_kind IS DISTINCT FROM 'designer_project'
       OR v_request.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'project_deletion_not_pending' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT count(*) INTO v_files FROM public.files WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_messages FROM public.messages WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_comments
  FROM public.file_comments fc
  JOIN public.files f ON f.id = fc.file_id
  WHERE f.project_id = v_job.project_id;
  SELECT count(*) INTO v_questions
  FROM public.project_questionnaires WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_targets
  FROM public.registration_notify_targets WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_items
  FROM public.project_deletion_job_items WHERE job_id = v_job.id;
  IF v_files > 100000 OR v_messages > 100000 OR v_comments > 100000
     OR v_questions > 100000 OR v_targets > 100000 OR v_items > 5000 THEN
    RAISE EXCEPTION 'project_deletion_bounds' USING ERRCODE = 'P0001';
  END IF;
  SELECT public.project_deletion_manifest_hash(
    coalesce(string_agg(source_bucket || '|' || source_object_path, E'\n' ORDER BY source_bucket, source_object_path), '')
  )
    INTO v_checksum
  FROM public.project_deletion_job_items
  WHERE job_id = v_job.id;

  SELECT coalesce(client_id, designer_id) INTO v_owner
  FROM public.projects WHERE id = v_job.project_id;

  v_snapshot := jsonb_build_object(
    'operation', 'project_delete',
    'job_id', v_job.id,
    'request_id', v_job.deletion_request_id,
    'project_id', v_job.project_id,
    'actor_id', uid,
    'counts', jsonb_build_object(
      'files', v_files,
      'messages', v_messages,
      'comments', v_comments,
      'questionnaires', v_questions,
      'notify_targets', v_targets,
      'storage_items', v_items
    ),
    'manifest_sha256', v_checksum,
    'database_stage', 'committed'
  );
  IF octet_length(v_snapshot::text) > 4096 THEN
    RAISE EXCEPTION 'project_deletion_bounds' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.deletion_archives (
    request_id, kind, target_user_id, target_project_id, entity_type, entity_id,
    performed_by, operation_key, status, snapshot
  ) VALUES (
    v_job.deletion_request_id,
    CASE WHEN v_job.deletion_request_id IS NULL THEN 'admin_project' ELSE 'designer_project' END,
    v_owner,
    v_job.project_id,
    'PROJECT',
    v_job.project_id::text,
    uid,
    v_job.operation_key,
    'ARCHIVED',
    v_snapshot
  )
  RETURNING id INTO v_archive;

  INSERT INTO public.admin_audit_log (admin_id, action_type, target_user_id, metadata)
  VALUES (
    uid,
    'DELETE',
    v_owner,
    jsonb_build_object('source', 'project_deletion_job', 'job_id', v_job.id)
  );

  DELETE FROM public.file_comments fc
  USING public.files f
  WHERE fc.file_id = f.id
    AND f.project_id = v_job.project_id;

  DELETE FROM public.files WHERE project_id = v_job.project_id;
  DELETE FROM public.messages WHERE project_id = v_job.project_id;
  DELETE FROM public.project_questionnaires WHERE project_id = v_job.project_id;
  DELETE FROM public.registration_notify_targets WHERE project_id = v_job.project_id;
  DELETE FROM public.projects WHERE id = v_job.project_id;

  IF v_job.deletion_request_id IS NOT NULL THEN
    UPDATE public.deletion_requests
    SET status = 'approved'
    WHERE id = v_job.deletion_request_id
      AND status = 'pending';
  END IF;

  UPDATE public.project_deletion_jobs
  SET status = 'storage_cleanup_pending',
      archive_id = v_archive,
      error_code = NULL,
      database_deleted_at = now()
  WHERE id = v_job.id;
  RETURN 'storage_cleanup_pending';
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_finish_cleanup(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_job public.project_deletion_jobs%ROWTYPE;
  v_open integer;
  v_guard text;
BEGIN
  SELECT * INTO v_job
  FROM public.project_deletion_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_job.status = 'completed' THEN
    RETURN 'completed';
  END IF;
  IF v_job.status NOT IN ('storage_cleanup_pending', 'storage_cleanup_failed_retryable') THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_open
  FROM public.project_deletion_job_items
  WHERE job_id = v_job.id
    AND status IS DISTINCT FROM 'cleaned';
  IF v_open > 0 THEN
    UPDATE public.project_deletion_jobs
    SET status = 'storage_cleanup_failed_retryable',
        error_code = 'storage_unavailable',
        retry_count = retry_count + 1
    WHERE id = v_job.id;
    RETURN 'storage_cleanup_failed_retryable';
  END IF;
  v_guard := public.project_deletion_archive_destination_ok(v_job.id);
  IF v_guard IS DISTINCT FROM 'ok' THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review',
        error_code = CASE WHEN v_guard = 'path_rejected' THEN 'path_rejected' ELSE 'archive_copy_failed' END
    WHERE id = v_job.id;
    RETURN 'failed_manual_review';
  END IF;
  IF v_job.archive_id IS NOT NULL THEN
    UPDATE public.deletion_archives
    SET status = 'COMPLETED'
    WHERE id = v_job.archive_id
      AND status = 'ARCHIVED';
  END IF;
  UPDATE public.project_deletion_jobs
  SET status = 'completed',
      error_code = NULL,
      completed_at = coalesce(completed_at, now())
  WHERE id = v_job.id;
  RETURN 'completed';
END;
$$;

REVOKE ALL ON FUNCTION public.project_deletion_archive_destination_ok(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_finish_archive(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.commit_project_deletion(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.project_deletion_finish_cleanup(uuid) TO service_role;

COMMIT;
