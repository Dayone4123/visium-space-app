-- Phase 1: durable project-deletion job. Database only.
-- Does not copy or delete Storage objects. Not wired into deploy-ui.yml.
-- Live catalog 2026-09-25: files/messages/questionnaires/registration targets
-- cascade from projects; activity_logs.project_id is ON DELETE SET NULL;
-- messages_edit_window allows DELETE only for a platform-admin JWT.
-- Dependencies below are named explicitly. This file does not discover
-- child tables at runtime.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.projects') IS NULL
     OR to_regclass('public.files') IS NULL
     OR to_regclass('public.messages') IS NULL
     OR to_regclass('public.file_comments') IS NULL
     OR to_regclass('public.project_questionnaires') IS NULL
     OR to_regclass('public.registration_notify_targets') IS NULL
     OR to_regclass('public.activity_logs') IS NULL
     OR to_regclass('public.deletion_requests') IS NULL
     OR to_regclass('public.deletion_archives') IS NULL
     OR to_regclass('public.admin_audit_log') IS NULL
     OR to_regclass('public.moderation_alerts') IS NULL
     OR to_regclass('public.consent_logs') IS NULL
     OR to_regclass('public.legal_documents') IS NULL
     OR to_regclass('storage.objects') IS NULL
     OR to_regprocedure('public.is_platform_admin()') IS NULL
     OR to_regprocedure('public.session_is_active()') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL
  THEN
    RAISE EXCEPTION 'project_deletion_missing_dependency';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'files_project_id_fkey'
      AND pg_get_constraintdef(oid) ILIKE '%ON DELETE CASCADE%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'messages_project_id_fkey'
      AND pg_get_constraintdef(oid) ILIKE '%ON DELETE CASCADE%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'project_questionnaires_project_id_fkey'
      AND pg_get_constraintdef(oid) ILIKE '%ON DELETE CASCADE%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'file_comments_file_id_fkey'
      AND pg_get_constraintdef(oid) ILIKE '%ON DELETE CASCADE%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registration_notify_targets_project_fk'
      AND pg_get_constraintdef(oid) ILIKE '%ON DELETE CASCADE%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'activity_logs_project_id_fkey'
      AND pg_get_constraintdef(oid) ILIKE '%ON DELETE SET NULL%'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE NOT t.tgisinternal
      AND c.relname = 'messages'
      AND t.tgname = 'messages_edit_window'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects'
      AND column_name IN ('client_id', 'designer_id', 'cover_url', 'image_url')
    HAVING count(*) = 4
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'files'
      AND column_name IN ('project_id', 'storage_path', 'thumbnail_storage_path', 'url', 'uploader_id')
    HAVING count(*) = 5
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'messages'
      AND column_name IN ('project_id', 'attachment_url', 'sender_id')
    HAVING count(*) = 3
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'project_questionnaires'
      AND column_name IN ('project_id', 'designer_file_url', 'client_response_url')
    HAVING count(*) = 3
  ) THEN
    RAISE EXCEPTION 'project_deletion_schema_drift';
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS extensions;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') THEN
    CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
  END IF;
  IF to_regprocedure('extensions.digest(bytea,text)') IS NULL THEN
    RAISE EXCEPTION 'project_deletion_missing_pgcrypto';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.project_deletion_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  deletion_request_id uuid UNIQUE,
  operation_key text NOT NULL UNIQUE,
  initiator_admin_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'archive_preparing',
  archive_id uuid,
  retry_count integer NOT NULL DEFAULT 0,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archive_ready_at timestamptz,
  database_deleted_at timestamptz,
  completed_at timestamptz,
  CONSTRAINT project_deletion_jobs_status_check CHECK (status IN (
    'archive_preparing',
    'archive_failed_retryable',
    'ready_for_database_delete',
    'storage_cleanup_pending',
    'storage_cleanup_failed_retryable',
    'failed_manual_review',
    'completed'
  )),
  CONSTRAINT project_deletion_jobs_error_code_check CHECK (
    error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,40}$'
  ),
  CONSTRAINT project_deletion_jobs_retry_check CHECK (retry_count >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS project_deletion_jobs_one_open_project_idx
  ON public.project_deletion_jobs (project_id)
  WHERE status <> 'completed';

CREATE TABLE IF NOT EXISTS public.project_deletion_job_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.project_deletion_jobs(id) ON DELETE RESTRICT,
  source_bucket text NOT NULL,
  source_object_path text NOT NULL,
  archive_object_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  retry_count integer NOT NULL DEFAULT 0,
  error_code text,
  claimed_until timestamptz,
  claim_token uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_deletion_job_items_bucket_check CHECK (
    source_bucket IN ('project-files', 'chat-attachments')
  ),
  CONSTRAINT project_deletion_job_items_status_check CHECK (status IN (
    'pending', 'copied', 'copy_failed', 'cleaned', 'cleanup_failed'
  )),
  CONSTRAINT project_deletion_job_items_error_code_check CHECK (
    error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,40}$'
  ),
  CONSTRAINT project_deletion_job_items_path_check CHECK (
    char_length(source_object_path) BETWEEN 1 AND 1024
    AND char_length(archive_object_path) BETWEEN 1 AND 96
    AND source_object_path !~* '[[:cntrl:]]|\.\.|\\|^/|//|%2e|%2f|%5c|%00|%25|[∕⁄＼／∖]'
    AND archive_object_path ~ '^jobs/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND source_bucket <> 'deletion-archive'
  ),
  CONSTRAINT project_deletion_job_items_retry_check CHECK (retry_count BETWEEN 0 AND 8),
  UNIQUE (job_id, source_bucket, source_object_path)
);

CREATE OR REPLACE FUNCTION public.project_deletion_guard_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF (
    OLD.status = 'archive_preparing' AND NEW.status IN (
      'archive_failed_retryable', 'ready_for_database_delete', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'archive_failed_retryable' AND NEW.status IN (
      'archive_preparing', 'ready_for_database_delete', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'ready_for_database_delete' AND NEW.status IN (
      'storage_cleanup_pending', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'storage_cleanup_pending' AND NEW.status IN (
      'storage_cleanup_failed_retryable', 'completed', 'failed_manual_review'
    )
  ) OR (
    OLD.status = 'storage_cleanup_failed_retryable' AND NEW.status IN (
      'storage_cleanup_pending', 'completed', 'failed_manual_review'
    )
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'project_deletion_bad_transition' USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS project_deletion_guard_status ON public.project_deletion_jobs;
CREATE TRIGGER project_deletion_guard_status
  BEFORE UPDATE ON public.project_deletion_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.project_deletion_guard_status();

CREATE OR REPLACE FUNCTION public.project_deletion_guard_item()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF (
    OLD.status = 'pending' AND NEW.status IN ('copied', 'copy_failed')
  ) OR (
    OLD.status = 'copy_failed' AND NEW.status IN ('copied', 'copy_failed')
  ) OR (
    OLD.status = 'copied' AND NEW.status IN ('cleaned', 'cleanup_failed')
  ) OR (
    OLD.status = 'cleanup_failed' AND NEW.status IN ('cleaned', 'cleanup_failed')
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'project_deletion_bad_transition' USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS project_deletion_guard_item ON public.project_deletion_job_items;
CREATE TRIGGER project_deletion_guard_item
  BEFORE UPDATE ON public.project_deletion_job_items
  FOR EACH ROW
  EXECUTE FUNCTION public.project_deletion_guard_item();

ALTER TABLE public.project_deletion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_deletion_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.project_deletion_job_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_deletion_job_items FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.project_deletion_jobs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.project_deletion_job_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.project_deletion_jobs TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.project_deletion_job_items TO service_role;

CREATE OR REPLACE FUNCTION public.project_deletion_require_admin()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  uid uuid;
BEGIN
  uid := auth.uid();
  IF uid IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'project_deletion_forbidden' USING ERRCODE = '42501';
  END IF;
  IF NOT public.session_is_active() THEN
    RAISE EXCEPTION 'project_deletion_inactive_session' USING ERRCODE = '42501';
  END IF;
  RETURN uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_classify(
  p_raw text,
  p_project_id uuid,
  p_allowed uuid[]
) RETURNS TABLE(bucket text, object_path text, verdict text)
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  raw text;
  path text;
  marker text;
  guessed text;
  owner uuid;
  project_text text := p_project_id::text;
  markers text[] := ARRAY[
    '/storage/v1/object/public/project-files/',
    '/storage/v1/object/sign/project-files/',
    '/storage/v1/object/authenticated/project-files/',
    '/storage/v1/object/public/chat-attachments/',
    '/storage/v1/object/sign/chat-attachments/',
    '/storage/v1/object/authenticated/chat-attachments/'
  ];
BEGIN
  -- External http(s) values are ignored unless they contain a trusted Storage marker.
  -- A non-empty storage-like value that fails validation rejects the whole job.
  raw := btrim(coalesce(p_raw, ''));
  IF raw = '' THEN
    bucket := NULL;
    object_path := NULL;
    verdict := 'ignore';
    RETURN NEXT;
    RETURN;
  END IF;
  IF raw ~ '[[:cntrl:]]'
     OR raw ~ '[∕⁄＼／∖]'
     OR raw ~* '%2e|%2f|%5c|%00|%25'
     OR raw ~ '\\'
  THEN
    verdict := 'reject';
    RETURN NEXT;
    RETURN;
  END IF;
  path := raw;
  guessed := NULL;
  IF raw ~* '^https?://' THEN
    FOREACH marker IN ARRAY markers LOOP
      IF position(marker IN raw) > 0 THEN
        path := split_part(split_part(substring(raw FROM position(marker IN raw) + char_length(marker)), '?', 1), '#', 1);
        IF marker LIKE '%/project-files/%' THEN
          guessed := 'project-files';
        ELSE
          guessed := 'chat-attachments';
        END IF;
        EXIT;
      END IF;
    END LOOP;
    IF guessed IS NULL THEN
      verdict := 'ignore';
      RETURN NEXT;
      RETURN;
    END IF;
  ELSIF position('/' IN raw) = 0 THEN
    verdict := 'ignore';
    RETURN NEXT;
    RETURN;
  ELSIF raw ~ '[?#]' THEN
    verdict := 'reject';
    RETURN NEXT;
    RETURN;
  END IF;
  path := btrim(path);
  IF path = ''
     OR char_length(path) > 1024
     OR path ~ '[[:cntrl:]]'
     OR path ~ '[∕⁄＼／∖]'
     OR path ~* '%2e|%2f|%5c|%00|%25'
     OR path ~ '\.\.|\\|^/|//'
     OR path ~ '[?#]'
     OR EXISTS (
       SELECT 1
       FROM regexp_split_to_table(path, '/') AS seg
       WHERE seg IN ('', '.', '..')
     )
  THEN
    verdict := 'reject';
    RETURN NEXT;
    RETURN;
  END IF;
  IF split_part(path, '/', 2) = 'projects' THEN
    guessed := 'project-files';
  ELSIF split_part(path, '/', 2) = 'chat' THEN
    guessed := 'chat-attachments';
  ELSE
    verdict := 'reject';
    RETURN NEXT;
    RETURN;
  END IF;
  IF split_part(path, '/', 2) = 'legal'
     OR split_part(path, '/', 3) IS DISTINCT FROM project_text
     OR split_part(path, '/', 4) = '' THEN
    verdict := 'reject';
    RETURN NEXT;
    RETURN;
  END IF;
  BEGIN
    owner := split_part(path, '/', 1)::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    verdict := 'reject';
    RETURN NEXT;
    RETURN;
  END;
  IF owner IS NULL OR NOT (owner = ANY(coalesce(p_allowed, ARRAY[]::uuid[]))) THEN
    verdict := 'reject';
    RETURN NEXT;
    RETURN;
  END IF;
  bucket := guessed;
  object_path := path;
  verdict := 'accept';
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_error_code(p_code text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog
AS $$
BEGIN
  IF p_code IS NULL OR p_code !~ '^[a-z0-9_]{1,40}$' THEN
    RAISE EXCEPTION 'project_deletion_bad_input' USING ERRCODE = '22023';
  END IF;
  RETURN p_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_manifest_hash(p_payload text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT encode(extensions.digest(convert_to(coalesce(p_payload, ''), 'UTF8'), 'sha256'), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.begin_project_deletion(
  p_request_id uuid,
  p_project_id uuid
) RETURNS TABLE(job_id uuid, status text, item_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
#variable_conflict use_column
DECLARE
  uid uuid;
  v_request public.deletion_requests%ROWTYPE;
  v_project_id uuid;
  v_job public.project_deletion_jobs%ROWTYPE;
  v_operation text;
  v_allowed uuid[];
  v_reject boolean := false;
  v_bounds boolean := false;
  v_count integer := 0;
  v_manifest jsonb := '[]'::jsonb;
  v_seen jsonb := '{}'::jsonb;
  v_key text;
  rec record;
  cls record;
BEGIN
  uid := public.project_deletion_require_admin();
  IF p_request_id IS NULL AND p_project_id IS NULL THEN
    RAISE EXCEPTION 'project_deletion_bad_input' USING ERRCODE = '22023';
  END IF;

  IF p_request_id IS NOT NULL THEN
    SELECT * INTO v_request
    FROM public.deletion_requests
    WHERE id = p_request_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF v_request.request_kind IS DISTINCT FROM 'designer_project' THEN
      RAISE EXCEPTION 'project_deletion_wrong_kind' USING ERRCODE = 'P0001';
    END IF;
    IF v_request.target_project_id IS NULL
       OR (p_project_id IS NOT NULL AND p_project_id IS DISTINCT FROM v_request.target_project_id) THEN
      RAISE EXCEPTION 'project_deletion_mismatch' USING ERRCODE = 'P0001';
    END IF;
    v_project_id := v_request.target_project_id;
    v_operation := 'request:' || v_request.id::text;
  ELSE
    v_project_id := p_project_id;
    v_operation := 'admin:PROJECT:' || p_project_id::text;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('vizium-project-deletion'), hashtext(v_project_id::text));
  PERFORM 1 FROM public.projects WHERE id = v_project_id FOR UPDATE;

  SELECT j.* INTO v_job
  FROM public.project_deletion_jobs j
  WHERE (p_request_id IS NOT NULL AND j.deletion_request_id = p_request_id)
     OR j.operation_key = v_operation
     OR (j.project_id = v_project_id AND j.status <> 'completed')
  ORDER BY j.created_at
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_job.project_id IS DISTINCT FROM v_project_id THEN
      RAISE EXCEPTION 'project_deletion_mismatch' USING ERRCODE = 'P0001';
    END IF;
    IF v_job.status = 'archive_failed_retryable' THEN
      UPDATE public.project_deletion_jobs
      SET status = 'archive_preparing', error_code = NULL
      WHERE id = v_job.id;
      v_job.status := 'archive_preparing';
    END IF;
    SELECT count(*) INTO v_count
    FROM public.project_deletion_job_items i
    WHERE i.job_id = v_job.id;
    job_id := v_job.id;
    status := v_job.status;
    item_count := v_count;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_request_id IS NOT NULL AND v_request.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'project_deletion_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = v_project_id) THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(array_agg(DISTINCT member_id), ARRAY[]::uuid[])
    INTO v_allowed
  FROM (
    SELECT client_id AS member_id FROM public.projects WHERE id = v_project_id
    UNION
    SELECT designer_id FROM public.projects WHERE id = v_project_id
    UNION
    SELECT uploader_id FROM public.files WHERE project_id = v_project_id
    UNION
    SELECT sender_id FROM public.messages WHERE project_id = v_project_id
  ) members
  WHERE member_id IS NOT NULL;

  FOR rec IN
    SELECT cover_url AS raw FROM public.projects WHERE id = v_project_id
    UNION ALL
    SELECT image_url FROM public.projects WHERE id = v_project_id
    UNION ALL
    SELECT storage_path FROM public.files WHERE project_id = v_project_id
    UNION ALL
    SELECT thumbnail_storage_path FROM public.files WHERE project_id = v_project_id
    UNION ALL
    SELECT url FROM public.files WHERE project_id = v_project_id
    UNION ALL
    SELECT designer_file_url FROM public.project_questionnaires WHERE project_id = v_project_id
    UNION ALL
    SELECT client_response_url FROM public.project_questionnaires WHERE project_id = v_project_id
    UNION ALL
    SELECT attachment_url FROM public.messages WHERE project_id = v_project_id
    UNION ALL
    SELECT name FROM storage.objects
    WHERE bucket_id IN ('project-files', 'chat-attachments')
      AND split_part(name, '/', 3) = v_project_id::text
      AND split_part(name, '/', 2) IN ('projects', 'chat')
  LOOP
    SELECT * INTO cls
    FROM public.project_deletion_classify(rec.raw, v_project_id, v_allowed);
    IF cls.verdict = 'reject' THEN
      v_reject := true;
    ELSIF cls.verdict = 'accept' THEN
      v_key := cls.bucket || '|' || cls.object_path;
      IF NOT (v_seen ? v_key) THEN
        IF v_count >= 5000 THEN
          v_bounds := true;
        ELSE
          v_seen := v_seen || jsonb_build_object(v_key, true);
          v_manifest := v_manifest || jsonb_build_array(
            jsonb_build_object('bucket', cls.bucket, 'path', cls.object_path)
          );
          v_count := v_count + 1;
        END IF;
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.project_deletion_jobs (
    project_id, deletion_request_id, operation_key, initiator_admin_id, status
  ) VALUES (
    v_project_id,
    p_request_id,
    v_operation,
    uid,
    'archive_preparing'
  )
  RETURNING * INTO v_job;

  IF v_reject OR v_bounds THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review',
        error_code = CASE WHEN v_reject THEN 'path_rejected' ELSE 'bounds_exceeded' END
    WHERE id = v_job.id;
    v_job.status := 'failed_manual_review';
    v_count := 0;
  ELSE
    INSERT INTO public.project_deletion_job_items (
      id, job_id, source_bucket, source_object_path, archive_object_path
    )
    SELECT
      seeded.item_id,
      v_job.id,
      seeded.item ->> 'bucket',
      seeded.item ->> 'path',
      'jobs/' || v_job.id::text || '/' || seeded.item_id::text
    FROM (
      SELECT gen_random_uuid() AS item_id, value AS item
      FROM jsonb_array_elements(v_manifest)
    ) seeded;
    SELECT count(*) INTO v_count
    FROM public.project_deletion_job_items i
    WHERE i.job_id = v_job.id;
  END IF;

  job_id := v_job.id;
  status := v_job.status;
  item_count := v_count;
  RETURN NEXT;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'project_deletion_conflict' USING ERRCODE = 'P0001';
  WHEN check_violation THEN
    RAISE EXCEPTION 'project_deletion_bounds' USING ERRCODE = 'P0001';
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_job_summary(p_job_id uuid)
RETURNS TABLE(
  job_id uuid,
  status text,
  item_count integer,
  copied_count integer,
  cleaned_count integer,
  error_code text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.project_deletion_require_admin();
  IF NOT EXISTS (SELECT 1 FROM public.project_deletion_jobs WHERE id = p_job_id) THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN QUERY
  SELECT
    j.id,
    j.status,
    count(i.id)::integer,
    count(i.id) FILTER (WHERE i.status IN ('copied', 'cleaned', 'cleanup_failed'))::integer,
    count(i.id) FILTER (WHERE i.status = 'cleaned')::integer,
    j.error_code
  FROM public.project_deletion_jobs j
  LEFT JOIN public.project_deletion_job_items i ON i.job_id = j.id
  WHERE j.id = p_job_id
  GROUP BY j.id, j.status, j.error_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_project_deletion_jobs(
  p_limit integer,
  p_before timestamptz
) RETURNS TABLE(
  job_id uuid,
  request_id uuid,
  project_id uuid,
  status text,
  item_count integer,
  copied_count integer,
  cleaned_count integer,
  error_code text,
  created_at timestamptz,
  updated_at timestamptz,
  can_continue boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
#variable_conflict use_column
BEGIN
  PERFORM public.project_deletion_require_admin();
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 THEN
    RAISE EXCEPTION 'project_deletion_bad_input' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT
    j.id,
    j.deletion_request_id,
    j.project_id,
    j.status,
    count(i.id)::integer,
    count(i.id) FILTER (WHERE i.status IN ('copied', 'cleaned', 'cleanup_failed'))::integer,
    count(i.id) FILTER (WHERE i.status = 'cleaned')::integer,
    j.error_code,
    j.created_at,
    j.updated_at,
    j.status IN (
      'archive_preparing',
      'archive_failed_retryable',
      'ready_for_database_delete',
      'storage_cleanup_pending',
      'storage_cleanup_failed_retryable'
    )
  FROM public.project_deletion_jobs j
  LEFT JOIN public.project_deletion_job_items i ON i.job_id = j.id
  WHERE (
      j.status <> 'completed'
      OR j.completed_at > clock_timestamp() - interval '7 days'
    )
    AND (p_before IS NULL OR j.updated_at < p_before)
  GROUP BY j.id
  ORDER BY j.updated_at DESC, j.id DESC
  LIMIT p_limit;
END;
$$;

DROP FUNCTION IF EXISTS public.project_deletion_copy_batch(uuid, integer);
CREATE OR REPLACE FUNCTION public.project_deletion_copy_batch(
  p_job_id uuid,
  p_limit integer
) RETURNS TABLE(
  item_id uuid,
  source_bucket text,
  source_object_path text,
  archive_object_path text,
  claim_token uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'project_deletion_bad_input' USING ERRCODE = '22023';
  END IF;
  SELECT status INTO v_status
  FROM public.project_deletion_jobs
  WHERE id = p_job_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'archive_failed_retryable' THEN
    UPDATE public.project_deletion_jobs
    SET status = 'archive_preparing', error_code = NULL
    WHERE id = p_job_id;
  ELSIF v_status IS DISTINCT FROM 'archive_preparing' THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT i.id
    FROM public.project_deletion_job_items i
    WHERE i.job_id = p_job_id
      AND i.status IN ('pending', 'copy_failed')
      AND (i.claimed_until IS NULL OR i.claimed_until < clock_timestamp())
    ORDER BY i.created_at, i.id
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.project_deletion_job_items i
  SET claimed_until = clock_timestamp() + interval '2 minutes',
      claim_token = gen_random_uuid()
  FROM picked
  WHERE i.id = picked.id
  RETURNING i.id, i.source_bucket, i.source_object_path, i.archive_object_path, i.claim_token;
END;
$$;

DROP FUNCTION IF EXISTS public.project_deletion_mark_item_copied(uuid);
DROP FUNCTION IF EXISTS public.project_deletion_mark_item_copied(uuid, uuid);
CREATE OR REPLACE FUNCTION public.project_deletion_mark_item_copied(
  p_item_id uuid,
  p_claim_token uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
  v_token uuid;
  v_until timestamptz;
BEGIN
  SELECT status, claim_token, claimed_until
    INTO v_status, v_token, v_until
  FROM public.project_deletion_job_items
  WHERE id = p_item_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'copied' THEN
    RETURN;
  END IF;
  IF v_status NOT IN ('pending', 'copy_failed')
     OR v_token IS DISTINCT FROM p_claim_token
     OR v_until IS NULL
     OR v_until < clock_timestamp() THEN
    RAISE EXCEPTION 'project_deletion_claim_lost' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'copied', error_code = NULL, claimed_until = NULL, claim_token = NULL
  WHERE id = p_item_id;
END;
$$;

DROP FUNCTION IF EXISTS public.project_deletion_mark_item_copy_failed(uuid, text);
DROP FUNCTION IF EXISTS public.project_deletion_mark_item_copy_failed(uuid, uuid, text);
CREATE OR REPLACE FUNCTION public.project_deletion_mark_item_copy_failed(
  p_item_id uuid,
  p_claim_token uuid,
  p_error_code text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_code text := public.project_deletion_error_code(p_error_code);
  v_job uuid;
  v_retry integer;
  v_status text;
  v_token uuid;
  v_until timestamptz;
BEGIN
  SELECT job_id, retry_count, status, claim_token, claimed_until
    INTO v_job, v_retry, v_status, v_token, v_until
  FROM public.project_deletion_job_items
  WHERE id = p_item_id
  FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('pending', 'copy_failed') THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_token IS DISTINCT FROM p_claim_token
     OR v_until IS NULL
     OR v_until < clock_timestamp() THEN
    RAISE EXCEPTION 'project_deletion_claim_lost' USING ERRCODE = 'P0001';
  END IF;
  IF v_code IN (
    'archive_source_missing',
    'archive_conflict',
    'archive_copy_failed',
    'bucket_rejected',
    'path_rejected'
  ) THEN
    UPDATE public.project_deletion_job_items
    SET status = 'copy_failed',
        error_code = v_code,
        claimed_until = NULL,
        claim_token = NULL
    WHERE id = p_item_id;
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = v_code
    WHERE id = v_job
      AND status IN ('archive_preparing', 'archive_failed_retryable');
    RETURN;
  END IF;
  IF v_retry >= 8 THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = 'retry_exhausted'
    WHERE id = v_job
      AND status IN ('archive_preparing', 'archive_failed_retryable');
    RETURN;
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'copy_failed',
      error_code = v_code,
      retry_count = retry_count + 1,
      claimed_until = NULL,
      claim_token = NULL
  WHERE id = p_item_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_finish_archive(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
  v_pending integer;
  v_failed integer;
BEGIN
  SELECT status INTO v_status
  FROM public.project_deletion_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'ready_for_database_delete' THEN
    RETURN v_status;
  END IF;
  IF v_status NOT IN ('archive_preparing', 'archive_failed_retryable') THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  SELECT
    count(*) FILTER (WHERE status IN ('pending', 'copy_failed')),
    count(*) FILTER (WHERE status = 'copy_failed')
  INTO v_pending, v_failed
  FROM public.project_deletion_job_items
  WHERE job_id = p_job_id;
  IF v_failed > 0 THEN
    UPDATE public.project_deletion_jobs
    SET status = 'archive_failed_retryable',
        error_code = 'storage_unavailable',
        retry_count = retry_count + 1
    WHERE id = p_job_id;
    RETURN 'archive_failed_retryable';
  END IF;
  IF v_pending > 0 THEN
    RAISE EXCEPTION 'project_deletion_archive_incomplete' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.project_deletion_jobs
  SET status = 'ready_for_database_delete',
      error_code = NULL,
      archive_ready_at = coalesce(archive_ready_at, now())
  WHERE id = p_job_id;
  RETURN 'ready_for_database_delete';
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_project_deletion(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  uid uuid;
  v_job public.project_deletion_jobs%ROWTYPE;
  v_request public.deletion_requests%ROWTYPE;
  v_owner uuid;
  v_archive uuid;
  v_files integer;
  v_messages integer;
  v_comments integer;
  v_questions integer;
  v_targets integer;
  v_items integer;
  v_checksum text;
  v_snapshot jsonb;
BEGIN
  uid := public.project_deletion_require_admin();
  SELECT * INTO v_job
  FROM public.project_deletion_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vizium-project-deletion'), hashtext(v_job.project_id::text));

  IF v_job.status IN (
    'storage_cleanup_pending',
    'storage_cleanup_failed_retryable',
    'completed'
  ) THEN
    RETURN v_job.status;
  END IF;
  IF v_job.status IS DISTINCT FROM 'ready_for_database_delete' THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = v_job.id AND status IS DISTINCT FROM 'copied'
  ) THEN
    RAISE EXCEPTION 'project_deletion_archive_incomplete' USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1 FROM public.projects WHERE id = v_job.project_id FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = 'project_missing'
    WHERE id = v_job.id;
    RETURN 'failed_manual_review';
  END IF;

  IF v_job.deletion_request_id IS NOT NULL THEN
    SELECT * INTO v_request
    FROM public.deletion_requests
    WHERE id = v_job.deletion_request_id
    FOR UPDATE;
    IF NOT FOUND OR v_request.target_project_id IS DISTINCT FROM v_job.project_id THEN
      RAISE EXCEPTION 'project_deletion_mismatch' USING ERRCODE = 'P0001';
    END IF;
    IF v_request.request_kind IS DISTINCT FROM 'designer_project'
       OR v_request.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'project_deletion_not_pending' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT count(*) INTO v_files FROM public.files WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_messages FROM public.messages WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_comments
  FROM public.file_comments fc
  JOIN public.files f ON f.id = fc.file_id
  WHERE f.project_id = v_job.project_id;
  SELECT count(*) INTO v_questions
  FROM public.project_questionnaires WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_targets
  FROM public.registration_notify_targets WHERE project_id = v_job.project_id;
  SELECT count(*) INTO v_items
  FROM public.project_deletion_job_items WHERE job_id = v_job.id;
  IF v_files > 100000 OR v_messages > 100000 OR v_comments > 100000
     OR v_questions > 100000 OR v_targets > 100000 OR v_items > 5000 THEN
    RAISE EXCEPTION 'project_deletion_bounds' USING ERRCODE = 'P0001';
  END IF;
  SELECT public.project_deletion_manifest_hash(
    coalesce(string_agg(source_bucket || '|' || source_object_path, E'\n' ORDER BY source_bucket, source_object_path), '')
  )
    INTO v_checksum
  FROM public.project_deletion_job_items
  WHERE job_id = v_job.id;

  SELECT coalesce(client_id, designer_id) INTO v_owner
  FROM public.projects WHERE id = v_job.project_id;

  v_snapshot := jsonb_build_object(
    'operation', 'project_delete',
    'job_id', v_job.id,
    'request_id', v_job.deletion_request_id,
    'project_id', v_job.project_id,
    'actor_id', uid,
    'counts', jsonb_build_object(
      'files', v_files,
      'messages', v_messages,
      'comments', v_comments,
      'questionnaires', v_questions,
      'notify_targets', v_targets,
      'storage_items', v_items
    ),
    'manifest_sha256', v_checksum,
    'database_stage', 'committed'
  );
  IF octet_length(v_snapshot::text) > 4096 THEN
    RAISE EXCEPTION 'project_deletion_bounds' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.deletion_archives (
    request_id, kind, target_user_id, target_project_id, entity_type, entity_id,
    performed_by, operation_key, status, snapshot
  ) VALUES (
    v_job.deletion_request_id,
    CASE WHEN v_job.deletion_request_id IS NULL THEN 'admin_project' ELSE 'designer_project' END,
    v_owner,
    v_job.project_id,
    'PROJECT',
    v_job.project_id::text,
    uid,
    v_job.operation_key,
    'ARCHIVED',
    v_snapshot
  )
  RETURNING id INTO v_archive;

  INSERT INTO public.admin_audit_log (admin_id, action_type, target_user_id, metadata)
  VALUES (
    uid,
    'DELETE',
    v_owner,
    jsonb_build_object('source', 'project_deletion_job', 'job_id', v_job.id)
  );

  DELETE FROM public.file_comments fc
  USING public.files f
  WHERE fc.file_id = f.id
    AND f.project_id = v_job.project_id;

  DELETE FROM public.files WHERE project_id = v_job.project_id;
  DELETE FROM public.messages WHERE project_id = v_job.project_id;
  DELETE FROM public.project_questionnaires WHERE project_id = v_job.project_id;
  DELETE FROM public.registration_notify_targets WHERE project_id = v_job.project_id;
  DELETE FROM public.projects WHERE id = v_job.project_id;

  IF v_job.deletion_request_id IS NOT NULL THEN
    UPDATE public.deletion_requests
    SET status = 'approved'
    WHERE id = v_job.deletion_request_id
      AND status = 'pending';
  END IF;

  UPDATE public.project_deletion_jobs
  SET status = 'storage_cleanup_pending',
      archive_id = v_archive,
      error_code = NULL,
      database_deleted_at = now()
  WHERE id = v_job.id;
  RETURN 'storage_cleanup_pending';
END;
$$;

DROP FUNCTION IF EXISTS public.project_deletion_cleanup_batch(uuid, integer);
CREATE OR REPLACE FUNCTION public.project_deletion_cleanup_batch(
  p_job_id uuid,
  p_limit integer
) RETURNS TABLE(
  item_id uuid,
  source_bucket text,
  source_object_path text,
  claim_token uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'project_deletion_bad_input' USING ERRCODE = '22023';
  END IF;
  SELECT status INTO v_status
  FROM public.project_deletion_jobs
  WHERE id = p_job_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'storage_cleanup_failed_retryable' THEN
    UPDATE public.project_deletion_jobs
    SET status = 'storage_cleanup_pending', error_code = NULL
    WHERE id = p_job_id;
  ELSIF v_status IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY
  WITH picked AS (
    SELECT i.id
    FROM public.project_deletion_job_items i
    WHERE i.job_id = p_job_id
      AND i.status IN ('copied', 'cleanup_failed')
      AND (i.claimed_until IS NULL OR i.claimed_until < clock_timestamp())
    ORDER BY i.created_at, i.id
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.project_deletion_job_items i
  SET claimed_until = clock_timestamp() + interval '2 minutes',
      claim_token = gen_random_uuid()
  FROM picked
  WHERE i.id = picked.id
  RETURNING i.id, i.source_bucket, i.source_object_path, i.claim_token;
END;
$$;

DROP FUNCTION IF EXISTS public.project_deletion_mark_item_cleaned(uuid);
DROP FUNCTION IF EXISTS public.project_deletion_mark_item_cleaned(uuid, uuid);
CREATE OR REPLACE FUNCTION public.project_deletion_mark_item_cleaned(
  p_item_id uuid,
  p_claim_token uuid
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_status text;
  v_token uuid;
  v_until timestamptz;
BEGIN
  SELECT status, claim_token, claimed_until
    INTO v_status, v_token, v_until
  FROM public.project_deletion_job_items
  WHERE id = p_item_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status = 'cleaned' THEN
    RETURN;
  END IF;
  IF v_status NOT IN ('copied', 'cleanup_failed')
     OR v_token IS DISTINCT FROM p_claim_token
     OR v_until IS NULL
     OR v_until < clock_timestamp() THEN
    RAISE EXCEPTION 'project_deletion_claim_lost' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'cleaned', error_code = NULL, claimed_until = NULL, claim_token = NULL
  WHERE id = p_item_id;
END;
$$;

DROP FUNCTION IF EXISTS public.project_deletion_mark_item_cleanup_failed(uuid, text);
DROP FUNCTION IF EXISTS public.project_deletion_mark_item_cleanup_failed(uuid, uuid, text);
CREATE OR REPLACE FUNCTION public.project_deletion_mark_item_cleanup_failed(
  p_item_id uuid,
  p_claim_token uuid,
  p_error_code text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_code text := public.project_deletion_error_code(p_error_code);
  v_job uuid;
  v_retry integer;
  v_status text;
  v_token uuid;
  v_until timestamptz;
BEGIN
  SELECT job_id, retry_count, status, claim_token, claimed_until
    INTO v_job, v_retry, v_status, v_token, v_until
  FROM public.project_deletion_job_items
  WHERE id = p_item_id
  FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('copied', 'cleanup_failed') THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_token IS DISTINCT FROM p_claim_token
     OR v_until IS NULL
     OR v_until < clock_timestamp() THEN
    RAISE EXCEPTION 'project_deletion_claim_lost' USING ERRCODE = 'P0001';
  END IF;
  IF v_code IN ('bucket_rejected', 'path_rejected') THEN
    UPDATE public.project_deletion_job_items
    SET status = 'cleanup_failed',
        error_code = v_code,
        claimed_until = NULL,
        claim_token = NULL
    WHERE id = p_item_id;
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = v_code
    WHERE id = v_job
      AND status IN ('storage_cleanup_pending', 'storage_cleanup_failed_retryable');
    RETURN;
  END IF;
  IF v_retry >= 8 THEN
    UPDATE public.project_deletion_jobs
    SET status = 'failed_manual_review', error_code = 'retry_exhausted'
    WHERE id = v_job
      AND status IN ('storage_cleanup_pending', 'storage_cleanup_failed_retryable');
    RETURN;
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'cleanup_failed',
      error_code = v_code,
      retry_count = retry_count + 1,
      claimed_until = NULL,
      claim_token = NULL
  WHERE id = p_item_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_deletion_finish_cleanup(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_job public.project_deletion_jobs%ROWTYPE;
  v_open integer;
BEGIN
  SELECT * INTO v_job
  FROM public.project_deletion_jobs
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'project_deletion_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_job.status = 'completed' THEN
    RETURN 'completed';
  END IF;
  IF v_job.status NOT IN ('storage_cleanup_pending', 'storage_cleanup_failed_retryable') THEN
    RAISE EXCEPTION 'project_deletion_not_ready' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO v_open
  FROM public.project_deletion_job_items
  WHERE job_id = v_job.id
    AND status IS DISTINCT FROM 'cleaned';
  IF v_open > 0 THEN
    UPDATE public.project_deletion_jobs
    SET status = 'storage_cleanup_failed_retryable',
        error_code = 'storage_unavailable',
        retry_count = retry_count + 1
    WHERE id = v_job.id;
    RETURN 'storage_cleanup_failed_retryable';
  END IF;
  IF v_job.archive_id IS NOT NULL THEN
    UPDATE public.deletion_archives
    SET status = 'COMPLETED'
    WHERE id = v_job.archive_id
      AND status = 'ARCHIVED';
  END IF;
  UPDATE public.project_deletion_jobs
  SET status = 'completed',
      error_code = NULL,
      completed_at = coalesce(completed_at, now())
  WHERE id = v_job.id;
  RETURN 'completed';
END;
$$;

REVOKE ALL ON FUNCTION public.project_deletion_require_admin() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_classify(text, uuid, uuid[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_error_code(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_manifest_hash(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_guard_status() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_guard_item() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.begin_project_deletion(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.commit_project_deletion(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_job_summary(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.list_project_deletion_jobs(integer, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_copy_batch(uuid, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_mark_item_copied(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_mark_item_copy_failed(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_finish_archive(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_cleanup_batch(uuid, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_mark_item_cleaned(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_mark_item_cleanup_failed(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.project_deletion_finish_cleanup(uuid) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.begin_project_deletion(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.commit_project_deletion(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.project_deletion_job_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_project_deletion_jobs(integer, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.project_deletion_copy_batch(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_mark_item_copied(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_mark_item_copy_failed(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_finish_archive(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_cleanup_batch(uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_mark_item_cleaned(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_mark_item_cleanup_failed(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.project_deletion_finish_cleanup(uuid) TO service_role;

DO $$
BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.project_deletion_require_admin() TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.project_deletion_classify(text, uuid, uuid[]) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.project_deletion_error_code(text) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.project_deletion_manifest_hash(text) TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.project_deletion_guard_status() TO %I', current_user);
  EXECUTE format('GRANT EXECUTE ON FUNCTION public.project_deletion_guard_item() TO %I', current_user);
END $$;

COMMENT ON TABLE public.project_deletion_jobs IS
  'Server-side project deletion state. Browser receives summary counts only.';
COMMENT ON TABLE public.project_deletion_job_items IS
  'Storage manifest for one job. Paths stay server-side.';

COMMIT;
