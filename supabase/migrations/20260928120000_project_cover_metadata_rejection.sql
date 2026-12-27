-- projects.cover_url is the source class project_deletion_classify rejected.
-- Every reject predicate on that column is omitted the same way: the value is not
-- read, copied, deleted, or stored. The snapshot records only source and verdict.
-- A rejected path that belongs to another owner stays rejected and is not deleted.
-- An existing failed_manual_review job with no items and no archive can continue
-- on the same operation. A confirmed missing source is recorded as source_missing
-- and is not given an archive object. After commit that same stored bucket and key
-- is claimed for source cleanup. A missing object is success, and source_absent
-- keeps the cleaned item from requiring an archive object. This file does not
-- update live rows by itself.

BEGIN;

ALTER TABLE public.project_deletion_jobs
  ADD COLUMN IF NOT EXISTS cover_metadata_rejected boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.project_deletion_jobs.cover_metadata_rejected IS
  'projects.cover_url was rejected and omitted. The column stores the fact only.';

CREATE OR REPLACE FUNCTION public.project_deletion_guard_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF (
    OLD.status = 'archive_preparing' AND NEW.status IN (
      'archive_failed_retryable', 'ready_for_database_delete', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'archive_failed_retryable' AND NEW.status IN (
      'archive_preparing', 'ready_for_database_delete', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'ready_for_database_delete' AND NEW.status IN (
      'storage_cleanup_pending', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'storage_cleanup_pending' AND NEW.status IN (
      'storage_cleanup_failed_retryable', 'completed', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'storage_cleanup_failed_retryable' AND NEW.status IN (
      'storage_cleanup_pending', 'completed', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'failed_manual_review'
    AND NEW.status = 'archive_preparing'
    AND OLD.error_code = 'path_rejected'
    AND NEW.error_code IS NULL
    AND OLD.archive_id IS NULL
    AND NEW.archive_id IS NULL
    AND OLD.database_deleted_at IS NULL
    AND NEW.database_deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.project_deletion_job_items AS item WHERE item.job_id = OLD.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.deletion_archives AS archive
      WHERE archive.operation_key = OLD.operation_key
        AND archive.status <> 'FAILED'
    )
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'project_deletion_bad_transition' USING ERRCODE = 'P0001';
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_collect_sources(p_project_id uuid)
RETURNS TABLE(
  manifest jsonb,
  source_rejected boolean,
  bounds_exceeded boolean,
  cover_rejected boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_allowed uuid[];
  v_reject boolean := false;
  v_bounds boolean := false;
  v_cover boolean := false;
  v_count integer := 0;
  v_manifest jsonb := '[]'::jsonb;
  v_seen jsonb := '{}'::jsonb;
  v_key text;
  rec record;
  cls record;
BEGIN
  SELECT coalesce(array_agg(DISTINCT member_id), ARRAY[]::uuid[])
    INTO v_allowed
  FROM (
    SELECT client_id AS member_id FROM public.projects WHERE id = p_project_id
    UNION
    SELECT designer_id FROM public.projects WHERE id = p_project_id
    UNION
    SELECT uploader_id FROM public.files WHERE project_id = p_project_id
    UNION
    SELECT sender_id FROM public.messages WHERE project_id = p_project_id
  ) members
  WHERE member_id IS NOT NULL;

  FOR rec IN
    SELECT 'cover'::text AS source, cover_url AS raw
    FROM public.projects WHERE id = p_project_id
    UNION ALL
    SELECT 'image', image_url FROM public.projects WHERE id = p_project_id
    UNION ALL
    SELECT 'storage_path', storage_path FROM public.files WHERE project_id = p_project_id
    UNION ALL
    SELECT 'thumbnail', thumbnail_storage_path FROM public.files WHERE project_id = p_project_id
    UNION ALL
    SELECT 'url', url FROM public.files WHERE project_id = p_project_id
    UNION ALL
    SELECT 'questionnaire_designer', designer_file_url
    FROM public.project_questionnaires WHERE project_id = p_project_id
    UNION ALL
    SELECT 'questionnaire_client', client_response_url
    FROM public.project_questionnaires WHERE project_id = p_project_id
    UNION ALL
    SELECT 'attachment', attachment_url FROM public.messages WHERE project_id = p_project_id
    UNION ALL
    SELECT 'listing', name FROM storage.objects
    WHERE bucket_id IN ('project-files', 'chat-attachments')
      AND split_part(name, '/', 3) = p_project_id::text
      AND split_part(name, '/', 2) IN ('projects', 'chat')
  LOOP
    SELECT * INTO cls
    FROM public.project_deletion_classify(rec.raw, p_project_id, v_allowed);
    IF cls.verdict = 'reject' THEN
      IF rec.source = 'cover' THEN
        v_cover := true;
      ELSE
        v_reject := true;
      END IF;
    ELSIF cls.verdict = 'accept' THEN
      v_key := cls.bucket || '|' || cls.object_path;
      IF NOT (v_seen ? v_key) THEN
        IF v_count >= 5000 THEN
          v_bounds := true;
        ELSE
          v_seen := v_seen || jsonb_build_object(v_key, true);
          v_manifest := v_manifest || jsonb_build_array(
            jsonb_build_object('bucket', cls.bucket, 'path', cls.object_path)
          );
          v_count := v_count + 1;
        END IF;
      END IF;
    END IF;
  END LOOP;

  manifest := v_manifest;
  source_rejected := v_reject;
  bounds_exceeded := v_bounds;
  cover_rejected := v_cover;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.project_deletion_collect_sources(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.begin_project_deletion(
  p_request_id uuid,
  p_project_id uuid
) RETURNS TABLE(job_id uuid, status text, item_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  uid uuid;
  v_request public.deletion_requests%ROWTYPE;
  v_project_id uuid;
  v_job public.project_deletion_jobs%ROWTYPE;
  v_operation text;
  v_reject boolean := false;
  v_bounds boolean := false;
  v_cover boolean := false;
  v_count integer := 0;
  v_items integer := 0;
  v_manifest jsonb := '[]'::jsonb;
  v_resume boolean := false;
BEGIN
  uid := public.project_deletion_require_admin();
  IF p_request_id IS NULL AND p_project_id IS NULL THEN
    RAISE EXCEPTION 'project_deletion_bad_input' USING ERRCODE = '22023';
  END IF;

  IF p_request_id IS NOT NULL THEN
    SELECT * INTO v_request
    FROM public.deletion_requests
    WHERE id = p_request_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF v_request.request_kind IS DISTINCT FROM 'designer_project' THEN
      RAISE EXCEPTION 'project_deletion_wrong_kind' USING ERRCODE = 'P0001';
    END IF;
    IF v_request.target_project_id IS NULL
       OR (p_project_id IS NOT NULL AND p_project_id IS DISTINCT FROM v_request.target_project_id) THEN
      RAISE EXCEPTION 'project_deletion_mismatch' USING ERRCODE = 'P0001';
    END IF;
    v_project_id := v_request.target_project_id;
    v_operation := 'request:' || v_request.id::text;
  ELSE
    v_project_id := p_project_id;
    v_operation := 'admin:PROJECT:' || p_project_id::text;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('vizium-project-deletion'), hashtext(v_project_id::text));
  PERFORM 1 FROM public.projects WHERE id = v_project_id FOR UPDATE;

  SELECT j.* INTO v_job
  FROM public.project_deletion_jobs j
  WHERE (p_request_id IS NOT NULL AND j.deletion_request_id = p_request_id)
     OR j.operation_key = v_operation
     OR (j.project_id = v_project_id AND j.status <> 'completed')
  ORDER BY j.created_at
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_job.project_id IS DISTINCT FROM v_project_id THEN
      RAISE EXCEPTION 'project_deletion_mismatch' USING ERRCODE = 'P0001';
    END IF;
    SELECT count(*) INTO v_items
    FROM public.project_deletion_job_items i
    WHERE i.job_id = v_job.id;
    v_resume := v_job.status = 'failed_manual_review'
      AND v_job.error_code = 'path_rejected'
      AND v_job.database_deleted_at IS NULL
      AND v_job.archive_id IS NULL
      AND v_items = 0
      AND NOT EXISTS (
        SELECT 1 FROM public.deletion_archives archive
        WHERE archive.operation_key = v_job.operation_key
          AND archive.status <> 'FAILED'
      );
    IF v_resume THEN
      SELECT collected.manifest, collected.source_rejected, collected.bounds_exceeded, collected.cover_rejected
        INTO v_manifest, v_reject, v_bounds, v_cover
      FROM public.project_deletion_collect_sources(v_project_id) collected;
      IF v_reject OR v_bounds THEN
        job_id := v_job.id;
        status := v_job.status;
        item_count := 0;
        RETURN NEXT;
        RETURN;
      END IF;
      UPDATE public.project_deletion_jobs
      SET status = 'archive_preparing',
          error_code = NULL,
          cover_metadata_rejected = v_cover
      WHERE id = v_job.id;
      INSERT INTO public.project_deletion_job_items (
        id, job_id, source_bucket, source_object_path, archive_object_path
      )
      SELECT
        seeded.item_id,
        v_job.id,
        seeded.item ->> 'bucket',
        seeded.item ->> 'path',
        'jobs/' || v_job.id::text || '/' || seeded.item_id::text
      FROM (
        SELECT gen_random_uuid() AS item_id, value AS item
        FROM jsonb_array_elements(v_manifest)
      ) seeded;
      SELECT count(*) INTO v_count
      FROM public.project_deletion_job_items i
      WHERE i.job_id = v_job.id;
      job_id := v_job.id;
      status := 'archive_preparing';
      item_count := v_count;
      RETURN NEXT;
      RETURN;
    END IF;
    IF v_job.status = 'archive_failed_retryable' THEN
      UPDATE public.project_deletion_jobs
      SET status = 'archive_preparing', error_code = NULL
      WHERE id = v_job.id;
      v_job.status := 'archive_preparing';
    END IF;
    job_id := v_job.id;
    status := v_job.status;
    item_count := v_items;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_request_id IS NOT NULL AND v_request.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'project_deletion_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = v_project_id) THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT collected.manifest, collected.source_rejected, collected.bounds_exceeded, collected.cover_rejected
    INTO v_manifest, v_reject, v_bounds, v_cover
  FROM public.project_deletion_collect_sources(v_project_id) collected;

  INSERT INTO public.project_deletion_jobs (
    project_id, deletion_request_id, operation_key, initiator_admin_id, status, cover_metadata_rejected
  ) VALUES (
    v_project_id,
    p_request_id,
    v_operation,
    uid,
    'archive_preparing',
    false
  )
  RETURNING * INTO v_job;

  IF v_reject OR v_bounds THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review',
        error_code = CASE WHEN v_reject THEN 'path_rejected' ELSE 'bounds_exceeded' END,
        cover_metadata_rejected = false
    WHERE id = v_job.id;
    v_job.status := 'failed_manual_review';
    v_count := 0;
  ELSE
    UPDATE public.project_deletion_jobs
    SET cover_metadata_rejected = v_cover
    WHERE id = v_job.id;
    INSERT INTO public.project_deletion_job_items (
      id, job_id, source_bucket, source_object_path, archive_object_path
    )
    SELECT
      seeded.item_id,
      v_job.id,
      seeded.item ->> 'bucket',
      seeded.item ->> 'path',
      'jobs/' || v_job.id::text || '/' || seeded.item_id::text
    FROM (
      SELECT gen_random_uuid() AS item_id, value AS item
      FROM jsonb_array_elements(v_manifest)
    ) seeded;
    SELECT count(*) INTO v_count
    FROM public.project_deletion_job_items i
    WHERE i.job_id = v_job.id;
  END IF;

  job_id := v_job.id;
  status := v_job.status;
  item_count := v_count;
  RETURN NEXT;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'project_deletion_conflict' USING ERRCODE = 'P0001';
  WHEN check_violation THEN
    RAISE EXCEPTION 'project_deletion_bounds' USING ERRCODE = 'P0001';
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
  v_copied integer;
  v_missing integer;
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
  SELECT
    count(*) FILTER (WHERE status = 'copied'),
    count(*) FILTER (WHERE status = 'source_missing'),
    count(*)
  INTO v_copied, v_missing, v_items
  FROM public.project_deletion_job_items
  WHERE job_id = v_job.id;
  IF v_copied + v_missing IS DISTINCT FROM v_items THEN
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
  WHERE job_id = v_job.id
    AND status IS DISTINCT FROM 'source_missing';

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
      'storage_items', v_items,
      'source_missing_count', v_missing
    ),
    'manifest_sha256', v_checksum,
    'database_stage', 'committed'
  );
  IF v_job.cover_metadata_rejected THEN
    v_snapshot := v_snapshot || jsonb_build_object(
      'omitted_sources',
      jsonb_build_array(jsonb_build_object('source', 'cover', 'verdict', 'rejected'))
    );
  END IF;
  IF v_missing > 0 THEN
    v_snapshot := v_snapshot || jsonb_build_object(
      'missing_sources',
      (
        SELECT coalesce(jsonb_agg(
          jsonb_build_object('source', source_bucket, 'verdict', 'source_missing')
          ORDER BY source_bucket, id
        ), '[]'::jsonb)
        FROM public.project_deletion_job_items
        WHERE job_id = v_job.id
          AND status = 'source_missing'
      )
    );
  END IF;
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

ALTER TABLE public.project_deletion_job_items
  DROP CONSTRAINT project_deletion_job_items_status_check;
ALTER TABLE public.project_deletion_job_items
  ADD CONSTRAINT project_deletion_job_items_status_check CHECK (status IN (
    'pending', 'copied', 'copy_failed', 'cleaned', 'cleanup_failed', 'source_missing'
  ));

ALTER TABLE public.project_deletion_job_items
  ADD COLUMN IF NOT EXISTS source_absent boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.project_deletion_job_items.source_absent IS
  'Source was confirmed absent before cleanup. The column stores the fact only.';

CREATE OR REPLACE FUNCTION public.project_deletion_guard_item()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status = 'source_missing' OR OLD.source_absent IS TRUE THEN
    NEW.source_absent := true;
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF (
    OLD.status = 'pending' AND NEW.status IN ('copied', 'copy_failed', 'source_missing')
  ) OR (
    OLD.status = 'copy_failed' AND NEW.status IN ('copied', 'copy_failed', 'source_missing')
  ) OR (
    OLD.status = 'copied' AND NEW.status IN ('cleaned', 'cleanup_failed')
  ) OR (
    OLD.status = 'copied' AND NEW.status = 'copy_failed' AND NEW.error_code = 'archive_copy_failed'
  ) OR (
    OLD.status = 'source_missing' AND NEW.status IN ('cleaned', 'cleanup_failed')
  ) OR (
    OLD.status = 'cleanup_failed' AND NEW.status IN ('cleaned', 'cleanup_failed')
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'project_deletion_bad_transition' USING ERRCODE = 'P0001';
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_archive_destination_ok(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_items integer;
  v_bad_path integer;
  v_present integer;
  v_missing integer;
  v_other integer;
  v_confirmed integer;
  v_fake integer;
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

  SELECT
    count(*) FILTER (
      WHERE source_absent IS NOT TRUE
        AND status IN ('copied', 'cleaned', 'cleanup_failed')
    ),
    count(*) FILTER (
      WHERE source_absent IS TRUE
        AND status IN ('source_missing', 'cleaned', 'cleanup_failed')
    ),
    count(*) FILTER (
      WHERE NOT (
        (
          source_absent IS NOT TRUE
          AND status IN ('copied', 'cleaned', 'cleanup_failed')
        ) OR (
          source_absent IS TRUE
          AND status IN ('source_missing', 'cleaned', 'cleanup_failed')
        )
      )
    )
  INTO v_present, v_missing, v_other
  FROM public.project_deletion_job_items
  WHERE job_id = p_job_id;

  SELECT count(*) INTO v_confirmed
  FROM public.project_deletion_job_items i
  WHERE i.job_id = p_job_id
    AND i.source_absent IS NOT TRUE
    AND i.status IN ('copied', 'cleaned', 'cleanup_failed')
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'deletion-archive'
        AND o.name = i.archive_object_path
    );

  SELECT count(*) INTO v_fake
  FROM public.project_deletion_job_items i
  WHERE i.job_id = p_job_id
    AND i.source_absent IS TRUE
    AND EXISTS (
      SELECT 1
      FROM storage.objects o
      WHERE o.bucket_id = 'deletion-archive'
        AND o.name = i.archive_object_path
    );

  IF v_other > 0 OR v_present + v_missing IS DISTINCT FROM v_items
     OR v_confirmed IS DISTINCT FROM v_present OR v_fake > 0 THEN
    RETURN 'archive_incomplete';
  END IF;
  RETURN 'ok';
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

CREATE OR REPLACE FUNCTION public.project_deletion_mark_item_source_missing(
  p_item_id uuid,
  p_claim_token uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
  v_token uuid;
  v_until timestamptz;
BEGIN
  SELECT status, claim_token, claimed_until
    INTO v_status, v_token, v_until
  FROM public.project_deletion_job_items
  WHERE id = p_item_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'source_missing' THEN
    RETURN;
  END IF;
  IF v_status NOT IN ('pending', 'copy_failed')
     OR v_token IS DISTINCT FROM p_claim_token
     OR v_until IS NULL
     OR v_until < clock_timestamp() THEN
    RAISE EXCEPTION 'project_deletion_claim_lost' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing',
      error_code = 'source_missing',
      claimed_until = NULL,
      claim_token = NULL
  WHERE id = p_item_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_abort_archive_attempt(p_job_id uuid)
RETURNS TABLE(archive_object_path text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_job public.project_deletion_jobs%ROWTYPE;
BEGIN
  SELECT * INTO v_job
  FROM public.project_deletion_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_job.archive_id IS NOT NULL OR v_job.database_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  IF v_job.status NOT IN ('archive_preparing', 'archive_failed_retryable') THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.project_deletion_job_items
  SET claimed_until = NULL,
      claim_token = NULL
  WHERE job_id = p_job_id
    AND status IN ('pending', 'copy_failed');
  RETURN QUERY
  UPDATE public.project_deletion_job_items AS item
  SET status = 'copy_failed',
      error_code = 'archive_copy_failed',
      claimed_until = NULL,
      claim_token = NULL
  WHERE item.job_id = p_job_id
    AND item.status = 'copied'
    AND item.archive_object_path = 'jobs/' || p_job_id::text || '/' || item.id::text
  RETURNING item.archive_object_path;
  UPDATE public.project_deletion_jobs
  SET status = 'archive_failed_retryable',
      error_code = 'archive_copy_failed'
  WHERE id = p_job_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_cleanup_batch(
  p_job_id uuid,
  p_limit integer
) RETURNS TABLE(
  item_id uuid,
  source_bucket text,
  source_object_path text,
  claim_token uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'project_deletion_bad_input' USING ERRCODE = '22023';
  END IF;
  SELECT status INTO v_status
  FROM public.project_deletion_jobs
  WHERE id = p_job_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'storage_cleanup_failed_retryable' THEN
    UPDATE public.project_deletion_jobs
    SET status = 'storage_cleanup_pending', error_code = NULL
    WHERE id = p_job_id;
  ELSIF v_status IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT i.id
    FROM public.project_deletion_job_items i
    WHERE i.job_id = p_job_id
      AND i.status IN ('copied', 'cleanup_failed', 'source_missing')
      AND (i.claimed_until IS NULL OR i.claimed_until < clock_timestamp())
    ORDER BY i.created_at, i.id
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.project_deletion_job_items i
  SET claimed_until = clock_timestamp() + interval '2 minutes',
      claim_token = gen_random_uuid()
  FROM picked
  WHERE i.id = picked.id
  RETURNING i.id, i.source_bucket, i.source_object_path, i.claim_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_mark_item_cleaned(
  p_item_id uuid,
  p_claim_token uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
  v_token uuid;
  v_until timestamptz;
BEGIN
  SELECT status, claim_token, claimed_until
    INTO v_status, v_token, v_until
  FROM public.project_deletion_job_items
  WHERE id = p_item_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'cleaned' THEN
    RETURN;
  END IF;
  IF v_status NOT IN ('copied', 'cleanup_failed', 'source_missing')
     OR v_token IS DISTINCT FROM p_claim_token
     OR v_until IS NULL
     OR v_until < clock_timestamp() THEN
    RAISE EXCEPTION 'project_deletion_claim_lost' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'cleaned', error_code = NULL, claimed_until = NULL, claim_token = NULL
  WHERE id = p_item_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_mark_item_cleanup_failed(
  p_item_id uuid,
  p_claim_token uuid,
  p_error_code text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_code text := public.project_deletion_error_code(p_error_code);
  v_job uuid;
  v_retry integer;
  v_status text;
  v_token uuid;
  v_until timestamptz;
BEGIN
  SELECT job_id, retry_count, status, claim_token, claimed_until
    INTO v_job, v_retry, v_status, v_token, v_until
  FROM public.project_deletion_job_items
  WHERE id = p_item_id
  FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('copied', 'cleanup_failed', 'source_missing') THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_token IS DISTINCT FROM p_claim_token
     OR v_until IS NULL
     OR v_until < clock_timestamp() THEN
    RAISE EXCEPTION 'project_deletion_claim_lost' USING ERRCODE = 'P0001';
  END IF;
  IF v_code IN ('bucket_rejected', 'path_rejected') THEN
    UPDATE public.project_deletion_job_items
    SET status = 'cleanup_failed',
        error_code = v_code,
        claimed_until = NULL,
        claim_token = NULL
    WHERE id = p_item_id;
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = v_code
    WHERE id = v_job
      AND status IN ('storage_cleanup_pending', 'storage_cleanup_failed_retryable');
    RETURN;
  END IF;
  IF v_retry >= 8 THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = 'retry_exhausted'
    WHERE id = v_job
      AND status IN ('storage_cleanup_pending', 'storage_cleanup_failed_retryable');
    RETURN;
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'cleanup_failed',
      error_code = v_code,
      retry_count = retry_count + 1,
      claimed_until = NULL,
      claim_token = NULL
  WHERE id = p_item_id;
END;
$$;

REVOKE ALL ON FUNCTION public.project_deletion_archive_destination_ok(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_mark_item_source_missing(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.project_deletion_abort_archive_attempt(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.project_deletion_mark_item_source_missing(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_abort_archive_attempt(uuid) TO service_role;

COMMIT;
