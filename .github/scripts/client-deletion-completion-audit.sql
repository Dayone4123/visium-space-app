BEGIN TRANSACTION READ ONLY;

WITH bounds AS (
  SELECT
    timestamptz '2026-09-27 12:00:00+00' AS win_start,
    timestamptz '2026-09-27 14:00:00+00' AS win_end
),
candidates AS (
  SELECT requests.id
  FROM public.deletion_requests AS requests
  CROSS JOIN bounds
  WHERE requests.request_kind = 'designer_client'
    AND requests.status = 'approved'
    AND requests.created_at >= bounds.win_start
    AND requests.created_at < bounds.win_end
    AND EXISTS (
      SELECT 1
      FROM public.deletion_archives AS archives
      WHERE archives.request_id = requests.id
    )
),
chosen AS (
  SELECT requests.id, requests.status, requests.user_id
  FROM public.deletion_requests AS requests
  WHERE (SELECT count(*) FROM candidates) = 1
    AND requests.id IN (SELECT candidates.id FROM candidates)
),
linked_archives AS (
  SELECT
    archives.id,
    archives.status,
    archives.kind,
    archives.entity_type,
    archives.operation_key,
    archives.target_user_id,
    archives.created_at,
    archives.snapshot
  FROM public.deletion_archives AS archives
  JOIN chosen ON archives.request_id = chosen.id
),
archive_one AS (
  SELECT
    linked_archives.id,
    linked_archives.status,
    linked_archives.kind,
    linked_archives.entity_type,
    linked_archives.operation_key,
    linked_archives.target_user_id,
    linked_archives.created_at,
    linked_archives.snapshot
  FROM linked_archives
  WHERE (SELECT count(*) FROM linked_archives) = 1
),
prefixes AS (
  SELECT split_part(objects.name, '/', 1) AS prefix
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
      WHERE lower(archives.id::text) = lower(prefixes.prefix)
    ) AS linked
  FROM prefixes
),
bucket_counts AS (
  SELECT
    count(DISTINCT prefix) FILTER (WHERE is_uuid AND NOT linked)::integer AS orphan_prefix_count,
    count(*) FILTER (WHERE is_uuid AND NOT linked)::integer AS orphan_object_count,
    count(*) FILTER (WHERE is_uuid AND linked)::integer AS linked_object_count,
    count(DISTINCT prefix) FILTER (WHERE NOT is_uuid)::integer AS other_prefix_count,
    CASE
      WHEN count(*) FILTER (WHERE NOT is_uuid AND prefix <> 'jobs') = 0 THEN 1
      ELSE 0
    END AS other_prefix_allowed
  FROM classified
),
snap AS (
  SELECT (SELECT snapshot FROM archive_one) AS body
),
snap_flags AS (
  SELECT
    CASE
      WHEN jsonb_typeof(snap.body) = 'object'
        AND (
          (
            jsonb_typeof(snap.body->'storageCopied') = 'number'
            AND (snap.body->>'storageCopied') ~ '^[0-9]{1,7}$'
          )
          OR (
            jsonb_typeof(snap.body->'storageCopied') = 'array'
            AND jsonb_array_length(snap.body->'storageCopied') BETWEEN 0 AND 9999999
          )
        )
        AND jsonb_typeof(snap.body->'source_missing_count') = 'number'
        AND (snap.body->>'source_missing_count') ~ '^[0-9]{1,7}$'
        AND jsonb_typeof(snap.body->'source_missing') = 'array'
        AND jsonb_array_length(snap.body->'source_missing')
          = (snap.body->>'source_missing_count')::integer
        AND (
          CASE
            WHEN jsonb_typeof(snap.body->'storageCopied') = 'number'
              THEN (snap.body->>'storageCopied')::integer
            ELSE jsonb_array_length(snap.body->'storageCopied')
          END
        ) + (snap.body->>'source_missing_count')::integer <= 9999999
      THEN 1
      ELSE 0
    END AS snapshot_present,
    CASE
      WHEN jsonb_typeof(snap.body) = 'object'
        AND jsonb_typeof(snap.body->'storageCopied') = 'number'
        AND (snap.body->>'storageCopied') ~ '^[0-9]{1,7}$'
        THEN (snap.body->>'storageCopied')::integer
      WHEN jsonb_typeof(snap.body) = 'object'
        AND jsonb_typeof(snap.body->'storageCopied') = 'array'
        AND jsonb_array_length(snap.body->'storageCopied') BETWEEN 0 AND 9999999
        THEN jsonb_array_length(snap.body->'storageCopied')
      ELSE 0
    END AS copied,
    CASE
      WHEN jsonb_typeof(snap.body) = 'object'
        AND jsonb_typeof(snap.body->'source_missing_count') = 'number'
        AND (snap.body->>'source_missing_count') ~ '^[0-9]{1,7}$'
        THEN (snap.body->>'source_missing_count')::integer
      ELSE 0
    END AS missing
  FROM snap
),
raw AS (
  SELECT
    (SELECT count(*) FROM chosen)::integer AS request_rows,
    CASE (SELECT status FROM chosen)
      WHEN 'approved' THEN 'approved'
      WHEN 'pending' THEN 'pending'
      WHEN 'rejected' THEN 'rejected'
      ELSE CASE WHEN (SELECT count(*) FROM chosen) = 1 THEN 'unrecognized' ELSE 'none' END
    END AS request_status,
    CASE
      WHEN (SELECT count(*) FROM chosen) = 1 AND (SELECT user_id FROM chosen) IS NULL THEN 1
      ELSE 0
    END AS request_user_id_is_null,
    (SELECT count(*) FROM linked_archives)::integer AS archive_rows,
    CASE
      WHEN (SELECT count(*) FROM linked_archives) = 0 THEN 'none'
      WHEN (SELECT count(*) FROM linked_archives) <> 1 THEN 'unrecognized'
      WHEN (SELECT status FROM archive_one) = 'COMPLETED' THEN 'completed'
      WHEN (SELECT status FROM archive_one) = 'ARCHIVED' THEN 'archived'
      WHEN (SELECT status FROM archive_one) = 'FAILED' THEN 'failed'
      ELSE 'unrecognized'
    END AS archive_status,
    CASE
      WHEN (SELECT count(*) FROM linked_archives) = 0 THEN 'none'
      WHEN (SELECT count(*) FROM linked_archives) <> 1 THEN 'unrecognized'
      WHEN (SELECT kind FROM archive_one) = 'designer_client' THEN 'designer_client'
      WHEN (SELECT kind FROM archive_one) = 'designer_project' THEN 'designer_project'
      WHEN (SELECT kind FROM archive_one) = 'self' THEN 'self'
      ELSE 'unrecognized'
    END AS archive_kind,
    CASE
      WHEN (SELECT count(*) FROM linked_archives) = 0 THEN 'none'
      WHEN (SELECT count(*) FROM linked_archives) <> 1 THEN 'unrecognized'
      WHEN (SELECT entity_type FROM archive_one) = 'CLIENT' THEN 'client'
      WHEN (SELECT entity_type FROM archive_one) = 'DESIGNER' THEN 'designer'
      WHEN (SELECT entity_type FROM archive_one) = 'PROJECT' THEN 'project'
      ELSE 'unrecognized'
    END AS archive_entity,
    CASE
      WHEN snap_flags.copied <= 9999999
        AND snap_flags.missing <= 9999999
        AND snap_flags.copied + snap_flags.missing <= 9999999
        THEN snap_flags.copied + snap_flags.missing
      ELSE 0
    END AS archive_expected,
    snap_flags.copied AS archive_copied,
    snap_flags.missing AS archive_source_missing,
    (
      SELECT count(*)::integer
      FROM storage.objects AS objects
      WHERE (SELECT count(*) FROM archive_one) = 1
        AND objects.bucket_id = 'deletion-archive'
        AND lower(split_part(objects.name, '/', 1)) = lower((SELECT id FROM archive_one)::text)
        AND position('/' IN objects.name) > 0
    ) AS archive_copy_objects,
    snap_flags.snapshot_present AS archive_snapshot_present,
    CASE
      WHEN (SELECT count(*) FROM archive_one) <> 1 THEN 0
      WHEN (SELECT operation_key FROM archive_one) IS NULL THEN 0
      WHEN (
        SELECT count(*)
        FROM public.deletion_archives AS archives
        WHERE archives.operation_key = (SELECT operation_key FROM archive_one)
      ) = 1 THEN 1
      ELSE 0
    END AS operation_key_unique,
    CASE
      WHEN (SELECT count(*) FROM archive_one) = 1
        AND (SELECT target_user_id FROM archive_one) IS NOT NULL THEN 1
      ELSE 0
    END AS archive_target_present,
    (
      SELECT count(*)::integer
      FROM public.profiles AS profiles
      WHERE (SELECT target_user_id FROM archive_one) IS NOT NULL
        AND profiles.id = (SELECT target_user_id FROM archive_one)
    ) AS profile_rows,
    (
      SELECT count(*)::integer
      FROM auth.users AS users
      WHERE (SELECT target_user_id FROM archive_one) IS NOT NULL
        AND users.id = (SELECT target_user_id FROM archive_one)
    ) AS auth_rows,
    (
      SELECT count(*)::integer
      FROM public.files AS files
      WHERE (SELECT target_user_id FROM archive_one) IS NOT NULL
        AND files.uploader_id = (SELECT target_user_id FROM archive_one)
    ) AS file_rows,
    (
      SELECT count(*)::integer
      FROM public.messages AS messages
      WHERE (SELECT target_user_id FROM archive_one) IS NOT NULL
        AND messages.sender_id = (SELECT target_user_id FROM archive_one)
    ) AS message_rows,
    (
      SELECT count(*)::integer
      FROM public.projects AS projects
      WHERE (SELECT target_user_id FROM archive_one) IS NOT NULL
        AND (
          projects.client_id = (SELECT target_user_id FROM archive_one)
          OR projects.designer_id = (SELECT target_user_id FROM archive_one)
        )
    ) AS project_rows_for_deleted_user,
    (
      SELECT count(*)::integer
      FROM storage.objects AS objects
      WHERE (SELECT target_user_id FROM archive_one) IS NOT NULL
        AND objects.bucket_id IN ('project-files', 'avatars', 'chat-attachments')
        AND lower(split_part(objects.name, '/', 1)) = lower((SELECT target_user_id FROM archive_one)::text)
    ) AS source_prefix_objects,
    bucket_counts.orphan_prefix_count,
    bucket_counts.orphan_object_count,
    bucket_counts.linked_object_count,
    bucket_counts.other_prefix_count,
    bucket_counts.other_prefix_allowed,
    (
      SELECT count(*)::integer
      FROM public.telegram_dispatch_log AS dispatch
      WHERE (SELECT count(*) FROM archive_one) = 1
        AND dispatch.created_at >= (SELECT created_at FROM archive_one)
        AND dispatch.status = 'pending'
    ) AS telegram_pending,
    (
      SELECT count(*)::integer
      FROM public.telegram_dispatch_log AS dispatch
      WHERE (SELECT count(*) FROM archive_one) = 1
        AND dispatch.created_at >= (SELECT created_at FROM archive_one)
        AND dispatch.status = 'sent'
    ) AS telegram_sent,
    (
      SELECT count(*)::integer
      FROM public.telegram_dispatch_log AS dispatch
      WHERE (SELECT count(*) FROM archive_one) = 1
        AND dispatch.created_at >= (SELECT created_at FROM archive_one)
        AND dispatch.status = 'failed'
    ) AS telegram_failed,
    (
      SELECT count(*)::integer
      FROM public.telegram_dispatch_log AS dispatch
      WHERE (SELECT count(*) FROM archive_one) = 1
        AND dispatch.created_at >= (SELECT created_at FROM archive_one)
    ) AS telegram_created_since_success,
    (
      SELECT count(*)::integer
      FROM public.admin_audit_log AS audit_log
      WHERE (SELECT count(*) FROM chosen) = 1
        AND audit_log.action_type = 'DELETE'
        AND audit_log.metadata->>'source' = 'deletion_request'
        AND audit_log.metadata->>'requestId' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        AND lower(audit_log.metadata->>'requestId') = lower((SELECT id FROM chosen)::text)
    ) AS completion_audit_rows
  FROM snap_flags
  CROSS JOIN bucket_counts
),
scored AS (
  SELECT
    raw.*,
    /* outcome */
    CASE
      WHEN raw.request_rows <> 1 THEN 'unrecognized'
      WHEN raw.request_status <> 'approved' THEN 'request_not_approved'
      WHEN raw.archive_rows <> 1 THEN 'archive_count'
      WHEN raw.archive_status <> 'completed' THEN 'archive_not_completed'
      WHEN raw.operation_key_unique <> 1 THEN 'operation_key_duplicate'
      WHEN raw.archive_target_present <> 1 THEN 'archive_user_missing'
      WHEN raw.archive_kind <> 'designer_client' THEN 'unrecognized'
      WHEN raw.archive_entity NOT IN ('client', 'designer', 'project') THEN 'unrecognized'
      WHEN raw.profile_rows <> 0 THEN 'profile_remains'
      WHEN raw.auth_rows <> 0 THEN 'auth_remains'
      WHEN raw.file_rows <> 0 THEN 'files_remain'
      WHEN raw.message_rows <> 0 THEN 'messages_remain'
      WHEN raw.source_prefix_objects <> 0 THEN 'source_remains'
      WHEN raw.archive_snapshot_present <> 1
        OR raw.archive_expected <> raw.archive_copied + raw.archive_source_missing
        OR raw.archive_copy_objects <> raw.archive_copied THEN 'archive_mismatch'
      WHEN raw.linked_object_count < raw.archive_copy_objects THEN 'unrecognized'
      WHEN raw.other_prefix_count = 0 AND raw.other_prefix_allowed <> 1 THEN 'unrecognized'
      WHEN raw.other_prefix_count > 1 AND raw.other_prefix_allowed <> 0 THEN 'unrecognized'
      WHEN (raw.orphan_prefix_count = 0) <> (raw.orphan_object_count = 0) THEN 'unrecognized'
      WHEN raw.orphan_object_count <> 0 OR raw.orphan_prefix_count <> 0 THEN 'orphan_present'
      WHEN raw.other_prefix_allowed <> 1 THEN 'other_prefix'
      WHEN raw.telegram_created_since_success <> 0 THEN 'telegram_created'
      WHEN raw.telegram_pending + raw.telegram_sent + raw.telegram_failed
        <> raw.telegram_created_since_success THEN 'unrecognized'
      ELSE 'success'
    END AS completion_outcome
    /* outcome-end */
  FROM raw
),
facts AS (
  SELECT 'request_rows'::text AS key, scored.request_rows::text AS value, 10 AS ord FROM scored
  UNION ALL SELECT 'request_status', scored.request_status, 20 FROM scored
  UNION ALL SELECT 'request_user_id_is_null', scored.request_user_id_is_null::text, 30 FROM scored
  UNION ALL SELECT 'archive_rows', scored.archive_rows::text, 40 FROM scored
  UNION ALL SELECT 'archive_status', scored.archive_status, 50 FROM scored
  UNION ALL SELECT 'archive_kind', scored.archive_kind, 60 FROM scored
  UNION ALL SELECT 'archive_entity', scored.archive_entity, 70 FROM scored
  UNION ALL SELECT 'archive_expected', scored.archive_expected::text, 80 FROM scored
  UNION ALL SELECT 'archive_copied', scored.archive_copied::text, 90 FROM scored
  UNION ALL SELECT 'archive_source_missing', scored.archive_source_missing::text, 100 FROM scored
  UNION ALL SELECT 'archive_copy_objects', scored.archive_copy_objects::text, 110 FROM scored
  UNION ALL SELECT 'archive_snapshot_present', scored.archive_snapshot_present::text, 120 FROM scored
  UNION ALL SELECT 'operation_key_unique', scored.operation_key_unique::text, 130 FROM scored
  UNION ALL SELECT 'archive_target_present', scored.archive_target_present::text, 140 FROM scored
  UNION ALL SELECT 'profile_rows', scored.profile_rows::text, 150 FROM scored
  UNION ALL SELECT 'auth_rows', scored.auth_rows::text, 160 FROM scored
  UNION ALL SELECT 'file_rows', scored.file_rows::text, 170 FROM scored
  UNION ALL SELECT 'message_rows', scored.message_rows::text, 180 FROM scored
  UNION ALL SELECT 'project_rows_for_deleted_user', scored.project_rows_for_deleted_user::text, 190 FROM scored
  UNION ALL SELECT 'source_prefix_objects', scored.source_prefix_objects::text, 200 FROM scored
  UNION ALL SELECT 'orphan_prefix_count', scored.orphan_prefix_count::text, 210 FROM scored
  UNION ALL SELECT 'orphan_object_count', scored.orphan_object_count::text, 220 FROM scored
  UNION ALL SELECT 'linked_object_count', scored.linked_object_count::text, 230 FROM scored
  UNION ALL SELECT 'other_prefix_count', scored.other_prefix_count::text, 240 FROM scored
  UNION ALL SELECT 'other_prefix_allowed', scored.other_prefix_allowed::text, 250 FROM scored
  UNION ALL SELECT 'telegram_pending', scored.telegram_pending::text, 260 FROM scored
  UNION ALL SELECT 'telegram_sent', scored.telegram_sent::text, 270 FROM scored
  UNION ALL SELECT 'telegram_failed', scored.telegram_failed::text, 280 FROM scored
  UNION ALL SELECT 'telegram_created_since_success', scored.telegram_created_since_success::text, 290 FROM scored
  UNION ALL SELECT 'completion_audit_rows', scored.completion_audit_rows::text, 300 FROM scored
  UNION ALL SELECT 'completion_outcome', scored.completion_outcome, 310 FROM scored
)
SELECT report.line
FROM (
  SELECT 0 AS ord, 'CLIENT_COMPLETION_AUDIT_NO_CANDIDATE'::text AS line
  WHERE (SELECT count(*) FROM candidates) = 0
  UNION ALL
  SELECT 0, 'CLIENT_COMPLETION_AUDIT_AMBIGUOUS'::text
  WHERE (SELECT count(*) FROM candidates) > 1
  UNION ALL
  SELECT facts.ord, facts.key || '=' || facts.value
  FROM facts
  WHERE (SELECT count(*) FROM candidates) = 1
) AS report
ORDER BY report.ord;

COMMIT;
