BEGIN TRANSACTION READ ONLY;

WITH bounds AS (
  SELECT
    timestamptz '2026-09-28 05:00:00+00' AS win_start,
    timestamptz '2026-09-28 06:30:00+00' AS win_end,
    timestamptz '2026-09-28 00:00:00+00' AS day_start,
    timestamptz '2026-09-29 00:00:00+00' AS day_end
),
prefixes AS (
  SELECT
    split_part(objects.name, '/', 1) AS prefix,
    objects.created_at
  FROM storage.objects AS objects
  WHERE objects.bucket_id = 'deletion-archive'
),
classified AS (
  SELECT
    prefixes.prefix,
    prefixes.prefix ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' AS is_uuid,
    EXISTS (
      SELECT 1
      FROM public.deletion_archives AS archives
      WHERE archives.id::text = prefixes.prefix
    ) AS linked,
    prefixes.created_at
  FROM prefixes
),
window_objects AS (
  SELECT classified.prefix, classified.is_uuid, classified.linked
  FROM classified
  CROSS JOIN bounds
  WHERE classified.created_at >= bounds.win_start
    AND classified.created_at < bounds.win_end
),
project_window AS (
  SELECT jobs.id
  FROM public.project_deletion_jobs AS jobs
  JOIN public.deletion_requests AS requests ON requests.id = jobs.deletion_request_id
  CROSS JOIN bounds
  WHERE requests.request_kind = 'designer_project'
    AND jobs.created_at >= bounds.win_start
    AND jobs.created_at < bounds.win_end
),
project_day AS (
  SELECT jobs.created_at
  FROM public.project_deletion_jobs AS jobs
  JOIN public.deletion_requests AS requests ON requests.id = jobs.deletion_request_id
  CROSS JOIN bounds
  WHERE requests.request_kind = 'designer_project'
    AND jobs.created_at >= bounds.day_start
    AND jobs.created_at < bounds.day_end
),
project_day_one AS (
  SELECT project_day.created_at
  FROM project_day
  WHERE (SELECT count(*) FROM project_day) = 1
),
project_one AS (
  SELECT jobs.*
  FROM public.project_deletion_jobs AS jobs
  WHERE (SELECT count(*) FROM project_window) = 1
    AND jobs.id IN (SELECT id FROM project_window)
),
project_request AS (
  SELECT requests.*
  FROM public.deletion_requests AS requests
  JOIN project_one ON project_one.deletion_request_id = requests.id
),
project_labels AS (
  SELECT
    CASE project_one.status
      WHEN 'archive_preparing' THEN 'archive_preparing'
      WHEN 'archive_failed_retryable' THEN 'archive_failed_retryable'
      WHEN 'ready_for_database_delete' THEN 'ready_for_database_delete'
      WHEN 'storage_cleanup_pending' THEN 'storage_cleanup_pending'
      WHEN 'storage_cleanup_failed_retryable' THEN 'storage_cleanup_failed_retryable'
      WHEN 'failed_manual_review' THEN 'failed_manual_review'
      WHEN 'completed' THEN 'completed'
      ELSE 'unrecognized'
    END AS job_status,
    CASE
      WHEN project_one.error_code IS NULL THEN 'none'
      WHEN project_one.error_code = 'path_rejected' THEN 'path_rejected'
      WHEN project_one.error_code = 'bounds_exceeded' THEN 'bounds_exceeded'
      WHEN project_one.error_code = 'storage_unavailable' THEN 'storage_unavailable'
      WHEN project_one.error_code = 'archive_copy_failed' THEN 'archive_copy_failed'
      WHEN project_one.error_code = 'project_missing' THEN 'project_missing'
      WHEN project_one.error_code = 'retry_exhausted' THEN 'retry_exhausted'
      WHEN project_one.error_code = 'archive_source_missing' THEN 'archive_source_missing'
      WHEN project_one.error_code = 'archive_conflict' THEN 'archive_conflict'
      WHEN project_one.error_code = 'bucket_rejected' THEN 'bucket_rejected'
      WHEN project_one.error_code = 'job_manual_review' THEN 'job_manual_review'
      ELSE 'unrecognized'
    END AS job_error,
    CASE
      WHEN project_one.database_deleted_at IS NULL THEN '0'
      ELSE '1'
    END AS database_deleted,
    CASE
      WHEN project_one.created_at IS NULL THEN 'none'
      WHEN abs(floor(extract(epoch FROM (project_one.created_at - bounds.win_start)) / 60)) > 999999 THEN 'none'
      ELSE floor(extract(epoch FROM (project_one.created_at - bounds.win_start)) / 60)::bigint::text
    END AS created_minute,
    CASE
      WHEN project_one.updated_at IS NULL THEN 'none'
      WHEN abs(floor(extract(epoch FROM (project_one.updated_at - bounds.win_start)) / 60)) > 999999 THEN 'none'
      ELSE floor(extract(epoch FROM (project_one.updated_at - bounds.win_start)) / 60)::bigint::text
    END AS updated_minute
  FROM project_one
  CROSS JOIN bounds
),
project_archives AS (
  SELECT DISTINCT archives.id, archives.status, archives.kind, archives.entity_type, archives.target_user_id
  FROM public.deletion_archives AS archives
  JOIN project_one ON archives.id = project_one.archive_id
    OR (
      archives.request_id = project_one.deletion_request_id
      AND archives.created_at >= (SELECT win_start FROM bounds)
      AND archives.created_at < (SELECT win_end FROM bounds)
    )
),
project_archive_one AS (
  SELECT archives.*
  FROM public.deletion_archives AS archives
  WHERE (SELECT count(*) FROM project_archives) = 1
    AND archives.id IN (SELECT id FROM project_archives)
),
project_owner AS (
  SELECT COALESCE(
    (SELECT COALESCE(projects.client_id, projects.designer_id)
     FROM public.projects AS projects
     JOIN project_one ON projects.id = project_one.project_id),
    (SELECT target_user_id FROM project_archive_one)
  ) AS user_id
),
client_clicks AS (
  SELECT audit_log.id, audit_log.created_at, audit_log.target_user_id, audit_log.metadata
  FROM public.admin_audit_log AS audit_log
  CROSS JOIN bounds
  WHERE audit_log.action_type = 'DELETE'
    AND audit_log.created_at >= bounds.win_start
    AND audit_log.created_at < bounds.win_end
    AND audit_log.metadata->>'source' = 'deletion_request'
    AND audit_log.metadata->>'kind' = 'designer_client'
),
client_matched AS (
  SELECT
    client_clicks.created_at,
    client_clicks.target_user_id,
    requests.id AS request_id,
    requests.user_id,
    requests.requester_id,
    requests.status AS request_status
  FROM client_clicks
  JOIN public.deletion_requests AS requests
    ON requests.request_kind = 'designer_client'
   AND client_clicks.metadata->>'requestId' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
   AND lower(requests.id::text) = lower(client_clicks.metadata->>'requestId')
   AND requests.user_id IS NOT DISTINCT FROM client_clicks.target_user_id
),
client_one AS (
  SELECT client_matched.*
  FROM client_matched
  WHERE (SELECT count(*) FROM client_clicks) = 1
    AND (SELECT count(*) FROM client_matched) = 1
),
client_day_clicks AS (
  SELECT audit_log.created_at, audit_log.target_user_id, audit_log.metadata
  FROM public.admin_audit_log AS audit_log
  CROSS JOIN bounds
  WHERE audit_log.action_type = 'DELETE'
    AND audit_log.created_at >= bounds.day_start
    AND audit_log.created_at < bounds.day_end
    AND audit_log.metadata->>'source' = 'deletion_request'
    AND audit_log.metadata->>'kind' = 'designer_client'
),
client_day_matched AS (
  SELECT client_day_clicks.created_at
  FROM client_day_clicks
  JOIN public.deletion_requests AS requests
    ON requests.request_kind = 'designer_client'
   AND client_day_clicks.metadata->>'requestId' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
   AND lower(requests.id::text) = lower(client_day_clicks.metadata->>'requestId')
   AND requests.user_id IS NOT DISTINCT FROM client_day_clicks.target_user_id
),
client_day_one AS (
  SELECT client_day_matched.created_at
  FROM client_day_matched
  WHERE (SELECT count(*) FROM client_day_clicks) = 1
    AND (SELECT count(*) FROM client_day_matched) = 1
),
client_archives AS (
  SELECT archives.id, archives.status, archives.kind, archives.entity_type, archives.created_at, archives.snapshot
  FROM public.deletion_archives AS archives
  JOIN client_one ON archives.request_id = client_one.request_id
  CROSS JOIN bounds
  WHERE archives.created_at >= bounds.win_start
    AND archives.created_at < bounds.win_end
),
client_archive_one AS (
  SELECT archives.*
  FROM public.deletion_archives AS archives
  WHERE (SELECT count(*) FROM client_archives) = 1
    AND archives.id IN (SELECT id FROM client_archives)
),
facts AS (
  SELECT 'project_candidate_count' AS key, (SELECT count(*)::text FROM project_window) AS value
  UNION ALL SELECT 'client_candidate_count', CASE
    WHEN (SELECT count(*) FROM client_clicks) = 1 AND (SELECT count(*) FROM client_matched) = 1 THEN '1'
    WHEN (SELECT count(*) FROM client_clicks) <> 1 THEN (SELECT count(*)::text FROM client_clicks)
    ELSE (SELECT count(*)::text FROM client_matched)
  END
  UNION ALL SELECT 'project_day_candidates', (SELECT count(*)::text FROM project_day)
  UNION ALL SELECT 'client_day_candidates', CASE
    WHEN (SELECT count(*) FROM client_day_clicks) = 1 AND (SELECT count(*) FROM client_day_matched) = 1 THEN '1'
    WHEN (SELECT count(*) FROM client_day_clicks) <> 1 THEN (SELECT count(*)::text FROM client_day_clicks)
    ELSE (SELECT count(*)::text FROM client_day_matched)
  END
  UNION ALL SELECT 'project_day_hour', coalesce((
    SELECT extract(hour FROM (project_day_one.created_at AT TIME ZONE 'UTC'))::int::text
    FROM project_day_one
  ), 'none')
  UNION ALL SELECT 'client_day_hour', coalesce((
    SELECT extract(hour FROM (client_day_one.created_at AT TIME ZONE 'UTC'))::int::text
    FROM client_day_one
  ), 'none')
  UNION ALL SELECT 'requests_share_target_user', CASE
    WHEN (SELECT count(*) FROM project_one) = 1
      AND (SELECT count(*) FROM client_one) = 1
      AND (SELECT user_id FROM project_request) IS NOT NULL
      AND (SELECT user_id FROM project_request) IS NOT DISTINCT FROM (SELECT user_id FROM client_one)
    THEN '1'
    WHEN (SELECT count(*) FROM project_one) = 1 AND (SELECT count(*) FROM client_one) = 1 THEN '0'
    ELSE 'none'
  END
  UNION ALL SELECT 'client_audit_matches_pending', CASE
    WHEN (SELECT count(*) FROM client_one) = 1
      AND (SELECT target_user_id FROM client_one) IS NOT DISTINCT FROM (SELECT user_id FROM client_one)
      AND (SELECT request_status FROM client_one) = 'pending'
    THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'request_designer_project_pending',
    (SELECT count(*)::text FROM public.deletion_requests WHERE request_kind = 'designer_project' AND status = 'pending')
  UNION ALL SELECT 'request_designer_project_approved',
    (SELECT count(*)::text FROM public.deletion_requests WHERE request_kind = 'designer_project' AND status = 'approved')
  UNION ALL SELECT 'request_designer_project_rejected',
    (SELECT count(*)::text FROM public.deletion_requests WHERE request_kind = 'designer_project' AND status = 'rejected')
  UNION ALL SELECT 'request_designer_client_pending',
    (SELECT count(*)::text FROM public.deletion_requests WHERE request_kind = 'designer_client' AND status = 'pending')
  UNION ALL SELECT 'request_designer_client_approved',
    (SELECT count(*)::text FROM public.deletion_requests WHERE request_kind = 'designer_client' AND status = 'approved')
  UNION ALL SELECT 'request_designer_client_rejected',
    (SELECT count(*)::text FROM public.deletion_requests WHERE request_kind = 'designer_client' AND status = 'rejected')
  UNION ALL SELECT 'request_other_pending',
    (SELECT count(*)::text FROM public.deletion_requests WHERE status = 'pending' AND request_kind NOT IN ('designer_project', 'designer_client'))
  UNION ALL SELECT 'project_job_status', coalesce((SELECT job_status FROM project_labels), 'none')
  UNION ALL SELECT 'project_job_error', coalesce((SELECT job_error FROM project_labels), 'none')
  UNION ALL SELECT 'project_created_minute', coalesce((SELECT created_minute FROM project_labels), 'none')
  UNION ALL SELECT 'project_updated_minute', coalesce((SELECT updated_minute FROM project_labels), 'none')
  UNION ALL SELECT 'project_database_deleted', coalesce((SELECT database_deleted FROM project_labels), 'none')
  UNION ALL SELECT 'project_expected', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id)
  END
  UNION ALL SELECT 'project_copied', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text FROM public.project_deletion_job_items AS items
      JOIN project_one ON items.job_id = project_one.id
      WHERE items.status IN ('copied', 'cleaned', 'cleanup_failed')
    )
  END
  UNION ALL SELECT 'project_cleaned', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text FROM public.project_deletion_job_items AS items
      JOIN project_one ON items.job_id = project_one.id
      WHERE items.status = 'cleaned'
    )
  END
  UNION ALL SELECT 'project_source_missing', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text FROM public.project_deletion_job_items AS items
      JOIN project_one ON items.job_id = project_one.id
      WHERE items.error_code = 'archive_source_missing'
    )
  END
  UNION ALL SELECT 'project_item_pending', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.status = 'pending')
  END
  UNION ALL SELECT 'project_item_copied', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.status = 'copied')
  END
  UNION ALL SELECT 'project_item_copy_failed', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.status = 'copy_failed')
  END
  UNION ALL SELECT 'project_item_cleaned', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.status = 'cleaned')
  END
  UNION ALL SELECT 'project_item_cleanup_failed', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.status = 'cleanup_failed')
  END
  UNION ALL SELECT 'project_item_error_archive_source_missing', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.error_code = 'archive_source_missing')
  END
  UNION ALL SELECT 'project_item_error_archive_conflict', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.error_code = 'archive_conflict')
  END
  UNION ALL SELECT 'project_item_error_archive_copy_failed', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.error_code = 'archive_copy_failed')
  END
  UNION ALL SELECT 'project_item_error_bucket_rejected', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.error_code = 'bucket_rejected')
  END
  UNION ALL SELECT 'project_item_error_path_rejected', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.error_code = 'path_rejected')
  END
  UNION ALL SELECT 'project_item_error_storage_unavailable', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.error_code = 'storage_unavailable')
  END
  UNION ALL SELECT 'project_item_error_other', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text FROM public.project_deletion_job_items AS items
      JOIN project_one ON items.job_id = project_one.id
      WHERE items.error_code IS NOT NULL
        AND items.error_code NOT IN (
          'archive_source_missing', 'archive_conflict', 'archive_copy_failed',
          'bucket_rejected', 'path_rejected', 'storage_unavailable'
        )
    )
  END
  UNION ALL SELECT 'project_item_error_none', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id WHERE items.error_code IS NULL)
  END
  UNION ALL SELECT 'project_archive_rows', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM project_archives)
  END
  UNION ALL SELECT 'project_archive_status', CASE
    WHEN (SELECT count(*) FROM project_archives) = 0 THEN 'none'
    WHEN (SELECT count(*) FROM project_archives) <> 1 THEN 'unrecognized'
    WHEN (SELECT status FROM project_archive_one) = 'ARCHIVED' THEN 'archived'
    WHEN (SELECT status FROM project_archive_one) = 'COMPLETED' THEN 'completed'
    WHEN (SELECT status FROM project_archive_one) = 'FAILED' THEN 'failed'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'project_archive_kind', CASE
    WHEN (SELECT count(*) FROM project_archives) <> 1 THEN 'none'
    WHEN (SELECT kind FROM project_archive_one) = 'designer_project' THEN 'designer_project'
    WHEN (SELECT kind FROM project_archive_one) = 'designer_client' THEN 'designer_client'
    WHEN (SELECT kind FROM project_archive_one) = 'admin_project' THEN 'admin_project'
    WHEN (SELECT kind FROM project_archive_one) = 'self' THEN 'self'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'project_archive_entity', CASE
    WHEN (SELECT count(*) FROM project_archives) <> 1 THEN 'none'
    WHEN lower((SELECT entity_type FROM project_archive_one)) = 'project' THEN 'project'
    WHEN lower((SELECT entity_type FROM project_archive_one)) = 'client' THEN 'client'
    WHEN lower((SELECT entity_type FROM project_archive_one)) = 'designer' THEN 'designer'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'project_archive_copies', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM storage.objects AS objects
      JOIN project_one ON objects.bucket_id = 'deletion-archive'
        AND split_part(objects.name, '/', 1) = 'jobs'
        AND split_part(objects.name, '/', 2) = project_one.id::text
    )
  END
  UNION ALL SELECT 'project_request_status', CASE
    WHEN (SELECT count(*) FROM project_request) <> 1 THEN 'none'
    WHEN (SELECT status FROM project_request) = 'pending' THEN 'pending'
    WHEN (SELECT status FROM project_request) = 'approved' THEN 'approved'
    WHEN (SELECT status FROM project_request) = 'rejected' THEN 'rejected'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'project_files', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.files AS files WHERE files.project_id = (SELECT project_id FROM project_one))
  END
  UNION ALL SELECT 'project_messages', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM public.messages AS messages WHERE messages.project_id = (SELECT project_id FROM project_one))
  END
  UNION ALL SELECT 'project_source_objects_present', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM public.project_deletion_job_items AS items
      JOIN project_one ON items.job_id = project_one.id
      WHERE EXISTS (
        SELECT 1 FROM storage.objects AS objects
        WHERE objects.bucket_id = items.source_bucket
          AND objects.name = items.source_object_path
      )
    )
  END
  UNION ALL SELECT 'project_source_objects_absent', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM public.project_deletion_job_items AS items
      JOIN project_one ON items.job_id = project_one.id
      WHERE NOT EXISTS (
        SELECT 1 FROM storage.objects AS objects
        WHERE objects.bucket_id = items.source_bucket
          AND objects.name = items.source_object_path
      )
    )
  END
  UNION ALL SELECT 'project_request_user_profile', CASE
    WHEN (SELECT user_id FROM project_request) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM project_request)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'project_request_user_auth', CASE
    WHEN (SELECT user_id FROM project_request) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM project_request)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'project_owner_profile', CASE
    WHEN (SELECT user_id FROM project_owner) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM project_owner)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'project_owner_auth', CASE
    WHEN (SELECT user_id FROM project_owner) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM project_owner)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'project_delete_user_outcome', CASE
    WHEN (SELECT user_id FROM project_request) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM project_request))
      AND EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM project_request)) THEN 'present'
    WHEN NOT EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM project_request))
      AND NOT EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM project_request)) THEN 'absent'
    ELSE 'split'
  END
  UNION ALL SELECT 'project_phase', CASE
    WHEN (SELECT count(*) FROM project_one) <> 1 THEN 'none'
    WHEN (SELECT status FROM project_one) = 'failed_manual_review'
      AND (SELECT database_deleted_at FROM project_one) IS NULL
      AND (SELECT count(*) FROM project_archives) = 0
      AND (SELECT count(*) FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id) = 0
      AND (SELECT error_code FROM project_one) IN ('path_rejected', 'bounds_exceeded') THEN 'source_read'
    WHEN (SELECT status FROM project_one) = 'failed_manual_review'
      AND (SELECT database_deleted_at FROM project_one) IS NULL
      AND (SELECT count(*) FROM project_archives) = 0
      AND (SELECT error_code FROM project_one) = 'project_missing' THEN 'before_database_delete'
    WHEN (SELECT status FROM project_one) = 'failed_manual_review'
      AND (SELECT database_deleted_at FROM project_one) IS NULL
      AND (SELECT count(*) FROM project_archives) = 0
      AND (SELECT error_code FROM project_one) IN ('archive_copy_failed', 'path_rejected')
      AND (SELECT count(*) FROM public.project_deletion_job_items AS items JOIN project_one ON items.job_id = project_one.id) > 0 THEN 'archive_verify'
    WHEN (SELECT status FROM project_one) = 'failed_manual_review'
      AND (SELECT database_deleted_at FROM project_one) IS NULL
      AND (SELECT count(*) FROM project_archives) = 0 THEN 'copying'
    WHEN (SELECT status FROM project_one) = 'failed_manual_review'
      AND (SELECT database_deleted_at FROM project_one) IS NULL
      AND (SELECT count(*) FROM project_archives) > 0 THEN 'archive_write'
    WHEN (SELECT status FROM project_one) = 'ready_for_database_delete' THEN 'archive_verify'
    WHEN (SELECT status FROM project_one) IN ('storage_cleanup_pending', 'storage_cleanup_failed_retryable') THEN 'source_cleanup'
    WHEN (SELECT status FROM project_one) = 'completed' THEN 'request_complete'
    WHEN (SELECT status FROM project_one) IN ('archive_preparing', 'archive_failed_retryable') THEN 'copying'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'client_click_minute', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    WHEN abs(floor(extract(epoch FROM ((SELECT created_at FROM client_one) - (SELECT win_start FROM bounds))) / 60)) > 999999 THEN 'none'
    ELSE floor(extract(epoch FROM ((SELECT created_at FROM client_one) - (SELECT win_start FROM bounds))) / 60)::bigint::text
  END
  UNION ALL SELECT 'client_request_status', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    WHEN (SELECT request_status FROM client_one) = 'pending' THEN 'pending'
    WHEN (SELECT request_status FROM client_one) = 'approved' THEN 'approved'
    WHEN (SELECT request_status FROM client_one) = 'rejected' THEN 'rejected'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'client_archive_rows', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    ELSE (SELECT count(*)::text FROM client_archives)
  END
  UNION ALL SELECT 'client_archive_status', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    WHEN (SELECT count(*) FROM client_archives) = 0 THEN 'none'
    WHEN (SELECT count(*) FROM client_archives) <> 1 THEN 'unrecognized'
    WHEN (SELECT status FROM client_archive_one) = 'ARCHIVED' THEN 'archived'
    WHEN (SELECT status FROM client_archive_one) = 'COMPLETED' THEN 'completed'
    WHEN (SELECT status FROM client_archive_one) = 'FAILED' THEN 'failed'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'client_archive_kind', CASE
    WHEN (SELECT count(*) FROM client_archives) <> 1 THEN 'none'
    WHEN (SELECT kind FROM client_archive_one) = 'designer_project' THEN 'designer_project'
    WHEN (SELECT kind FROM client_archive_one) = 'designer_client' THEN 'designer_client'
    WHEN (SELECT kind FROM client_archive_one) = 'admin_project' THEN 'admin_project'
    WHEN (SELECT kind FROM client_archive_one) = 'self' THEN 'self'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'client_archive_entity', CASE
    WHEN (SELECT count(*) FROM client_archives) <> 1 THEN 'none'
    WHEN lower((SELECT entity_type FROM client_archive_one)) = 'project' THEN 'project'
    WHEN lower((SELECT entity_type FROM client_archive_one)) = 'client' THEN 'client'
    WHEN lower((SELECT entity_type FROM client_archive_one)) = 'designer' THEN 'designer'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'client_archive_minute', CASE
    WHEN (SELECT count(*) FROM client_archives) <> 1 THEN 'none'
    WHEN abs(floor(extract(epoch FROM ((SELECT created_at FROM client_archive_one) - (SELECT win_start FROM bounds))) / 60)) > 999999 THEN 'none'
    ELSE floor(extract(epoch FROM ((SELECT created_at FROM client_archive_one) - (SELECT win_start FROM bounds))) / 60)::bigint::text
  END
  UNION ALL SELECT 'client_expected', CASE
    WHEN (SELECT count(*) FROM client_archive_one) <> 1 THEN 'none'
    WHEN jsonb_typeof((SELECT snapshot FROM client_archive_one) -> 'storageCopied') = 'array'
      AND coalesce((SELECT snapshot FROM client_archive_one) ->> 'source_missing_count', '') ~ '^[0-9]{1,7}$'
    THEN (
      jsonb_array_length((SELECT snapshot FROM client_archive_one) -> 'storageCopied')
      + ((SELECT snapshot FROM client_archive_one) ->> 'source_missing_count')::integer
    )::text
    ELSE 'none'
  END
  UNION ALL SELECT 'client_copied', CASE
    WHEN (SELECT count(*) FROM client_archive_one) <> 1 THEN 'none'
    WHEN jsonb_typeof((SELECT snapshot FROM client_archive_one) -> 'storageCopied') = 'array'
    THEN jsonb_array_length((SELECT snapshot FROM client_archive_one) -> 'storageCopied')::text
    ELSE 'none'
  END
  UNION ALL SELECT 'client_source_missing', CASE
    WHEN (SELECT count(*) FROM client_archive_one) <> 1 THEN 'none'
    WHEN coalesce((SELECT snapshot FROM client_archive_one) ->> 'source_missing_count', '') ~ '^[0-9]{1,7}$'
    THEN (SELECT snapshot FROM client_archive_one) ->> 'source_missing_count'
    ELSE 'none'
  END
  UNION ALL SELECT 'client_archive_copies', CASE
    WHEN (SELECT count(*) FROM client_archive_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM storage.objects AS objects
      JOIN client_archive_one ON objects.bucket_id = 'deletion-archive'
        AND split_part(objects.name, '/', 1) = client_archive_one.id::text
    )
  END
  UNION ALL SELECT 'client_profile', CASE
    WHEN (SELECT user_id FROM client_one) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM client_one)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'client_auth', CASE
    WHEN (SELECT user_id FROM client_one) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM client_one)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'client_requester_profile', CASE
    WHEN (SELECT requester_id FROM client_one) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT requester_id FROM client_one)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'client_requester_auth', CASE
    WHEN (SELECT requester_id FROM client_one) IS NULL THEN 'none'
    WHEN EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT requester_id FROM client_one)) THEN '1'
    ELSE '0'
  END
  UNION ALL SELECT 'client_file_rows', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM public.files AS files
      WHERE files.uploader_id = (SELECT user_id FROM client_one)
         OR files.project_id IN (
           SELECT projects.id FROM public.projects AS projects
           WHERE projects.client_id = (SELECT user_id FROM client_one)
              OR projects.designer_id = (SELECT user_id FROM client_one)
         )
    )
  END
  UNION ALL SELECT 'client_message_rows', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM public.messages AS messages
      WHERE messages.sender_id = (SELECT user_id FROM client_one)
         OR messages.project_id IN (
           SELECT projects.id FROM public.projects AS projects
           WHERE projects.client_id = (SELECT user_id FROM client_one)
              OR projects.designer_id = (SELECT user_id FROM client_one)
         )
    )
  END
  UNION ALL SELECT 'client_prefix_objects', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM storage.objects AS objects
      WHERE objects.bucket_id IN ('project-files', 'avatars', 'chat-attachments')
        AND split_part(objects.name, '/', 1) = (SELECT user_id FROM client_one)::text
    )
  END
  UNION ALL SELECT 'client_referenced_objects', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    ELSE (
      SELECT count(*)::text
      FROM (
        SELECT files.storage_path AS path
        FROM public.files AS files
        WHERE files.storage_path IS NOT NULL
          AND (
            files.uploader_id = (SELECT user_id FROM client_one)
            OR files.project_id IN (
              SELECT projects.id FROM public.projects AS projects
              WHERE projects.client_id = (SELECT user_id FROM client_one)
                 OR projects.designer_id = (SELECT user_id FROM client_one)
            )
          )
        UNION
        SELECT files.thumbnail_storage_path
        FROM public.files AS files
        WHERE files.thumbnail_storage_path IS NOT NULL
          AND (
            files.uploader_id = (SELECT user_id FROM client_one)
            OR files.project_id IN (
              SELECT projects.id FROM public.projects AS projects
              WHERE projects.client_id = (SELECT user_id FROM client_one)
                 OR projects.designer_id = (SELECT user_id FROM client_one)
            )
          )
      ) refs
      WHERE EXISTS (
        SELECT 1 FROM storage.objects AS objects
        WHERE objects.bucket_id = 'project-files'
          AND objects.name = refs.path
      )
    )
  END
  UNION ALL SELECT 'client_delete_user_outcome', CASE
    WHEN (SELECT user_id FROM client_one) IS NULL THEN 'none'
    WHEN (SELECT count(*) FROM client_archives) = 0
      AND EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM client_one))
      AND EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM client_one)) THEN 'not_reached'
    WHEN EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM client_one))
      AND EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM client_one)) THEN 'present'
    WHEN NOT EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM client_one))
      AND NOT EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM client_one)) THEN 'absent'
    ELSE 'split'
  END
  UNION ALL SELECT 'client_phase', CASE
    WHEN (SELECT count(*) FROM client_one) <> 1 THEN 'none'
    WHEN (SELECT count(*) FROM client_archives) > 1 THEN 'unrecognized'
    WHEN (SELECT count(*) FROM client_archives) = 0 THEN 'before_archive_write'
    WHEN (SELECT status FROM client_archive_one) = 'ARCHIVED'
      AND EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM client_one)) THEN 'archive_written_before_delete_user'
    WHEN (SELECT status FROM client_archive_one) = 'ARCHIVED' THEN 'archived_user_absent'
    WHEN (SELECT status FROM client_archive_one) IN ('COMPLETED', 'FAILED')
      AND NOT EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM client_one))
      AND NOT EXISTS (SELECT 1 FROM auth.users AS users WHERE users.id = (SELECT user_id FROM client_one)) THEN 'delete_user_completed'
    WHEN (SELECT status FROM client_archive_one) IN ('COMPLETED', 'FAILED')
      AND EXISTS (SELECT 1 FROM public.profiles AS profiles WHERE profiles.id = (SELECT user_id FROM client_one)) THEN 'delete_user_user_present'
    ELSE 'unrecognized'
  END
  UNION ALL SELECT 'telegram_before_pending', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.status = 'pending' AND dispatch.created_at < bounds.win_start
  )
  UNION ALL SELECT 'telegram_before_sent', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.status = 'sent' AND dispatch.created_at < bounds.win_start
  )
  UNION ALL SELECT 'telegram_before_failed', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.status = 'failed' AND dispatch.created_at < bounds.win_start
  )
  UNION ALL SELECT 'telegram_window_created', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.created_at >= bounds.win_start AND dispatch.created_at < bounds.win_end
  )
  UNION ALL SELECT 'telegram_window_updated', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.updated_at >= bounds.win_start AND dispatch.updated_at < bounds.win_end
  )
  UNION ALL SELECT 'telegram_window_pending', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.status = 'pending'
      AND dispatch.created_at >= bounds.win_start AND dispatch.created_at < bounds.win_end
  )
  UNION ALL SELECT 'telegram_window_sent', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.status = 'sent'
      AND dispatch.created_at >= bounds.win_start AND dispatch.created_at < bounds.win_end
  )
  UNION ALL SELECT 'telegram_window_failed', (
    SELECT count(*)::text FROM public.telegram_dispatch_log AS dispatch
    CROSS JOIN bounds
    WHERE dispatch.status = 'failed'
      AND dispatch.created_at >= bounds.win_start AND dispatch.created_at < bounds.win_end
  )
  UNION ALL SELECT 'orphan_prefix_count', (
    SELECT count(DISTINCT classified.prefix)::text FROM classified WHERE classified.is_uuid AND NOT classified.linked
  )
  UNION ALL SELECT 'orphan_object_count', (
    SELECT count(*)::text FROM classified WHERE classified.is_uuid AND NOT classified.linked
  )
  UNION ALL SELECT 'linked_object_count', (
    SELECT count(*)::text FROM classified WHERE classified.linked
  )
  UNION ALL SELECT 'other_prefix_count', (
    SELECT count(DISTINCT classified.prefix)::text FROM classified WHERE NOT classified.is_uuid
  )
  UNION ALL SELECT 'jobs_object_count', (
    SELECT count(*)::text FROM classified WHERE classified.prefix = 'jobs'
  )
  UNION ALL SELECT 'orphan_object_created_in_window', (
    SELECT count(*)::text FROM window_objects WHERE is_uuid AND NOT linked
  )
  UNION ALL SELECT 'linked_object_created_in_window', (
    SELECT count(*)::text FROM window_objects WHERE linked
  )
  UNION ALL SELECT 'jobs_object_created_in_window', (
    SELECT count(*)::text FROM window_objects WHERE prefix = 'jobs'
  )
  UNION ALL SELECT 'other_non_jobs_created_in_window', (
    SELECT count(*)::text FROM window_objects WHERE NOT is_uuid AND prefix IS DISTINCT FROM 'jobs'
  )
  UNION ALL SELECT 'baseline_orphan_objects', '0'
  UNION ALL SELECT 'baseline_linked_objects', '23'
  UNION ALL SELECT 'baseline_other_prefixes', '1'
  UNION ALL SELECT 'orphan_matches_baseline', CASE
    WHEN (SELECT count(DISTINCT prefix) FROM classified WHERE is_uuid AND NOT linked) = 0
      AND (SELECT count(*) FROM classified WHERE is_uuid AND NOT linked) = 0
      AND (SELECT count(*) FROM classified WHERE linked) = 23
      AND (SELECT count(DISTINCT prefix) FROM classified WHERE NOT is_uuid) = 1
    THEN '1'
    ELSE '0'
  END
)
SELECT facts.key || '=' || coalesce(facts.value, 'none')
FROM facts
ORDER BY facts.key;

COMMIT;
