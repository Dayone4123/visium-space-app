BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'files'
      AND column_name = 'content_validation_status'
      AND column_default LIKE '%PENDING%'
      AND is_nullable = 'NO'
  ) THEN
    RAISE EXCEPTION 'content validation status missing or unsafe default';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'files_protect_validation_fields' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'file validation protection trigger missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'files'
      AND policyname = 'files_content_validation_select'
      AND permissive = 'RESTRICTIVE'
      AND cmd = 'SELECT'
  ) THEN
    RAISE EXCEPTION 'file validation restrictive policy missing';
  END IF;
END
$$;

ROLLBACK;
SELECT 'FILE_CONTENT_VALIDATION_DEPLOY_SELFTEST_OK' AS result;
