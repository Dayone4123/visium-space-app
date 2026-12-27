\set ON_ERROR_STOP on
\pset pager off

-- Read-only snapshot of deletion-archive objects and deletion-table fingerprints.
-- No parameters. No row contents are intended for the workflow log.

WITH bucket_objects AS (
  SELECT
    objects.id::text AS id,
    objects.name AS name,
    floor(extract(epoch FROM objects.created_at))::bigint AS created_at,
    floor(extract(epoch FROM objects.updated_at))::bigint AS updated_at,
    floor(extract(epoch FROM (clock_timestamp() - objects.created_at)))::bigint AS created_age,
    floor(extract(epoch FROM (clock_timestamp() - objects.updated_at)))::bigint AS updated_age,
    coalesce(objects.metadata::text, '') AS metadata,
    coalesce(to_jsonb(objects)->>'version', '') AS version,
    (
      EXISTS (
        SELECT 1
        FROM public.project_deletion_job_items AS items
        WHERE items.archive_object_path = objects.name
           OR (
             items.source_bucket = 'deletion-archive'
             AND items.source_object_path = objects.name
           )
      )
      OR EXISTS (
        SELECT 1
        FROM public.deletion_archives AS archives
        WHERE strpos(archives.snapshot::text, objects.name) > 0
           OR strpos(archives.snapshot::text, split_part(objects.name, '/', 1)) > 0
      )
    ) AS referenced
  FROM storage.objects AS objects
  WHERE objects.bucket_id = 'deletion-archive'
),
guard_parts AS (
  SELECT 'A:' || archives.id::text || ':' || archives.status AS piece
  FROM public.deletion_archives AS archives
  UNION ALL
  SELECT 'R:' || requests.id::text || ':' || requests.status
  FROM public.deletion_requests AS requests
  UNION ALL
  SELECT 'J:' || jobs.id::text || ':' || jobs.status
  FROM public.project_deletion_jobs AS jobs
  UNION ALL
  SELECT
    'I:' || items.id::text || ':' || items.status || ':' || encode(
      extensions.digest(
        convert_to(
          coalesce(items.archive_object_path, '')
          || '|'
          || coalesce(items.source_bucket, '')
          || '|'
          || coalesce(items.source_object_path, ''),
          'UTF8'
        ),
        'sha256'
      ),
      'hex'
    )
  FROM public.project_deletion_job_items AS items
),
guard AS (
  SELECT encode(
    extensions.digest(
      convert_to(coalesce(string_agg(guard_parts.piece, E'\n' ORDER BY guard_parts.piece), ''), 'UTF8'),
      'sha256'
    ),
    'hex'
  ) AS fingerprint
  FROM guard_parts
),
public_writes AS (
  SELECT encode(
    extensions.digest(
      convert_to(
        coalesce(string_agg(
          stats.relname || ':' || stats.n_tup_ins::text || ':' || stats.n_tup_upd::text || ':' || stats.n_tup_del::text,
          E'\n' ORDER BY stats.relname
        ), ''),
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  ) AS fingerprint
  FROM pg_stat_user_tables AS stats
  WHERE stats.schemaname = 'public'
)
SELECT json_build_object(
  'object_count', (SELECT count(*)::int FROM storage.objects WHERE bucket_id = 'deletion-archive'),
  'archive_count', (SELECT count(*)::int FROM public.deletion_archives),
  'objects', coalesce((
    SELECT json_agg(json_build_object(
      'id', bucket_objects.id,
      'name', bucket_objects.name,
      'created_at', bucket_objects.created_at,
      'updated_at', bucket_objects.updated_at,
      'created_age', bucket_objects.created_age,
      'updated_age', bucket_objects.updated_age,
      'metadata', bucket_objects.metadata,
      'version', bucket_objects.version,
      'referenced', bucket_objects.referenced
    ))
    FROM bucket_objects
  ), '[]'::json),
  'archive_ids', coalesce((
    SELECT json_agg(archives.id::text ORDER BY archives.id::text)
    FROM public.deletion_archives AS archives
  ), '[]'::json),
  'guard_fingerprint', (SELECT guard.fingerprint FROM guard),
  'public_write_fingerprint', (SELECT public_writes.fingerprint FROM public_writes)
);
