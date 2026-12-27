\set ON_ERROR_STOP on

WITH prefixes AS (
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
      WHERE archives.id::text = prefixes.prefix
    ) AS linked
  FROM prefixes
)
SELECT
  'ORPHAN_PREFIX_COUNT=' || count(DISTINCT classified.prefix) FILTER (WHERE classified.is_uuid AND NOT classified.linked)
  || ' ORPHAN_OBJECT_COUNT=' || count(*) FILTER (WHERE classified.is_uuid AND NOT classified.linked)
  || ' LINKED_OBJECT_COUNT=' || count(*) FILTER (WHERE classified.linked)
  || ' OTHER_PREFIX_COUNT=' || count(DISTINCT classified.prefix) FILTER (WHERE NOT classified.is_uuid)
FROM classified;
