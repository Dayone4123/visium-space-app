BEGIN TRANSACTION READ ONLY;

-- One file and two requests in the fixed window.
-- Source values stay inside the query. The result is counts and flags only.

WITH bounds AS (
  SELECT
    timestamptz '2026-09-28 05:00:00+00' AS win_start,
    timestamptz '2026-09-28 06:30:00+00' AS win_end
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
project_one AS (
  SELECT jobs.id, jobs.project_id, jobs.deletion_request_id
  FROM public.project_deletion_jobs AS jobs
  WHERE (SELECT count(*) FROM project_window) = 1
    AND jobs.id IN (SELECT project_window.id FROM project_window)
),
project_files AS (
  SELECT files.id
  FROM public.files AS files
  JOIN project_one ON files.project_id = project_one.project_id
),
file_one AS (
  SELECT
    files.project_id,
    files.storage_path,
    files.thumbnail_storage_path,
    files.url,
    files.lifecycle_status,
    files.deletion_requested_by
  FROM public.files AS files
  WHERE (SELECT count(*) FROM project_window) = 1
    AND (SELECT count(*) FROM project_files) = 1
    AND files.id IN (SELECT project_files.id FROM project_files)
),
client_clicks AS (
  SELECT audit_log.id, audit_log.target_user_id, audit_log.metadata
  FROM public.admin_audit_log AS audit_log
  CROSS JOIN bounds
  WHERE audit_log.action_type = 'DELETE'
    AND audit_log.created_at >= bounds.win_start
    AND audit_log.created_at < bounds.win_end
    AND audit_log.metadata->>'source' = 'deletion_request'
    AND audit_log.metadata->>'kind' = 'designer_client'
),
client_matched AS (
  SELECT requests.user_id
  FROM client_clicks
  JOIN public.deletion_requests AS requests
    ON requests.request_kind = 'designer_client'
   AND client_clicks.metadata->>'requestId' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
   AND lower(requests.id::text) = lower(client_clicks.metadata->>'requestId')
   AND requests.user_id IS NOT DISTINCT FROM client_clicks.target_user_id
),
client_one AS (
  SELECT client_matched.user_id
  FROM client_matched
  WHERE (SELECT count(*) FROM client_clicks) = 1
    AND (SELECT count(*) FROM client_matched) = 1
),
counts AS (
  SELECT
    (SELECT count(*) FROM project_window) AS project_count,
    (SELECT count(*) FROM project_files) AS file_count,
    (SELECT count(*) FROM client_clicks) AS client_click_count,
    (SELECT count(*) FROM client_matched) AS client_match_count
),
allowed_owners AS (
  SELECT members.member_id
  FROM (
    SELECT projects.client_id AS member_id
    FROM public.projects AS projects
    JOIN project_one ON projects.id = project_one.project_id
    UNION
    SELECT projects.designer_id
    FROM public.projects AS projects
    JOIN project_one ON projects.id = project_one.project_id
    UNION
    SELECT files.uploader_id
    FROM public.files AS files
    JOIN project_one ON files.project_id = project_one.project_id
    UNION
    SELECT messages.sender_id
    FROM public.messages AS messages
    JOIN project_one ON messages.project_id = project_one.project_id
  ) AS members
  WHERE members.member_id IS NOT NULL
),
inputs AS (
  SELECT
    'cover'::text AS source,
    projects.cover_url AS raw,
    projects.id::text AS project_text,
    projects.client_id::text AS client_text,
    projects.designer_id::text AS designer_text
  FROM public.projects AS projects
  JOIN project_one ON projects.id = project_one.project_id
  UNION ALL
  SELECT
    'image'::text,
    projects.image_url,
    projects.id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM public.projects AS projects
  JOIN project_one ON projects.id = project_one.project_id
  UNION ALL
  SELECT
    'storage_path'::text,
    file_one.storage_path,
    file_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM file_one
  JOIN public.projects AS projects ON projects.id = file_one.project_id
  UNION ALL
  SELECT
    'thumbnail'::text,
    file_one.thumbnail_storage_path,
    file_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM file_one
  JOIN public.projects AS projects ON projects.id = file_one.project_id
  UNION ALL
  SELECT
    'url'::text,
    file_one.url,
    file_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM file_one
  JOIN public.projects AS projects ON projects.id = file_one.project_id
  UNION ALL
  SELECT
    'questionnaire_1'::text,
    questionnaires.designer_file_url,
    project_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM public.project_questionnaires AS questionnaires
  JOIN project_one ON questionnaires.project_id = project_one.project_id
  JOIN public.projects AS projects ON projects.id = project_one.project_id
  UNION ALL
  SELECT
    'questionnaire_2'::text,
    questionnaires.client_response_url,
    project_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM public.project_questionnaires AS questionnaires
  JOIN project_one ON questionnaires.project_id = project_one.project_id
  JOIN public.projects AS projects ON projects.id = project_one.project_id
  UNION ALL
  SELECT
    'attachment'::text,
    messages.attachment_url,
    project_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM public.messages AS messages
  JOIN project_one ON messages.project_id = project_one.project_id
  JOIN public.projects AS projects ON projects.id = project_one.project_id
  UNION ALL
  SELECT
    'listing'::text,
    objects.name,
    project_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM storage.objects AS objects
  JOIN project_one ON true
  JOIN public.projects AS projects ON projects.id = project_one.project_id
  WHERE objects.bucket_id IN ('project-files', 'chat-attachments')
    AND split_part(objects.name, '/', 3) = project_one.project_id::text
    AND split_part(objects.name, '/', 2) IN ('projects', 'chat')
),
marked AS (
  SELECT
    inputs.source,
    coalesce(inputs.raw, '') AS raw,
    btrim(coalesce(inputs.raw, '')) AS trimmed,
    inputs.project_text,
    inputs.client_text,
    inputs.designer_text,
    CASE
      WHEN btrim(coalesce(inputs.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/public/project-files/' IN btrim(coalesce(inputs.raw, ''))) > 0
        THEN '/storage/v1/object/public/project-files/'
      WHEN btrim(coalesce(inputs.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/sign/project-files/' IN btrim(coalesce(inputs.raw, ''))) > 0
        THEN '/storage/v1/object/sign/project-files/'
      WHEN btrim(coalesce(inputs.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/authenticated/project-files/' IN btrim(coalesce(inputs.raw, ''))) > 0
        THEN '/storage/v1/object/authenticated/project-files/'
      WHEN btrim(coalesce(inputs.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/public/chat-attachments/' IN btrim(coalesce(inputs.raw, ''))) > 0
        THEN '/storage/v1/object/public/chat-attachments/'
      WHEN btrim(coalesce(inputs.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/sign/chat-attachments/' IN btrim(coalesce(inputs.raw, ''))) > 0
        THEN '/storage/v1/object/sign/chat-attachments/'
      WHEN btrim(coalesce(inputs.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/authenticated/chat-attachments/' IN btrim(coalesce(inputs.raw, ''))) > 0
        THEN '/storage/v1/object/authenticated/chat-attachments/'
      ELSE NULL
    END AS marker
  FROM inputs
),
staged AS (
  SELECT
    marked.*,
    CASE
      WHEN marked.trimmed = '' THEN 'ignore'
      WHEN marked.trimmed ~ '[[:cntrl:]]'
        OR marked.trimmed ~ '[∕⁄＼／∖]'
        OR marked.trimmed ~* '%2e|%2f|%5c|%00|%25'
        OR marked.trimmed ~ '\\'
        THEN 'reject'
      WHEN marked.trimmed ~* '^https?://' AND marked.marker IS NULL THEN 'ignore'
      WHEN marked.trimmed !~* '^https?://' AND position('/' IN marked.trimmed) = 0 THEN 'ignore'
      WHEN marked.trimmed !~* '^https?://' AND marked.trimmed ~ '[?#]' THEN 'reject'
      ELSE 'pending'
    END AS pre_verdict,
    CASE
      WHEN marked.trimmed ~* '^https?://' AND marked.marker IS NOT NULL THEN
        btrim(split_part(split_part(substring(marked.trimmed FROM position(marked.marker IN marked.trimmed) + char_length(marked.marker)), '?', 1), '#', 1))
      ELSE marked.trimmed
    END AS path,
    CASE
      WHEN regexp_replace(marked.raw, '^/+', '') = '' THEN ''
      WHEN left(regexp_replace(marked.raw, '^/+', ''), char_length('project-files/')) = 'project-files/'
        THEN substr(regexp_replace(marked.raw, '^/+', ''), char_length('project-files/') + 1)
      ELSE regexp_replace(marked.raw, '^/+', '')
    END AS file_key,
    CASE
      WHEN marked.trimmed ~* '^https?://' AND marked.marker IS NOT NULL THEN
        btrim(split_part(split_part(substring(marked.trimmed FROM position(marked.marker IN marked.trimmed) + char_length(marked.marker)), '?', 1), '#', 1))
      ELSE regexp_replace(marked.trimmed, '^/+', '')
    END AS dup_source
  FROM marked
),
verdicts AS (
  SELECT
    staged.*,
    CASE
      WHEN staged.pre_verdict <> 'pending' THEN staged.pre_verdict
      WHEN staged.path = ''
        OR char_length(staged.path) > 1024
        OR staged.path ~ '[[:cntrl:]]'
        OR staged.path ~ '[∕⁄＼／∖]'
        OR staged.path ~* '%2e|%2f|%5c|%00|%25'
        OR staged.path ~ '\.\.|\\|^/|//'
        OR staged.path ~ '[?#]'
        OR EXISTS (
          SELECT 1
          FROM regexp_split_to_table(staged.path, '/') AS seg
          WHERE seg IN ('', '.', '..')
        )
        OR split_part(staged.path, '/', 2) NOT IN ('projects', 'chat')
        OR split_part(staged.path, '/', 2) = 'legal'
        OR split_part(staged.path, '/', 3) IS DISTINCT FROM staged.project_text
        OR split_part(staged.path, '/', 4) = ''
        OR split_part(staged.path, '/', 1) !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        OR NOT EXISTS (
          SELECT 1
          FROM allowed_owners
          WHERE allowed_owners.member_id::text = lower(split_part(staged.path, '/', 1))
        )
        THEN 'reject'
      ELSE 'accept'
    END AS project_verdict
  FROM staged
),
classified AS (
  SELECT
    verdicts.source,
    verdicts.project_verdict AS verdict,
    CASE WHEN verdicts.trimmed <> '' THEN '1' ELSE '0' END AS value_present,
    CASE WHEN verdicts.trimmed ~* '^https?://' THEN '1' ELSE '0' END AS absolute_url,
    CASE WHEN verdicts.marker IS NOT NULL THEN '1' ELSE '0' END AS trusted_storage_marker,
    CASE
      WHEN verdicts.marker IS NOT NULL THEN '1'
      WHEN split_part(
        CASE
          WHEN verdicts.dup_source ~* '^project-files/'
            THEN substr(verdicts.dup_source, char_length('project-files/') + 1)
          WHEN verdicts.dup_source ~* '^chat-attachments/'
            THEN substr(verdicts.dup_source, char_length('chat-attachments/') + 1)
          ELSE verdicts.dup_source
        END,
        '/',
        2
      ) IN ('projects', 'chat') THEN '1'
      ELSE '0'
    END AS allowed_bucket,
    CASE
      WHEN verdicts.struct_key <> ''
       AND (
         split_part(verdicts.struct_key, '/', 1) = verdicts.client_text
         OR split_part(verdicts.struct_key, '/', 1) = verdicts.designer_text
       )
        THEN '1'
      ELSE '0'
    END AS owner_prefix_match,
    CASE
      WHEN split_part(verdicts.struct_key, '/', 2) = 'projects'
       AND split_part(verdicts.struct_key, '/', 3) = verdicts.project_text
       AND verdicts.project_text <> ''
        THEN '1'
      ELSE '0'
    END AS project_prefix_match,
    CASE WHEN position('?' IN verdicts.trimmed) > 0 THEN '1' ELSE '0' END AS query_present,
    CASE WHEN position('#' IN verdicts.trimmed) > 0 THEN '1' ELSE '0' END AS fragment_present,
    CASE WHEN verdicts.project_verdict = 'reject' THEN '0' ELSE '1' END AS parser_accepts_for_project_deletion,
    CASE WHEN verdicts.user_key <> '' THEN '1' ELSE '0' END AS parser_produces_user_archive_object,
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM storage.objects AS objects
        WHERE (
          verdicts.file_key <> ''
          AND objects.bucket_id = 'project-files'
          AND objects.name = verdicts.file_key
        ) OR (
          verdicts.project_verdict = 'accept'
          AND split_part(verdicts.path, '/', 2) = 'projects'
          AND objects.bucket_id = 'project-files'
          AND objects.name = verdicts.path
        ) OR (
          verdicts.project_verdict = 'accept'
          AND split_part(verdicts.path, '/', 2) = 'chat'
          AND objects.bucket_id = 'chat-attachments'
          AND objects.name = verdicts.path
        ) OR (
          verdicts.user_key <> ''
          AND objects.bucket_id = 'project-files'
          AND objects.name = verdicts.user_key
        )
      ) THEN '1'
      ELSE '0'
    END AS object_exists_full,
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM storage.objects AS objects
        WHERE (
          verdicts.project_verdict = 'accept'
          AND split_part(verdicts.path, '/', 2) = 'projects'
          AND objects.bucket_id = 'project-files'
          AND objects.name = verdicts.path
        ) OR (
          verdicts.project_verdict = 'accept'
          AND split_part(verdicts.path, '/', 2) = 'chat'
          AND objects.bucket_id = 'chat-attachments'
          AND objects.name = verdicts.path
        ) OR (
          verdicts.user_key <> ''
          AND objects.bucket_id = 'project-files'
          AND objects.name = verdicts.user_key
        )
      ) THEN '1'
      ELSE '0'
    END AS object_exists_url
  FROM (
    SELECT
      verdicts.*,
      CASE
        WHEN verdicts.marker IS NOT NULL THEN verdicts.dup_source
        ELSE verdicts.file_key
      END AS struct_key,
      CASE
        WHEN verdicts.raw = '' THEN ''
        WHEN position('/' IN verdicts.raw) > 0 AND verdicts.raw !~* '^https?:' THEN
          regexp_replace(verdicts.raw, '^project-files/', '')
        WHEN position('/project-files/' IN verdicts.raw) = 0 THEN ''
        WHEN split_part(substring(verdicts.raw FROM position('/project-files/' IN verdicts.raw) + char_length('/project-files/')), '?', 1) = '' THEN ''
        WHEN regexp_replace(
          split_part(substring(verdicts.raw FROM position('/project-files/' IN verdicts.raw) + char_length('/project-files/')), '?', 1),
          '%[0-9A-Fa-f]{2}',
          '',
          'g'
        ) ~ '%' THEN ''
        ELSE split_part(substring(verdicts.raw FROM position('/project-files/' IN verdicts.raw) + char_length('/project-files/')), '?', 1)
      END AS user_key
    FROM verdicts
  ) AS verdicts
),
source_names AS (
  SELECT names.source
  FROM (
    VALUES
      ('attachment'),
      ('cover'),
      ('image'),
      ('listing'),
      ('questionnaire_1'),
      ('questionnaire_2'),
      ('storage_path'),
      ('thumbnail'),
      ('url')
  ) AS names(source)
),
source_counts AS (
  SELECT
    source_names.source,
    count(classified.verdict) FILTER (WHERE classified.verdict = 'accept') AS accept_n,
    count(classified.verdict) FILTER (WHERE classified.verdict = 'ignore') AS ignore_n,
    count(classified.verdict) FILTER (WHERE classified.verdict = 'reject') AS reject_n
  FROM source_names
  LEFT JOIN classified ON classified.source = source_names.source
  GROUP BY source_names.source
),
client_projects AS (
  SELECT projects.id
  FROM public.projects AS projects
  JOIN client_one ON projects.client_id = client_one.user_id
    OR projects.designer_id = client_one.user_id
),
ref_values AS (
  SELECT 'storage_path'::text AS origin, 'project-files'::text AS bucket, files.storage_path AS raw
  FROM public.files AS files
  JOIN client_projects ON files.project_id = client_projects.id
  WHERE coalesce(files.storage_path, '') <> ''
  UNION ALL
  SELECT 'files_url'::text, 'project-files'::text, files.url
  FROM public.files AS files
  JOIN client_projects ON files.project_id = client_projects.id
  WHERE coalesce(files.storage_path, '') = ''
    AND coalesce(files.url, '') <> ''
  UNION ALL
  SELECT 'thumbnail'::text, 'project-files'::text, files.thumbnail_storage_path
  FROM public.files AS files
  JOIN client_projects ON files.project_id = client_projects.id
  WHERE coalesce(files.thumbnail_storage_path, '') <> ''
  UNION ALL
  SELECT 'other'::text, 'project-files'::text, projects.cover_url
  FROM public.projects AS projects
  JOIN client_projects ON projects.id = client_projects.id
  WHERE coalesce(projects.cover_url, '') <> ''
  UNION ALL
  SELECT 'other'::text, 'chat-attachments'::text, messages.attachment_url
  FROM public.messages AS messages
  JOIN client_projects ON messages.project_id = client_projects.id
  WHERE coalesce(messages.attachment_url, '') <> ''
  UNION ALL
  SELECT 'other'::text, 'project-files'::text, questionnaires.designer_file_url
  FROM public.project_questionnaires AS questionnaires
  JOIN client_projects ON questionnaires.project_id = client_projects.id
  WHERE coalesce(questionnaires.designer_file_url, '') <> ''
),
ref_staged AS (
  SELECT
    ref_values.origin,
    ref_values.bucket,
    ref_values.raw,
    CASE
      WHEN position('/' IN ref_values.raw) > 0 AND ref_values.raw !~* '^https?:' THEN
        CASE
          WHEN left(ref_values.raw, char_length(ref_values.bucket) + 1) = ref_values.bucket || '/'
            THEN substr(ref_values.raw, char_length(ref_values.bucket) + 2)
          ELSE ref_values.raw
        END
      ELSE NULL
    END AS plain_key,
    CASE
      WHEN position('/' IN ref_values.raw) > 0 AND ref_values.raw !~* '^https?:' THEN NULL
      ELSE '/' || ref_values.bucket || '/'
    END AS marker
  FROM ref_values
),
ref_keys AS (
  SELECT
    ref_staged.origin,
    ref_staged.bucket,
    CASE
      WHEN ref_staged.plain_key IS NOT NULL THEN ref_staged.plain_key
      WHEN ref_staged.marker IS NULL OR position(ref_staged.marker IN ref_staged.raw) = 0 THEN ''
      WHEN split_part(substring(ref_staged.raw FROM position(ref_staged.marker IN ref_staged.raw) + char_length(ref_staged.marker)), '?', 1) = '' THEN ''
      WHEN regexp_replace(
        split_part(substring(ref_staged.raw FROM position(ref_staged.marker IN ref_staged.raw) + char_length(ref_staged.marker)), '?', 1),
        '%[0-9A-Fa-f]{2}',
        '',
        'g'
      ) ~ '%' THEN ''
      ELSE split_part(substring(ref_staged.raw FROM position(ref_staged.marker IN ref_staged.raw) + char_length(ref_staged.marker)), '?', 1)
    END AS key
  FROM ref_staged
),
ref_distinct AS (
  SELECT DISTINCT ref_keys.bucket, ref_keys.key
  FROM ref_keys
  WHERE ref_keys.key <> ''
),
ref_totals AS (
  SELECT
    (SELECT count(*) FROM ref_keys WHERE ref_keys.origin = 'storage_path' AND ref_keys.key <> '') AS from_storage_path,
    (SELECT count(*) FROM ref_keys WHERE ref_keys.origin = 'thumbnail' AND ref_keys.key <> '') AS from_thumbnail,
    (SELECT count(*) FROM ref_keys WHERE ref_keys.origin = 'files_url' AND ref_keys.key <> '') AS from_files_url,
    (SELECT count(*) FROM ref_keys WHERE ref_keys.origin = 'other' AND ref_keys.key <> '') AS from_other,
    (SELECT count(*) FROM ref_distinct) AS parsed_n,
    (
      SELECT count(*)
      FROM ref_distinct
      WHERE EXISTS (
        SELECT 1
        FROM storage.objects AS objects
        WHERE objects.bucket_id = ref_distinct.bucket
          AND objects.name = ref_distinct.key
      )
    ) AS existing_n,
    (SELECT count(*) FROM ref_keys WHERE ref_keys.key = '') AS invalid_n
),
wide AS (
  SELECT
    CASE (SELECT file_one.lifecycle_status::text FROM file_one)
      WHEN 'PENDING_DELETION' THEN 'pending_deletion'
      WHEN 'ACTIVE' THEN 'active'
      ELSE 'unrecognized'
    END AS file_lifecycle,
    CASE
      WHEN (SELECT file_one.lifecycle_status::text FROM file_one) = 'PENDING_DELETION' THEN '1'
      ELSE '0'
    END AS file_status_allows_approval,
    CASE
      WHEN (SELECT file_one.deletion_requested_by FROM file_one) IS NOT NULL THEN '1'
      ELSE '0'
    END AS deletion_request_marker_present,
    coalesce((SELECT classified.object_exists_full FROM classified WHERE classified.source = 'storage_path'), '0') AS original_object_exists,
    coalesce((SELECT classified.object_exists_full FROM classified WHERE classified.source = 'thumbnail'), '0') AS thumbnail_object_exists,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'cover'), 0) AS cover_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'cover'), 0) AS cover_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'cover'), 0) AS cover_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'image'), 0) AS image_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'image'), 0) AS image_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'image'), 0) AS image_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'storage_path'), 0) AS storage_path_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'storage_path'), 0) AS storage_path_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'storage_path'), 0) AS storage_path_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'thumbnail'), 0) AS thumbnail_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'thumbnail'), 0) AS thumbnail_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'thumbnail'), 0) AS thumbnail_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'url'), 0) AS url_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'url'), 0) AS url_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'url'), 0) AS url_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'questionnaire_1'), 0) AS questionnaire_1_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'questionnaire_1'), 0) AS questionnaire_1_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'questionnaire_1'), 0) AS questionnaire_1_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'questionnaire_2'), 0) AS questionnaire_2_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'questionnaire_2'), 0) AS questionnaire_2_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'questionnaire_2'), 0) AS questionnaire_2_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'attachment'), 0) AS attachment_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'attachment'), 0) AS attachment_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'attachment'), 0) AS attachment_reject,
    coalesce((SELECT source_counts.accept_n FROM source_counts WHERE source_counts.source = 'listing'), 0) AS listing_accept,
    coalesce((SELECT source_counts.ignore_n FROM source_counts WHERE source_counts.source = 'listing'), 0) AS listing_ignore,
    coalesce((SELECT source_counts.reject_n FROM source_counts WHERE source_counts.source = 'listing'), 0) AS listing_reject,
    coalesce((SELECT classified.value_present FROM classified WHERE classified.source = 'url'), '0') AS url_value_present,
    coalesce((SELECT classified.absolute_url FROM classified WHERE classified.source = 'url'), '0') AS url_absolute_url,
    coalesce((SELECT classified.trusted_storage_marker FROM classified WHERE classified.source = 'url'), '0') AS url_trusted_storage_marker,
    coalesce((SELECT classified.allowed_bucket FROM classified WHERE classified.source = 'url'), '0') AS url_allowed_bucket,
    coalesce((SELECT classified.owner_prefix_match FROM classified WHERE classified.source = 'url'), '0') AS url_owner_prefix_match,
    coalesce((SELECT classified.project_prefix_match FROM classified WHERE classified.source = 'url'), '0') AS url_project_prefix_match,
    coalesce((SELECT classified.query_present FROM classified WHERE classified.source = 'url'), '0') AS url_query_present,
    coalesce((SELECT classified.fragment_present FROM classified WHERE classified.source = 'url'), '0') AS url_fragment_present,
    coalesce((SELECT classified.parser_accepts_for_project_deletion FROM classified WHERE classified.source = 'url'), '0') AS url_parser_accepts_for_project_deletion,
    coalesce((SELECT classified.parser_produces_user_archive_object FROM classified WHERE classified.source = 'url'), '0') AS url_parser_produces_user_archive_object,
    coalesce((SELECT classified.object_exists_url FROM classified WHERE classified.source = 'url'), '0') AS url_corresponding_storage_object_exists,
    coalesce((SELECT ref_totals.from_storage_path FROM ref_totals), 0) AS referenced_from_storage_path,
    coalesce((SELECT ref_totals.from_thumbnail FROM ref_totals), 0) AS referenced_from_thumbnail,
    coalesce((SELECT ref_totals.from_files_url FROM ref_totals), 0) AS referenced_from_files_url,
    coalesce((SELECT ref_totals.from_other FROM ref_totals), 0) AS referenced_from_other_fields,
    coalesce((SELECT ref_totals.parsed_n FROM ref_totals), 0) AS parsed_reference_count,
    coalesce((SELECT ref_totals.existing_n FROM ref_totals), 0) AS existing_reference_count,
    coalesce((SELECT ref_totals.parsed_n - ref_totals.existing_n FROM ref_totals), 0) AS missing_reference_count,
    coalesce((SELECT ref_totals.invalid_n FROM ref_totals), 0) AS invalid_or_unparseable_reference_count
),
report AS (
  SELECT keys.key, keys.value
  FROM wide
  CROSS JOIN LATERAL (
    VALUES
      ('attachment_accept', wide.attachment_accept::text),
      ('attachment_ignore', wide.attachment_ignore::text),
      ('attachment_reject', wide.attachment_reject::text),
      ('cover_accept', wide.cover_accept::text),
      ('cover_ignore', wide.cover_ignore::text),
      ('cover_reject', wide.cover_reject::text),
      ('deletion_request_marker_present', wide.deletion_request_marker_present),
      ('existing_reference_count', wide.existing_reference_count::text),
      ('file_lifecycle', wide.file_lifecycle),
      ('file_status_allows_approval', wide.file_status_allows_approval),
      ('image_accept', wide.image_accept::text),
      ('image_ignore', wide.image_ignore::text),
      ('image_reject', wide.image_reject::text),
      ('invalid_or_unparseable_reference_count', wide.invalid_or_unparseable_reference_count::text),
      ('listing_accept', wide.listing_accept::text),
      ('listing_ignore', wide.listing_ignore::text),
      ('listing_reject', wide.listing_reject::text),
      ('missing_reference_count', wide.missing_reference_count::text),
      ('original_object_exists', wide.original_object_exists),
      ('parsed_reference_count', wide.parsed_reference_count::text),
      ('questionnaire_1_accept', wide.questionnaire_1_accept::text),
      ('questionnaire_1_ignore', wide.questionnaire_1_ignore::text),
      ('questionnaire_1_reject', wide.questionnaire_1_reject::text),
      ('questionnaire_2_accept', wide.questionnaire_2_accept::text),
      ('questionnaire_2_ignore', wide.questionnaire_2_ignore::text),
      ('questionnaire_2_reject', wide.questionnaire_2_reject::text),
      ('referenced_from_files_url', wide.referenced_from_files_url::text),
      ('referenced_from_other_fields', wide.referenced_from_other_fields::text),
      ('referenced_from_storage_path', wide.referenced_from_storage_path::text),
      ('referenced_from_thumbnail', wide.referenced_from_thumbnail::text),
      ('storage_path_accept', wide.storage_path_accept::text),
      ('storage_path_ignore', wide.storage_path_ignore::text),
      ('storage_path_reject', wide.storage_path_reject::text),
      ('thumbnail_accept', wide.thumbnail_accept::text),
      ('thumbnail_ignore', wide.thumbnail_ignore::text),
      ('thumbnail_object_exists', wide.thumbnail_object_exists),
      ('thumbnail_reject', wide.thumbnail_reject::text),
      ('url_absolute_url', wide.url_absolute_url),
      ('url_accept', wide.url_accept::text),
      ('url_allowed_bucket', wide.url_allowed_bucket),
      ('url_corresponding_storage_object_exists', wide.url_corresponding_storage_object_exists),
      ('url_fragment_present', wide.url_fragment_present),
      ('url_ignore', wide.url_ignore::text),
      ('url_owner_prefix_match', wide.url_owner_prefix_match),
      ('url_parser_accepts_for_project_deletion', wide.url_parser_accepts_for_project_deletion),
      ('url_parser_produces_user_archive_object', wide.url_parser_produces_user_archive_object),
      ('url_project_prefix_match', wide.url_project_prefix_match),
      ('url_query_present', wide.url_query_present),
      ('url_reject', wide.url_reject::text),
      ('url_trusted_storage_marker', wide.url_trusted_storage_marker),
      ('url_value_present', wide.url_value_present)
  ) AS keys(key, value)
),
lines AS (
  SELECT 'FILE_SOURCE_AUDIT_AMBIGUOUS'::text AS line
  FROM counts
  WHERE counts.project_count > 1
     OR counts.file_count > 1
     OR counts.client_click_count > 1
     OR counts.client_match_count > 1
  UNION ALL
  SELECT 'FILE_SOURCE_AUDIT_NO_CANDIDATE'::text
  FROM counts
  WHERE counts.project_count <= 1
    AND counts.file_count <= 1
    AND counts.client_click_count <= 1
    AND counts.client_match_count <= 1
    AND (
      counts.project_count <> 1
      OR counts.file_count <> 1
      OR counts.client_click_count <> 1
      OR counts.client_match_count <> 1
    )
  UNION ALL
  SELECT report.key || '=' || report.value
  FROM report
  CROSS JOIN counts
  WHERE counts.project_count = 1
    AND counts.file_count = 1
    AND counts.client_click_count = 1
    AND counts.client_match_count = 1
)
SELECT lines.line
FROM lines
ORDER BY lines.line;

COMMIT;
