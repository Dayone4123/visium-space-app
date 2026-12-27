-- Deploy B. One transaction. Any error rolls the bucket change back.
-- Apply with psql -v ON_ERROR_STOP=1. Idempotent. Does not delete objects,
-- rewrite profiles, or change any other bucket.

BEGIN;

DO $$
DECLARE
  updated_rows integer;
  is_public boolean;
  size_limit bigint;
  mime text[];
BEGIN
  UPDATE storage.buckets
  SET public = false,
      file_size_limit = 5242880,
      allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
  WHERE id = 'avatars';
  GET DIAGNOSTICS updated_rows = ROW_COUNT;
  IF updated_rows <> 1 THEN
    RAISE EXCEPTION 'avatars bucket update affected % rows', updated_rows;
  END IF;

  SELECT public, file_size_limit, allowed_mime_types
    INTO is_public, size_limit, mime
  FROM storage.buckets
  WHERE id = 'avatars';

  IF is_public IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'avatars bucket is not private';
  END IF;
  IF size_limit IS DISTINCT FROM 5242880 THEN
    RAISE EXCEPTION 'avatars size limit';
  END IF;
  IF mime IS DISTINCT FROM ARRAY['image/jpeg', 'image/png', 'image/webp']::text[] THEN
    RAISE EXCEPTION 'avatars mime allow-list';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'auth_read_vizium_objects'
  ) THEN
    RAISE EXCEPTION 'owner and admin read policy missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'users_own_storage_prefix'
  ) THEN
    RAISE EXCEPTION 'owner write policy missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'admins_manage_storage'
  ) THEN
    RAISE EXCEPTION 'admin storage policy missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (
        policyname = 'public_read_vizium_buckets'
        OR 'anon' = ANY (roles)
        OR 'public' = ANY (roles)
      )
  ) THEN
    RAISE EXCEPTION 'public avatar read policy present';
  END IF;
END $$;

COMMIT;
