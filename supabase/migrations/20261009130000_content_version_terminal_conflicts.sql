-- Semantic version conflicts are terminal client errors, not transaction retries.
-- Keep messages unchanged for frontend compatibility; preserve locking and authorization.
BEGIN;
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
    RAISE EXCEPTION 'content_version_conflict' USING ERRCODE = '22023';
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
    RAISE EXCEPTION 'review_version_superseded' USING ERRCODE = '22023';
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
COMMIT;
