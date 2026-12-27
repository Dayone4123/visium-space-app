BEGIN;
DO $$
BEGIN
  IF to_regclass('public.storage_object_validations') IS NULL THEN RAISE EXCEPTION 'validation_registry_missing'; END IF;
  IF to_regprocedure('public.can_validate_storage_object(text,text)') IS NULL THEN RAISE EXCEPTION 'validation_rpc_missing'; END IF;
  IF to_regprocedure('public.storage_object_is_releasable(uuid)') IS NULL THEN RAISE EXCEPTION 'quarantine_gate_missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='files' AND column_name='content_sha256'
  ) THEN RAISE EXCEPTION 'full_hash_missing'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='file_approval_events' AND column_name='content_sha256'
  ) THEN RAISE EXCEPTION 'approval_hash_missing'; END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='storage' AND tablename='objects'
      AND policyname IN ('users_own_storage_prefix','admins_manage_storage','designers_write_client_project_folder')
  ) THEN RAISE EXCEPTION 'overwrite_policy_still_present'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
      AND policyname='storage_quarantine_select' AND permissive='RESTRICTIVE' AND cmd='SELECT'
  ) THEN RAISE EXCEPTION 'storage_quarantine_missing'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='objects_register_validation' AND tgenabled='O') THEN
    RAISE EXCEPTION 'storage_validation_trigger_missing';
  END IF;
  RAISE NOTICE 'UNIFIED_STORAGE_VALIDATION_SELFTEST_OK';
END $$;
ROLLBACK;
