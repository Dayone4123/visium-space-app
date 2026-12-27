BEGIN;

-- Existing file-tab guards require an explicit trusted migration context.
SET LOCAL request.jwt.claim.role = 'service_role';

-- Content versions, version-bound remarks and deterministic required actions.
-- Additive rollout: the existing files row remains the stable material card.

CREATE TABLE IF NOT EXISTS public.file_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  sequence_no integer NOT NULL,
  origin text NOT NULL DEFAULT 'UPLOADED',
  name text NOT NULL,
  url text,
  type text NOT NULL,
  storage_path text,
  thumbnail_storage_path text,
  size bigint,
  uploader_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  content_sha256 text,
  validation_status text NOT NULL DEFAULT 'PENDING',
  review_state text NOT NULL DEFAULT 'DRAFT',
  decision_status text,
  decision_comment text,
  client_visible_at timestamptz,
  submitted_for_review_at timestamptz,
  submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  superseded_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT file_versions_sequence_positive CHECK (sequence_no > 0),
  CONSTRAINT file_versions_origin_check CHECK (origin IN ('UPLOADED', 'MIGRATED_BASELINE')),
  CONSTRAINT file_versions_validation_check CHECK (validation_status IN ('PENDING', 'FORMAT_VERIFIED', 'SCREENED', 'REJECTED', 'LEGACY')),
  CONSTRAINT file_versions_review_state_check CHECK (review_state IN ('DRAFT', 'SUBMITTED', 'DECIDED', 'SUPERSEDED')),
  CONSTRAINT file_versions_decision_check CHECK (decision_status IS NULL OR decision_status IN ('approved', 'edits', 'rejected')),
  CONSTRAINT file_versions_sha_check CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT file_versions_file_sequence_unique UNIQUE (file_id, sequence_no)
);

CREATE UNIQUE INDEX IF NOT EXISTS file_versions_storage_path_unique
  ON public.file_versions (storage_path) WHERE storage_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS file_versions_file_created_idx ON public.file_versions (file_id, sequence_no DESC);
CREATE INDEX IF NOT EXISTS file_versions_submitted_idx ON public.file_versions (submitted_for_review_at DESC)
  WHERE review_state = 'SUBMITTED';

ALTER TABLE public.files ADD COLUMN IF NOT EXISTS current_version_id uuid;
ALTER TABLE public.files ADD COLUMN IF NOT EXISTS review_version_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'files_current_version_fk') THEN
    ALTER TABLE public.files ADD CONSTRAINT files_current_version_fk
      FOREIGN KEY (current_version_id) REFERENCES public.file_versions(id) ON DELETE SET NULL
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'files_review_version_fk') THEN
    ALTER TABLE public.files ADD CONSTRAINT files_review_version_fk
      FOREIGN KEY (review_version_id) REFERENCES public.file_versions(id) ON DELETE SET NULL
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END
$$;

INSERT INTO public.file_versions (
  file_id, sequence_no, origin, name, url, type, storage_path,
  thumbnail_storage_path, size, uploader_id, uploaded_at, content_sha256,
  validation_status, review_state, decision_status, decision_comment,
  client_visible_at, submitted_for_review_at, decided_at
)
SELECT
  f.id, 1, 'MIGRATED_BASELINE', f.name, f.url, f.type, f.storage_path,
  f.thumbnail_storage_path, f.size, f.uploader_id, f.upload_date, f.content_sha256,
  f.content_validation_status,
  CASE WHEN f.approval_status = 'pending' THEN 'DRAFT' ELSE 'DECIDED' END,
  CASE WHEN f.approval_status = 'pending' THEN NULL ELSE f.approval_status END,
  f.client_comment, COALESCE(f.upload_date, clock_timestamp()), NULL,
  CASE WHEN f.approval_status = 'pending' THEN NULL ELSE clock_timestamp() END
FROM public.files f
WHERE NOT EXISTS (SELECT 1 FROM public.file_versions v WHERE v.file_id = f.id)
ON CONFLICT (file_id, sequence_no) DO NOTHING;

UPDATE public.files f
SET current_version_id = v.id,
    review_version_id = v.id
FROM public.file_versions v
WHERE v.file_id = f.id AND v.sequence_no = 1 AND f.current_version_id IS NULL;

ALTER TABLE public.file_approval_events ADD COLUMN IF NOT EXISTS file_version_id uuid;
ALTER TABLE public.file_approval_events ADD COLUMN IF NOT EXISTS content_sequence_no integer;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'file_approval_events_version_fk') THEN
    ALTER TABLE public.file_approval_events ADD CONSTRAINT file_approval_events_version_fk
      FOREIGN KEY (file_version_id) REFERENCES public.file_versions(id) ON DELETE SET NULL;
  END IF;
END
$$;
CREATE INDEX IF NOT EXISTS file_approval_events_content_version_idx
  ON public.file_approval_events (file_version_id, occurred_at DESC) WHERE file_version_id IS NOT NULL;

-- Only cryptographically provable snapshots are linked. Ambiguous historical
-- events intentionally remain without a content version.
UPDATE public.file_approval_events e
SET file_version_id = v.id, content_sequence_no = v.sequence_no
FROM public.file_versions v
WHERE v.file_id = e.file_id
  AND e.file_version_id IS NULL
  AND e.content_sha256 IS NOT NULL
  AND v.content_sha256 = e.content_sha256
  AND v.storage_path IS NOT DISTINCT FROM e.storage_path;

ALTER TABLE public.file_comments ADD COLUMN IF NOT EXISTS file_version_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'file_comments_version_fk') THEN
    ALTER TABLE public.file_comments ADD CONSTRAINT file_comments_version_fk
      FOREIGN KEY (file_version_id) REFERENCES public.file_versions(id) ON DELETE SET NULL;
  END IF;
END
$$;
CREATE INDEX IF NOT EXISTS file_comments_version_time_idx
  ON public.file_comments (file_version_id, created_at) WHERE file_version_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.file_remarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  file_version_id uuid NOT NULL REFERENCES public.file_versions(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  author_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  author_role text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN',
  source_remark_id uuid REFERENCES public.file_remarks(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT file_remarks_status_check CHECK (status IN ('OPEN', 'DONE')),
  CONSTRAINT file_remarks_body_check CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000)
);
CREATE INDEX IF NOT EXISTS file_remarks_version_status_idx
  ON public.file_remarks (file_version_id, status, last_changed_at);
CREATE INDEX IF NOT EXISTS file_remarks_project_open_idx
  ON public.file_remarks (project_id, last_changed_at) WHERE status = 'OPEN';

CREATE TABLE IF NOT EXISTS public.file_remark_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  remark_id uuid NOT NULL REFERENCES public.file_remarks(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role text NOT NULL,
  event_type text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  note text,
  resolution_version_id uuid REFERENCES public.file_versions(id) ON DELETE SET NULL,
  request_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT file_remark_events_type_check CHECK (event_type IN ('CREATED', 'DONE', 'REOPENED')),
  CONSTRAINT file_remark_events_from_check CHECK (from_status IS NULL OR from_status IN ('OPEN', 'DONE')),
  CONSTRAINT file_remark_events_to_check CHECK (to_status IN ('OPEN', 'DONE')),
  CONSTRAINT file_remark_events_note_check CHECK (note IS NULL OR char_length(note) <= 2000)
);
CREATE UNIQUE INDEX IF NOT EXISTS file_remark_events_request_unique
  ON public.file_remark_events (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS file_remark_events_remark_time_idx
  ON public.file_remark_events (remark_id, occurred_at);

ALTER TABLE public.file_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_remarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_remark_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.file_versions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.file_remarks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.file_remark_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.file_versions, public.file_remarks, public.file_remark_events TO authenticated;

DROP POLICY IF EXISTS files_hide_unsubmitted_materials ON public.files;
CREATE POLICY files_hide_unsubmitted_materials ON public.files
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    COALESCE((SELECT upper(role::text) FROM public.profiles WHERE id = auth.uid()), '') <> 'CLIENT'
    OR review_version_id IS NOT NULL
  );
DROP POLICY IF EXISTS file_versions_select ON public.file_versions;
CREATE POLICY file_versions_select ON public.file_versions FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.files f
    JOIN public.projects p ON p.id = f.project_id
    JOIN public.profiles actor ON actor.id = auth.uid()
    WHERE f.id = file_versions.file_id
      AND public.can_view_project_tab(f.project_id, f.tab_id)
      AND (upper(actor.role) <> 'CLIENT'
        OR (p.client_id = auth.uid() AND file_versions.client_visible_at IS NOT NULL))
  )
);
DROP POLICY IF EXISTS file_remarks_select ON public.file_remarks;
CREATE POLICY file_remarks_select ON public.file_remarks FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.files f
    JOIN public.file_versions v ON v.id = file_remarks.file_version_id AND v.file_id = f.id
    JOIN public.projects p ON p.id = f.project_id
    JOIN public.profiles actor ON actor.id = auth.uid()
    WHERE f.id = file_remarks.file_id
      AND f.project_id = file_remarks.project_id
      AND public.can_view_project_tab(f.project_id, f.tab_id)
      AND (upper(actor.role) <> 'CLIENT'
        OR (p.client_id = auth.uid() AND v.client_visible_at IS NOT NULL))
  )
);
DROP POLICY IF EXISTS file_remark_events_select ON public.file_remark_events;
CREATE POLICY file_remark_events_select ON public.file_remark_events FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.file_remarks r
    JOIN public.files f ON f.id = r.file_id
    JOIN public.file_versions v ON v.id = r.file_version_id AND v.file_id = f.id
    JOIN public.projects p ON p.id = f.project_id
    JOIN public.profiles actor ON actor.id = auth.uid()
    WHERE r.id = file_remark_events.remark_id
      AND public.can_view_project_tab(f.project_id, f.tab_id)
      AND (upper(actor.role) <> 'CLIENT'
        OR (p.client_id = auth.uid() AND v.client_visible_at IS NOT NULL))
  )
);

DROP POLICY IF EXISTS file_comments_version_select ON public.file_comments;
CREATE POLICY file_comments_version_select ON public.file_comments
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    file_version_id IS NULL OR EXISTS (
      SELECT 1 FROM public.file_versions v
      JOIN public.files f ON f.id = v.file_id
      JOIN public.projects p ON p.id = f.project_id
      JOIN public.profiles actor ON actor.id = auth.uid()
      WHERE v.id = file_comments.file_version_id
        AND f.id = file_comments.file_id
        AND public.can_view_project_tab(f.project_id, f.tab_id)
        AND (upper(actor.role) <> 'CLIENT'
          OR (p.client_id = auth.uid() AND v.client_visible_at IS NOT NULL))
    )
  );
DROP POLICY IF EXISTS file_comments_version_insert ON public.file_comments;
CREATE POLICY file_comments_version_insert ON public.file_comments
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    file_version_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.file_versions v
      JOIN public.files f ON f.id = v.file_id
      JOIN public.projects p ON p.id = f.project_id
      JOIN public.profiles actor ON actor.id = auth.uid()
      WHERE v.id = file_comments.file_version_id
        AND f.id = file_comments.file_id
        AND public.can_view_project_tab(f.project_id, f.tab_id)
        AND (upper(actor.role) <> 'CLIENT'
          OR (p.client_id = auth.uid() AND v.client_visible_at IS NOT NULL
            AND f.review_version_id = v.id AND v.review_state = 'SUBMITTED'))
    )
  );

CREATE OR REPLACE FUNCTION public.apply_file_storage_validation_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v public.storage_object_validations%ROWTYPE;
  thumbnail public.storage_object_validations%ROWTYPE;
BEGIN
  IF NEW.storage_path IS NULL OR NEW.storage_path = '' THEN RETURN NEW; END IF;
  SELECT * INTO v FROM public.storage_object_validations
  WHERE bucket_id = 'project-files' AND object_name = NEW.storage_path;
  IF NOT FOUND OR v.status NOT IN ('FORMAT_VERIFIED', 'SCREENED', 'LEGACY')
     OR (auth.uid() IS NOT NULL AND v.uploaded_by IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'storage object is not format-verified' USING ERRCODE = '42501';
  END IF;
  IF NEW.thumbnail_storage_path IS NOT NULL AND NEW.thumbnail_storage_path <> '' THEN
    SELECT * INTO thumbnail FROM public.storage_object_validations
    WHERE bucket_id = 'project-files' AND object_name = NEW.thumbnail_storage_path;
    IF NOT FOUND OR thumbnail.status NOT IN ('FORMAT_VERIFIED', 'SCREENED')
       OR (auth.uid() IS NOT NULL AND thumbnail.uploaded_by IS DISTINCT FROM auth.uid())
       OR position(regexp_replace(NEW.storage_path, '/[^/]+$', '/thumbs/') in NEW.thumbnail_storage_path) <> 1 THEN
      RAISE EXCEPTION 'thumbnail object is not format-verified' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.content_validation_status := v.status;
  NEW.content_validation_details := v.details;
  NEW.content_sha256 := v.sha256;
  RETURN NEW;
END
$$;

-- Version pointers, cached content and decisions are written only by trusted
-- SECURITY DEFINER functions. Direct table updates cannot bypass stale-version
-- or open-remark checks.
CREATE OR REPLACE FUNCTION public.protect_file_storage_path()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role'
     OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;
  IF NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
    RAISE EXCEPTION 'Нельзя менять путь файла в хранилище';
  END IF;
  IF NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'Нельзя переносить файл в другой проект';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.files_protect_version_managed_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role'
     OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;
  IF NEW.current_version_id IS DISTINCT FROM OLD.current_version_id
     OR NEW.review_version_id IS DISTINCT FROM OLD.review_version_id
     OR NEW.name IS DISTINCT FROM OLD.name
     OR NEW.url IS DISTINCT FROM OLD.url
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
     OR NEW.thumbnail_storage_path IS DISTINCT FROM OLD.thumbnail_storage_path
     OR NEW.upload_date IS DISTINCT FROM OLD.upload_date
     OR NEW.uploader_id IS DISTINCT FROM OLD.uploader_id
     OR NEW.size IS DISTINCT FROM OLD.size
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.client_comment IS DISTINCT FROM OLD.client_comment
  THEN
    RAISE EXCEPTION 'file version fields are server-managed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS files_protect_version_managed_fields ON public.files;
CREATE TRIGGER files_protect_version_managed_fields
  BEFORE UPDATE ON public.files
  FOR EACH ROW EXECUTE FUNCTION public.files_protect_version_managed_fields();

CREATE OR REPLACE FUNCTION public.files_create_initial_content_version()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_version_id uuid;
BEGIN
  IF NEW.current_version_id IS NOT NULL THEN RETURN NEW; END IF;
  INSERT INTO public.file_versions (
    file_id, sequence_no, origin, name, url, type, storage_path,
    thumbnail_storage_path, size, uploader_id, uploaded_at, content_sha256,
    validation_status, review_state
  ) VALUES (
    NEW.id, 1, 'UPLOADED', NEW.name, NEW.url, NEW.type, NEW.storage_path,
    NEW.thumbnail_storage_path, NEW.size, NEW.uploader_id, NEW.upload_date,
    NEW.content_sha256, NEW.content_validation_status, 'DRAFT'
  ) RETURNING id INTO v_version_id;
  UPDATE public.files SET current_version_id = v_version_id WHERE id = NEW.id;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS files_create_initial_content_version ON public.files;
CREATE TRIGGER files_create_initial_content_version AFTER INSERT ON public.files
  FOR EACH ROW EXECUTE FUNCTION public.files_create_initial_content_version();

CREATE OR REPLACE FUNCTION public.files_sync_initial_content_version()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.file_versions SET
    thumbnail_storage_path = NEW.thumbnail_storage_path,
    content_sha256 = NEW.content_sha256,
    validation_status = COALESCE(NEW.content_validation_status, validation_status)
  WHERE id = NEW.current_version_id
    AND sequence_no = 1
    AND review_state = 'DRAFT'
    AND storage_path IS NOT DISTINCT FROM NEW.storage_path;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS files_sync_initial_content_version ON public.files;
CREATE TRIGGER files_sync_initial_content_version
  AFTER UPDATE OF thumbnail_storage_path, content_sha256, content_validation_status ON public.files
  FOR EACH ROW EXECUTE FUNCTION public.files_sync_initial_content_version();
CREATE OR REPLACE FUNCTION public.register_file_version(
  p_file_id uuid,
  p_expected_current_version_id uuid,
  p_storage_path text,
  p_thumbnail_storage_path text,
  p_name text,
  p_type text,
  p_size bigint
)
RETURNS public.file_versions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, storage, pg_temp AS $$
DECLARE
  f public.files%ROWTYPE;
  v public.storage_object_validations%ROWTYPE;
  next_no integer;
  created public.file_versions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF p_storage_path IS NULL OR p_storage_path = '' OR char_length(p_name) NOT BETWEEN 1 AND 500
     OR p_size IS NULL OR p_size < 0 OR p_type NOT IN ('image', 'pdf', 'doc', 'video', 'other') THEN
    RAISE EXCEPTION 'invalid_version_payload' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO f FROM public.files WHERE id = p_file_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'material_not_found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.can_edit_project_tab(f.project_id, f.tab_id) THEN
    RAISE EXCEPTION 'version_upload_forbidden' USING ERRCODE = '42501';
  END IF;
  IF f.current_version_id IS DISTINCT FROM p_expected_current_version_id THEN
    RAISE EXCEPTION 'content_version_conflict' USING ERRCODE = '40001';
  END IF;
  IF position('/projects/' || f.project_id::text || '/' || f.tab_id || '/' in p_storage_path) = 0 THEN
    RAISE EXCEPTION 'storage_path_mismatch' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v FROM public.storage_object_validations
  WHERE bucket_id = 'project-files' AND object_name = p_storage_path;
  IF NOT FOUND OR v.status NOT IN ('FORMAT_VERIFIED', 'SCREENED')
     OR v.sha256 IS NULL OR v.uploaded_by IS DISTINCT FROM auth.uid()
     OR v.byte_size IS DISTINCT FROM p_size THEN
    RAISE EXCEPTION 'storage_object_not_verified' USING ERRCODE = '42501';
  END IF;

  IF p_thumbnail_storage_path IS NOT NULL AND p_thumbnail_storage_path <> '' AND (
    position(regexp_replace(p_storage_path, '/[^/]+$', '/thumbs/') in p_thumbnail_storage_path) <> 1
    OR NOT EXISTS (
      SELECT 1 FROM public.storage_object_validations tv
      WHERE tv.bucket_id = 'project-files' AND tv.object_name = p_thumbnail_storage_path
        AND tv.status IN ('FORMAT_VERIFIED', 'SCREENED') AND tv.uploaded_by = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'thumbnail_not_verified' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.file_versions fv WHERE fv.storage_path = p_storage_path) THEN
    RAISE EXCEPTION 'storage_object_already_registered' USING ERRCODE = '23505';
  END IF;
  SELECT COALESCE(max(sequence_no), 0) + 1 INTO next_no
  FROM public.file_versions WHERE file_id = f.id;
  INSERT INTO public.file_versions (
    file_id, sequence_no, origin, name, url, type, storage_path,
    thumbnail_storage_path, size, uploader_id, uploaded_at, content_sha256,
    validation_status, review_state
  ) VALUES (
    f.id, next_no, 'UPLOADED', btrim(p_name), f.url, p_type, p_storage_path,
    NULLIF(p_thumbnail_storage_path, ''), p_size, auth.uid(), clock_timestamp(),
    v.sha256, v.status, 'DRAFT'
  ) RETURNING * INTO created;

  UPDATE public.files SET current_version_id = created.id
  WHERE id = f.id;

  INSERT INTO public.activity_logs (
    organization_id, project_id, user_id, action, entity_type, entity_id, details, created_at
  )
  SELECT p.organization_id, f.project_id, auth.uid(), 'FILE_VERSION_UPLOADED', 'FILE', f.id::text,
    jsonb_build_object('name', created.name, 'tabId', f.tab_id,
      'contentVersionId', created.id, 'contentSequenceNo', created.sequence_no,
      'contentSha256', created.content_sha256, 'server_event_version', 1), clock_timestamp()
  FROM public.projects p WHERE p.id = f.project_id;
  RETURN created;
END
$$;

CREATE OR REPLACE FUNCTION public.submit_file_version_for_review(p_file_version_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  p public.projects%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v FROM public.file_versions WHERE id = p_file_version_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'content_version_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO f FROM public.files WHERE id = v.file_id FOR UPDATE;
  SELECT * INTO p FROM public.projects WHERE id = f.project_id;
  IF NOT public.can_edit_project_tab(f.project_id, f.tab_id) THEN
    RAISE EXCEPTION 'review_submit_forbidden' USING ERRCODE = '42501';
  END IF;
  IF v.validation_status NOT IN ('FORMAT_VERIFIED', 'SCREENED', 'LEGACY') THEN
    RAISE EXCEPTION 'content_version_not_releasable' USING ERRCODE = '42501';
  END IF;
  IF f.current_version_id IS DISTINCT FROM v.id THEN
    RAISE EXCEPTION 'only_latest_version_can_be_submitted' USING ERRCODE = '22023';
  END IF;
  IF f.review_version_id = v.id AND v.review_state = 'SUBMITTED' THEN
    RETURN jsonb_build_object('submitted', false, 'versionId', v.id, 'fileId', f.id,
      'projectId', f.project_id, 'tab', f.tab_id, 'clientId', p.client_id);
  END IF;

  UPDATE public.file_versions SET review_state = 'SUPERSEDED', superseded_at = clock_timestamp()
  WHERE id = f.review_version_id AND review_state = 'SUBMITTED';
  UPDATE public.file_versions SET
    review_state = 'SUBMITTED', decision_status = NULL, decision_comment = NULL,
    client_visible_at = COALESCE(client_visible_at, clock_timestamp()),
    submitted_for_review_at = clock_timestamp(), submitted_by = auth.uid(),
    superseded_at = NULL, decided_at = NULL
  WHERE id = v.id;
  UPDATE public.files SET
    review_version_id = v.id, approval_status = 'pending', client_comment = NULL,
    name = v.name, type = v.type, storage_path = v.storage_path,
    thumbnail_storage_path = v.thumbnail_storage_path, upload_date = v.uploaded_at,
    uploader_id = v.uploader_id, size = v.size, version = v.sequence_no,
    content_sha256 = v.content_sha256, content_validation_status = v.validation_status
  WHERE id = f.id;

  INSERT INTO public.activity_logs (
    organization_id, project_id, user_id, action, entity_type, entity_id, details, created_at
  ) VALUES (
    p.organization_id, f.project_id, auth.uid(), 'FILE_VERSION_SUBMITTED', 'FILE', f.id::text,
    jsonb_build_object('name', v.name, 'tabId', f.tab_id,
      'contentVersionId', v.id, 'contentSequenceNo', v.sequence_no,
      'contentSha256', v.content_sha256, 'server_event_version', 1), clock_timestamp()
  );
  RETURN jsonb_build_object('submitted', true, 'versionId', v.id, 'fileId', f.id,
    'projectId', f.project_id, 'tab', f.tab_id, 'clientId', p.client_id);
END
$$;

CREATE OR REPLACE FUNCTION public.record_file_version_decision(
  p_file_version_id uuid,
  p_status text,
  p_comment text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  p public.projects%ROWTYPE;
  open_count integer;
  created_remark public.file_remarks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('approved', 'edits', 'rejected') THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;
  IF p_comment IS NOT NULL AND char_length(p_comment) > 4000 THEN
    RAISE EXCEPTION 'decision_comment_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v FROM public.file_versions WHERE id = p_file_version_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'content_version_not_found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO f FROM public.files WHERE id = v.file_id FOR UPDATE;
  SELECT * INTO p FROM public.projects WHERE id = f.project_id;
  IF p.client_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'decision_forbidden' USING ERRCODE = '42501';
  END IF;
  IF f.review_version_id IS DISTINCT FROM v.id OR v.review_state <> 'SUBMITTED' THEN
    RAISE EXCEPTION 'review_version_superseded' USING ERRCODE = '40001';
  END IF;
  IF p_status = 'approved' THEN
    SELECT count(*) INTO open_count FROM public.file_remarks
    WHERE file_version_id = v.id AND status = 'OPEN';
    IF open_count > 0 THEN
      RAISE EXCEPTION 'open_remarks_block_approval' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_status = 'edits' AND NULLIF(btrim(COALESCE(p_comment, '')), '') IS NOT NULL THEN
    INSERT INTO public.file_remarks (
      file_id, file_version_id, project_id, author_user_id, author_role, body, status
    ) VALUES (
      f.id, v.id, f.project_id, auth.uid(), 'CLIENT', btrim(p_comment), 'OPEN'
    ) RETURNING * INTO created_remark;
    INSERT INTO public.file_remark_events (
      remark_id, actor_user_id, actor_role, event_type, from_status, to_status
    ) VALUES (created_remark.id, auth.uid(), 'CLIENT', 'CREATED', NULL, 'OPEN');
  END IF;
  UPDATE public.file_versions SET review_state = 'DECIDED', decision_status = p_status,
    decision_comment = NULLIF(btrim(COALESCE(p_comment, '')), ''), decided_at = clock_timestamp()
  WHERE id = v.id;
  -- Existing triggers keep approval_status_version and the immutable PDF ledger.
  UPDATE public.files SET approval_status = p_status,
    client_comment = NULLIF(btrim(COALESCE(p_comment, '')), '')
  WHERE id = f.id;
  RETURN jsonb_build_object('fileId', f.id, 'versionId', v.id, 'status', p_status,
    'approvalVersion', (SELECT approval_status_version FROM public.files WHERE id = f.id));
END
$$;

CREATE OR REPLACE FUNCTION public.create_file_remark(
  p_file_version_id uuid,
  p_body text,
  p_source_remark_id uuid DEFAULT NULL
)
RETURNS public.file_remarks
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  actor public.profiles%ROWTYPE;
  source public.file_remarks%ROWTYPE;
  created public.file_remarks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid_remark_body' USING ERRCODE = '22023';
  END IF;
  -- Serialize remark creation with submit/decision so an approval cannot commit
  -- between the open-remark check and this insert.
  SELECT * INTO v FROM public.file_versions WHERE id = p_file_version_id FOR UPDATE;
  SELECT * INTO f FROM public.files WHERE id = v.file_id;
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid();
  IF v.id IS NULL OR f.id IS NULL OR actor.id IS NULL OR upper(actor.role) = 'ADMIN'
     OR NOT public.can_view_project_tab(f.project_id, f.tab_id)
     OR (
       upper(actor.role) = 'CLIENT'
       AND (
         v.client_visible_at IS NULL
         OR f.review_version_id IS DISTINCT FROM v.id
         OR v.review_state <> 'SUBMITTED'
         OR NOT EXISTS (
           SELECT 1 FROM public.projects p
           WHERE p.id = f.project_id AND p.client_id = auth.uid()
         )
       )
     ) THEN
    RAISE EXCEPTION 'remark_forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_source_remark_id IS NOT NULL THEN
    SELECT * INTO source FROM public.file_remarks WHERE id = p_source_remark_id;
    IF source.id IS NULL OR source.file_id <> f.id THEN
      RAISE EXCEPTION 'source_remark_mismatch' USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.file_remarks (
    file_id, file_version_id, project_id, author_user_id, author_role,
    body, status, source_remark_id
  ) VALUES (
    f.id, v.id, f.project_id, auth.uid(), actor.role,
    btrim(p_body), 'OPEN', p_source_remark_id
  ) RETURNING * INTO created;
  INSERT INTO public.file_remark_events (
    remark_id, actor_user_id, actor_role, event_type, from_status, to_status
  ) VALUES (created.id, auth.uid(), actor.role, 'CREATED', NULL, 'OPEN');
  RETURN created;
END
$$;

CREATE OR REPLACE FUNCTION public.change_file_remark_status(
  p_remark_id uuid,
  p_status text,
  p_resolution_version_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_request_id uuid DEFAULT NULL
)
RETURNS public.file_remarks
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  r public.file_remarks%ROWTYPE;
  locked_version public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  actor public.profiles%ROWTYPE;
  changed public.file_remarks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('OPEN', 'DONE') THEN RAISE EXCEPTION 'invalid_remark_status' USING ERRCODE = '22023'; END IF;
  IF p_note IS NOT NULL AND char_length(p_note) > 2000 THEN
    RAISE EXCEPTION 'remark_note_too_long' USING ERRCODE = '22023';
  END IF;
  IF p_request_id IS NOT NULL THEN
    SELECT r0.* INTO changed
    FROM public.file_remark_events e JOIN public.file_remarks r0 ON r0.id = e.remark_id
    WHERE e.request_id = p_request_id
      AND e.actor_user_id = auth.uid()
      AND e.remark_id = p_remark_id;
    IF FOUND THEN RETURN changed; END IF;
  END IF;
  -- Lock the content version first, matching the decision path. This makes a
  -- concurrent reopen/approval deterministic and prevents an approved version
  -- from acquiring a new open remark after the approval check.
  SELECT * INTO r FROM public.file_remarks WHERE id = p_remark_id;
  SELECT * INTO locked_version FROM public.file_versions WHERE id = r.file_version_id FOR UPDATE;
  SELECT * INTO r FROM public.file_remarks WHERE id = p_remark_id FOR UPDATE;
  SELECT * INTO f FROM public.files WHERE id = r.file_id;
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid();
  IF r.id IS NULL OR f.id IS NULL OR actor.id IS NULL OR upper(actor.role) = 'ADMIN'
     OR NOT public.can_view_project_tab(f.project_id, f.tab_id)
     OR (
       upper(actor.role) = 'CLIENT'
       AND NOT EXISTS (
         SELECT 1 FROM public.file_versions v
         JOIN public.projects p ON p.id = f.project_id
         WHERE v.id = r.file_version_id
           AND v.client_visible_at IS NOT NULL
           AND p.client_id = auth.uid()
       )
     ) THEN
    RAISE EXCEPTION 'remark_status_forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_status = 'DONE' AND NOT public.can_edit_project_tab(f.project_id, f.tab_id) THEN
    RAISE EXCEPTION 'remark_complete_forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_status = 'OPEN'
     AND (f.review_version_id IS DISTINCT FROM locked_version.id OR locked_version.review_state <> 'SUBMITTED') THEN
    RAISE EXCEPTION 'remark_reopen_requires_active_review' USING ERRCODE = '23514';
  END IF;
  IF p_resolution_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.file_versions v WHERE v.id = p_resolution_version_id AND v.file_id = f.id
  ) THEN
    RAISE EXCEPTION 'resolution_version_mismatch' USING ERRCODE = '22023';
  END IF;
  IF r.status = p_status THEN RETURN r; END IF;
  UPDATE public.file_remarks SET status = p_status, last_changed_at = clock_timestamp()
  WHERE id = r.id RETURNING * INTO changed;
  INSERT INTO public.file_remark_events (
    remark_id, actor_user_id, actor_role, event_type, from_status, to_status,
    note, resolution_version_id, request_id
  ) VALUES (
    r.id, auth.uid(), actor.role, CASE WHEN p_status = 'DONE' THEN 'DONE' ELSE 'REOPENED' END,
    r.status, p_status, NULLIF(btrim(COALESCE(p_note, '')), ''), p_resolution_version_id, p_request_id
  );
  RETURN changed;
END
$$;

CREATE OR REPLACE FUNCTION public.get_next_required_action(p_project_id uuid DEFAULT NULL)
RETURNS TABLE (
  action_type text, priority integer, project_id uuid, tab_id text,
  file_id uuid, file_version_id uuid, remark_id uuid,
  title text, detail text, required_since timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH actor AS (
    SELECT id, upper(role) AS role FROM public.profiles WHERE id = auth.uid()
  ), candidates (
    action_type, priority, project_id, tab_id, file_id, file_version_id,
    remark_id, title, detail, required_since
  ) AS (
    SELECT 'OPEN_REMARK'::text,
      CASE WHEN f.current_version_id = r.file_version_id THEN 400 ELSE 300 END,
      r.project_id, f.tab_id, r.file_id, r.file_version_id, r.id,
      'Исправить замечание'::text, left(r.body, 240), r.last_changed_at
    FROM public.file_remarks r
    JOIN public.files f ON f.id = r.file_id
    JOIN actor a ON a.role = 'DESIGNER'
    WHERE r.status = 'OPEN'
      AND (p_project_id IS NULL OR r.project_id = p_project_id)
      AND public.can_edit_project_tab(r.project_id, f.tab_id)
    UNION ALL
    SELECT 'MATERIAL_REVIEW', 200, f.project_id, f.tab_id, f.id, v.id, NULL::uuid,
      'Посмотреть материал'::text, v.name, v.submitted_for_review_at
    FROM public.files f
    JOIN public.file_versions v ON v.id = f.review_version_id
    JOIN public.projects p ON p.id = f.project_id
    JOIN actor a ON a.role = 'CLIENT'
    WHERE p.client_id = auth.uid() AND v.review_state = 'SUBMITTED'
      AND (p_project_id IS NULL OR f.project_id = p_project_id)
    UNION ALL
    SELECT 'QUESTIONNAIRE', 100, p.id, 'QUESTIONNAIRE', NULL::uuid, NULL::uuid, NULL::uuid,
      'Завершить бриф'::text, 'Продолжить заполнение анкеты', COALESCE(q.updated_at, p.created_at)
    FROM public.projects p
    JOIN actor a ON a.role = 'CLIENT'
    LEFT JOIN public.project_questionnaires q ON q.project_id = p.id
    WHERE p.client_id = auth.uid() AND COALESCE(q.is_completed, false) = false
      AND (p_project_id IS NULL OR p.id = p_project_id)
  )
  SELECT * FROM candidates
  ORDER BY priority DESC, required_since ASC, project_id ASC,
    COALESCE(remark_id, file_version_id, file_id) ASC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.register_file_version(uuid, uuid, text, text, text, text, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_file_version_for_review(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_file_version_decision(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_file_remark(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.change_file_remark_status(uuid, text, uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_next_required_action(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_file_version(uuid, uuid, text, text, text, text, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_file_version_for_review(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_file_version_decision(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_file_remark(uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.change_file_remark_status(uuid, text, uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_next_required_action(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_file_approval_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_org uuid;
  v_sequence integer;
  v_version public.file_versions%ROWTYPE;
BEGIN
  IF OLD.approval_status IS NOT DISTINCT FROM NEW.approval_status THEN RETURN NEW; END IF;
  SELECT role::text INTO v_actor_role FROM public.profiles WHERE id = v_actor;
  IF v_actor IS NULL OR v_actor_role IS NULL THEN RAISE EXCEPTION 'Approval actor could not be resolved'; END IF;
  SELECT organization_id INTO v_org FROM public.projects WHERE id = NEW.project_id;
  SELECT * INTO v_version FROM public.file_versions WHERE id = NEW.review_version_id;
  v_sequence := v_version.sequence_no;
  IF v_version.validation_status IN ('FORMAT_VERIFIED', 'SCREENED') AND v_version.content_sha256 IS NULL THEN
    RAISE EXCEPTION 'Approved file requires a server-computed content hash';
  END IF;
  INSERT INTO public.file_approval_events (
    file_id, project_id, organization_id, actor_user_id, actor_role,
    approval_status, approval_version, client_comment, file_name,
    storage_path, file_uploaded_at, content_validation_status, content_sha256,
    file_version_id, content_sequence_no, occurred_at
  ) VALUES (
    NEW.id, NEW.project_id, v_org, v_actor, v_actor_role,
    NEW.approval_status, NEW.approval_status_version, NEW.client_comment,
    COALESCE(v_version.name, NEW.name), COALESCE(v_version.storage_path, NEW.storage_path),
    COALESCE(v_version.uploaded_at, NEW.upload_date),
    COALESCE(v_version.validation_status, NEW.content_validation_status),
    COALESCE(v_version.content_sha256, NEW.content_sha256),
    NEW.review_version_id, v_sequence, clock_timestamp()
  );
  INSERT INTO public.activity_logs (
    organization_id, project_id, user_id, action, entity_type, entity_id, details, created_at
  ) VALUES (
    v_org, NEW.project_id, v_actor,
    CASE NEW.approval_status WHEN 'approved' THEN 'FILE_APPROVED' WHEN 'edits' THEN 'FILE_REVISION'
      WHEN 'rejected' THEN 'FILE_REJECTED' ELSE 'UPDATE_STATUS' END,
    'FILE', NEW.id::text,
    jsonb_build_object('name', COALESCE(v_version.name, NEW.name), 'tabId', NEW.tab_id,
      'comment', COALESCE(NEW.client_comment, ''), 'approvalVersion', NEW.approval_status_version,
      'contentVersionId', NEW.review_version_id, 'contentSequenceNo', v_sequence,
      'contentSha256', COALESCE(v_version.content_sha256, NEW.content_sha256),
      'server_event_version', 3), clock_timestamp()
  );
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.can_delete_vizium_storage(p_bucket text, p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.files f
    WHERE p_bucket = 'project-files'
      AND (f.storage_path = p_name OR f.thumbnail_storage_path = p_name)
      AND (COALESCE(f.approval_status_version, 0) > 0 OR f.approval_status IS DISTINCT FROM 'pending')
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.file_versions v
    WHERE p_bucket = 'project-files'
      AND (v.storage_path = p_name OR v.thumbnail_storage_path = p_name)
  );
$$;

CREATE OR REPLACE FUNCTION public.can_read_registered_file_version_object(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.file_versions v
    WHERE v.storage_path = p_name OR v.thumbnail_storage_path = p_name
  ) OR EXISTS (
    SELECT 1 FROM public.file_versions v
    JOIN public.files f ON f.id = v.file_id
    JOIN public.projects p ON p.id = f.project_id
    JOIN public.profiles actor ON actor.id = auth.uid()
    WHERE (v.storage_path = p_name OR v.thumbnail_storage_path = p_name)
      AND public.can_view_project_tab(f.project_id, f.tab_id)
      AND (upper(actor.role) <> 'CLIENT'
        OR (p.client_id = auth.uid() AND v.client_visible_at IS NOT NULL))
  );
$$;
REVOKE ALL ON FUNCTION public.can_read_registered_file_version_object(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_registered_file_version_object(text) TO authenticated, service_role;

DROP POLICY IF EXISTS file_versions_registered_object_select ON storage.objects;
CREATE POLICY file_versions_registered_object_select ON storage.objects
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id <> 'project-files' OR public.can_read_registered_file_version_object(name));

DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.file_versions;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.file_remarks;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.file_remark_events;
  EXCEPTION WHEN duplicate_object THEN NULL; END;
END
$$;

COMMENT ON COLUMN public.files.current_version_id IS 'Latest uploaded content version. It may still be a designer-only draft.';
COMMENT ON COLUMN public.files.review_version_id IS 'Content version currently sent to the client. Distinct from the latest uploaded draft.';
COMMENT ON COLUMN public.file_versions.validation_status IS 'Independent content-validation status. LEGACY never implies a sequence number.';
COMMENT ON COLUMN public.file_approval_events.approval_version IS 'Sequence of decision status changes, not a content-version number.';

COMMIT;

NOTIFY pgrst, 'reload schema';
