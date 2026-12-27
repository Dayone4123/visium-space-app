BEGIN TRANSACTION READ ONLY;

-- One file on the single designer_project job in the fixed window.
-- Original and thumbnail are classified separately. Values stay in the query.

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
project_request AS (
  SELECT requests.id, requests.request_kind
  FROM public.deletion_requests AS requests
  JOIN project_one ON project_one.deletion_request_id = requests.id
),
project_files AS (
  SELECT files.id
  FROM public.files AS files
  JOIN project_one ON files.project_id = project_one.project_id
),
file_one AS (
  SELECT
    files.id,
    files.project_id,
    files.uploader_id,
    files.storage_path,
    files.thumbnail_storage_path
  FROM public.files AS files
  WHERE (SELECT count(*) FROM project_window) = 1
    AND (SELECT count(*) FROM project_files) = 1
    AND files.id IN (SELECT project_files.id FROM project_files)
),
counts AS (
  SELECT
    (SELECT count(*) FROM project_window) AS project_count,
    (SELECT count(*) FROM project_files) AS file_count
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
sides AS (
  SELECT
    'original'::text AS side,
    file_one.storage_path AS raw,
    file_one.project_id::text AS project_text,
    projects.client_id::text AS client_text,
    projects.designer_id::text AS designer_text
  FROM file_one
  JOIN public.projects AS projects ON projects.id = file_one.project_id
  UNION ALL
  SELECT
    'thumb'::text,
    file_one.thumbnail_storage_path,
    file_one.project_id::text,
    projects.client_id::text,
    projects.designer_id::text
  FROM file_one
  JOIN public.projects AS projects ON projects.id = file_one.project_id
),
marked AS (
  SELECT
    sides.side,
    coalesce(sides.raw, '') AS raw,
    btrim(coalesce(sides.raw, '')) AS trimmed,
    sides.project_text,
    sides.client_text,
    sides.designer_text,
    CASE
      WHEN btrim(coalesce(sides.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/public/project-files/' IN btrim(coalesce(sides.raw, ''))) > 0
        THEN '/storage/v1/object/public/project-files/'
      WHEN btrim(coalesce(sides.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/sign/project-files/' IN btrim(coalesce(sides.raw, ''))) > 0
        THEN '/storage/v1/object/sign/project-files/'
      WHEN btrim(coalesce(sides.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/authenticated/project-files/' IN btrim(coalesce(sides.raw, ''))) > 0
        THEN '/storage/v1/object/authenticated/project-files/'
      WHEN btrim(coalesce(sides.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/public/chat-attachments/' IN btrim(coalesce(sides.raw, ''))) > 0
        THEN '/storage/v1/object/public/chat-attachments/'
      WHEN btrim(coalesce(sides.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/sign/chat-attachments/' IN btrim(coalesce(sides.raw, ''))) > 0
        THEN '/storage/v1/object/sign/chat-attachments/'
      WHEN btrim(coalesce(sides.raw, '')) ~* '^https?://'
       AND position('/storage/v1/object/authenticated/chat-attachments/' IN btrim(coalesce(sides.raw, ''))) > 0
        THEN '/storage/v1/object/authenticated/chat-attachments/'
      ELSE NULL
    END AS marker
  FROM sides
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
flagged AS (
  SELECT
    verdicts.side,
    CASE WHEN verdicts.trimmed <> '' THEN '1' ELSE '0' END AS value_present,
    CASE
      WHEN verdicts.trimmed ~* '^https?://' THEN '1'
      ELSE '0'
    END AS absolute_url,
    CASE
      WHEN verdicts.trimmed <> ''
       AND verdicts.trimmed !~* '^https?://'
       AND position('/' IN verdicts.trimmed) > 0
        THEN '1'
      ELSE '0'
    END AS storage_object_key,
    CASE WHEN verdicts.trimmed ~ '^/' THEN '1' ELSE '0' END AS leading_slash,
    CASE
      WHEN verdicts.trimmed ~* '%2e|%2f|%5c|%00|%25' THEN '1'
      ELSE '0'
    END AS encoded_separators,
    CASE
      WHEN verdicts.dup_source ~* '^(project-files|chat-attachments)/'
        OR verdicts.dup_source ~* '(project-files|chat-attachments)/(project-files|chat-attachments)/'
        THEN '1'
      ELSE '0'
    END AS duplicated_bucket_or_prefix,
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
    CASE
      WHEN verdicts.file_key = '' THEN '1'
      WHEN verdicts.file_key ~ '\.\.|\\|^/|//' THEN '0'
      WHEN coalesce(array_length(string_to_array(verdicts.file_key, '/'), 1), 0) < 4 THEN '0'
      WHEN split_part(verdicts.file_key, '/', 2) <> 'projects' THEN '0'
      WHEN split_part(verdicts.file_key, '/', 3) IS DISTINCT FROM verdicts.project_text THEN '0'
      WHEN verdicts.file_key_owner IS DISTINCT FROM verdicts.client_text
       AND verdicts.file_key_owner IS DISTINCT FROM verdicts.designer_text THEN '0'
      ELSE '1'
    END AS parser_accepts_for_file_deletion,
    CASE
      WHEN verdicts.project_verdict = 'reject' THEN '0'
      ELSE '1'
    END AS parser_accepts_for_project_deletion,
    CASE WHEN verdicts.user_key <> '' THEN '1' ELSE '0' END AS parser_accepts_for_user_archive,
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
    END AS corresponding_storage_object_exists
  FROM (
    SELECT
      verdicts.*,
      CASE
        WHEN verdicts.marker IS NOT NULL THEN verdicts.dup_source
        ELSE verdicts.file_key
      END AS struct_key,
      split_part(verdicts.file_key, '/', 1) AS file_key_owner,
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
links AS (
  SELECT
    CASE
      WHEN file_one.project_id IS NOT DISTINCT FROM project_one.project_id
       AND project_request.request_kind = 'designer_project'
       AND project_request.id IS NOT DISTINCT FROM project_one.deletion_request_id
        THEN '1'
      ELSE '0'
    END AS file_matches_project_request,
    CASE
      WHEN (SELECT count(*) FROM client_clicks) = 1
       AND (SELECT count(*) FROM client_matched) = 1
       AND (
         file_one.uploader_id IS NOT DISTINCT FROM (SELECT client_one.user_id FROM client_one)
         OR projects.client_id IS NOT DISTINCT FROM (SELECT client_one.user_id FROM client_one)
         OR projects.designer_id IS NOT DISTINCT FROM (SELECT client_one.user_id FROM client_one)
       )
        THEN '1'
      ELSE '0'
    END AS file_matches_client_user
  FROM file_one
  JOIN project_one ON project_one.project_id = file_one.project_id
  JOIN project_request ON project_request.id = project_one.deletion_request_id
  JOIN public.projects AS projects ON projects.id = file_one.project_id
),
wide AS (
  SELECT
    links.file_matches_client_user,
    links.file_matches_project_request,
    original.value_present AS original_value_present,
    original.storage_object_key AS original_storage_object_key,
    original.absolute_url AS original_absolute_url,
    original.allowed_bucket AS original_allowed_bucket,
    original.owner_prefix_match AS original_owner_prefix_match,
    original.project_prefix_match AS original_project_prefix_match,
    original.leading_slash AS original_leading_slash,
    original.encoded_separators AS original_encoded_separators,
    original.duplicated_bucket_or_prefix AS original_duplicated_bucket_or_prefix,
    original.parser_accepts_for_file_deletion AS original_parser_accepts_for_file_deletion,
    original.parser_accepts_for_project_deletion AS original_parser_accepts_for_project_deletion,
    original.parser_accepts_for_user_archive AS original_parser_accepts_for_user_archive,
    original.corresponding_storage_object_exists AS original_corresponding_storage_object_exists,
    thumb.value_present AS thumb_value_present,
    thumb.storage_object_key AS thumb_storage_object_key,
    thumb.absolute_url AS thumb_absolute_url,
    thumb.allowed_bucket AS thumb_allowed_bucket,
    thumb.owner_prefix_match AS thumb_owner_prefix_match,
    thumb.project_prefix_match AS thumb_project_prefix_match,
    thumb.leading_slash AS thumb_leading_slash,
    thumb.encoded_separators AS thumb_encoded_separators,
    thumb.duplicated_bucket_or_prefix AS thumb_duplicated_bucket_or_prefix,
    thumb.parser_accepts_for_file_deletion AS thumb_parser_accepts_for_file_deletion,
    thumb.parser_accepts_for_project_deletion AS thumb_parser_accepts_for_project_deletion,
    thumb.parser_accepts_for_user_archive AS thumb_parser_accepts_for_user_archive,
    thumb.corresponding_storage_object_exists AS thumb_corresponding_storage_object_exists
  FROM flagged AS original
  JOIN flagged AS thumb ON thumb.side = 'thumb'
  CROSS JOIN links
  WHERE original.side = 'original'
),
flag_lines AS (
  SELECT keys.key || '=' || keys.value AS line
  FROM wide
  CROSS JOIN LATERAL (
    VALUES
      ('file_matches_client_user', wide.file_matches_client_user),
      ('file_matches_project_request', wide.file_matches_project_request),
      ('original_absolute_url', wide.original_absolute_url),
      ('original_allowed_bucket', wide.original_allowed_bucket),
      ('original_corresponding_storage_object_exists', wide.original_corresponding_storage_object_exists),
      ('original_duplicated_bucket_or_prefix', wide.original_duplicated_bucket_or_prefix),
      ('original_encoded_separators', wide.original_encoded_separators),
      ('original_leading_slash', wide.original_leading_slash),
      ('original_owner_prefix_match', wide.original_owner_prefix_match),
      ('original_parser_accepts_for_file_deletion', wide.original_parser_accepts_for_file_deletion),
      ('original_parser_accepts_for_project_deletion', wide.original_parser_accepts_for_project_deletion),
      ('original_parser_accepts_for_user_archive', wide.original_parser_accepts_for_user_archive),
      ('original_project_prefix_match', wide.original_project_prefix_match),
      ('original_storage_object_key', wide.original_storage_object_key),
      ('original_value_present', wide.original_value_present),
      ('thumb_absolute_url', wide.thumb_absolute_url),
      ('thumb_allowed_bucket', wide.thumb_allowed_bucket),
      ('thumb_corresponding_storage_object_exists', wide.thumb_corresponding_storage_object_exists),
      ('thumb_duplicated_bucket_or_prefix', wide.thumb_duplicated_bucket_or_prefix),
      ('thumb_encoded_separators', wide.thumb_encoded_separators),
      ('thumb_leading_slash', wide.thumb_leading_slash),
      ('thumb_owner_prefix_match', wide.thumb_owner_prefix_match),
      ('thumb_parser_accepts_for_file_deletion', wide.thumb_parser_accepts_for_file_deletion),
      ('thumb_parser_accepts_for_project_deletion', wide.thumb_parser_accepts_for_project_deletion),
      ('thumb_parser_accepts_for_user_archive', wide.thumb_parser_accepts_for_user_archive),
      ('thumb_project_prefix_match', wide.thumb_project_prefix_match),
      ('thumb_storage_object_key', wide.thumb_storage_object_key),
      ('thumb_value_present', wide.thumb_value_present)
  ) AS keys(key, value)
),
lines AS (
  SELECT 'FILE_PATH_AUDIT_AMBIGUOUS'::text AS line
  FROM counts
  WHERE counts.project_count > 1
     OR (counts.project_count = 1 AND counts.file_count > 1)
  UNION ALL
  SELECT 'FILE_PATH_AUDIT_NO_CANDIDATE'::text
  FROM counts
  WHERE counts.project_count = 0
     OR (counts.project_count = 1 AND counts.file_count = 0)
  UNION ALL
  SELECT flag_lines.line
  FROM flag_lines
  CROSS JOIN counts
  WHERE counts.project_count = 1
    AND counts.file_count = 1
)
SELECT lines.line
FROM lines
ORDER BY lines.line;

COMMIT;
