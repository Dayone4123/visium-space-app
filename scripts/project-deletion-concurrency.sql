-- Index backstop. The two-session lock, lease, and connection-drop checks live in
-- scripts/project-deletion-concurrency.mjs and need a real PostgreSQL server.
--
-- Session A: begin_project_deletion for a synthetic project and leave the
-- transaction open after the advisory lock.
-- Session B: the same call must block, then return the same job id.
-- This file only proves the unique backstop when dblink is unavailable.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE indexname = 'project_deletion_jobs_one_open_project_idx'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%WHERE%'
  ) THEN
    RAISE EXCEPTION 'project_deletion_concurrency_index_missing';
  END IF;
  IF to_regprocedure('public.dblink(text,text)') IS NULL THEN
    RAISE NOTICE 'project_deletion_concurrency_single_session_index_only';
  END IF;
END $$;
