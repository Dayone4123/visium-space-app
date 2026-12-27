-- Empty projects retain archive/tombstone and audit. No existing jobs are executed or reset.
BEGIN;
CREATE OR REPLACE FUNCTION public.project_deletion_collect_sources(p_project_id uuid)
 RETURNS TABLE(manifest jsonb, source_rejected boolean, bounds_exceeded boolean, cover_rejected boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
    UNION
    SELECT v.uploader_id FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id=p_project_id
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
    SELECT 'version_storage', v.storage_path FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id=p_project_id
    UNION ALL
    SELECT 'version_thumbnail', v.thumbnail_storage_path FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id=p_project_id
    UNION ALL
    SELECT 'version_url', v.url FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id=p_project_id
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
$function$;

CREATE OR REPLACE FUNCTION public.project_deletion_archive_destination_ok(p_job_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  v_items integer;
  v_project uuid;
  v_sources record;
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
  SELECT project_id INTO v_project FROM public.project_deletion_jobs WHERE id=p_job_id;
  IF v_project IS NULL THEN RETURN 'archive_incomplete'; END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id=v_project) THEN
    SELECT * INTO v_sources FROM public.project_deletion_collect_sources(v_project);
    IF v_sources.source_rejected OR v_sources.bounds_exceeded THEN RETURN 'path_rejected'; END IF;
    -- Every current source must be accounted for, even when a version was added after begin.
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_sources.manifest) s
      WHERE NOT EXISTS (SELECT 1 FROM public.project_deletion_job_items i
        WHERE i.job_id=p_job_id AND i.source_bucket=s->>'bucket' AND i.source_object_path=s->>'path'))
    THEN RETURN 'archive_incomplete'; END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.project_deletion_jobs j
    JOIN public.deletion_archives a ON a.id=j.archive_id
    WHERE j.id=p_job_id AND j.database_deleted_at IS NOT NULL
      AND a.operation_key=j.operation_key AND a.entity_type='PROJECT'
      AND a.entity_id=j.project_id::text AND a.status IN ('ARCHIVED','COMPLETED')) THEN
    RETURN 'archive_incomplete';
  END IF;
  -- Zero objects is valid only after checking the real project or its committed tombstone.
  -- Non-empty manifests still pass the full object/status verification below.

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
$function$;

CREATE OR REPLACE FUNCTION public.project_deletion_guard_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
    AND OLD.error_code IN ('path_rejected', 'archive_copy_failed')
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
$function$;

CREATE OR REPLACE FUNCTION public.begin_project_deletion(p_request_id uuid, p_project_id uuid)
 RETURNS TABLE(job_id uuid, status text, item_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
      AND v_job.error_code IN ('path_rejected', 'archive_copy_failed')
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
$function$;

COMMIT;
