-- FINAL_PROJECT / OTHER are delivery sections, not review workflows.
BEGIN;
-- Trusted migration context, local to this transaction; runtime callers retain
-- their normal session/tab permission checks.
SET LOCAL request.jwt.claim.role='service_role';

CREATE OR REPLACE FUNCTION public.publish_shared_document_before()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.files f WHERE f.id=NEW.file_id AND f.tab_id IN ('FINAL_PROJECT','OTHER'))
     AND NEW.client_visible_at IS NULL
     AND NEW.validation_status IN ('FORMAT_VERIFIED','SCREENED') AND NEW.content_sha256 IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.storage_object_validations s JOIN storage.objects o
       ON o.bucket_id=s.bucket_id AND o.name=s.object_name
       WHERE s.bucket_id='project-files' AND s.object_name=NEW.storage_path
       AND s.status IN ('FORMAT_VERIFIED','SCREENED') AND s.sha256=NEW.content_sha256
       AND s.byte_size=NEW.size)
  THEN
    NEW.client_visible_at := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.publish_shared_document_before() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.publish_shared_document_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE latest uuid; target public.files%ROWTYPE;
BEGIN
  SELECT * INTO target FROM public.files WHERE id=NEW.file_id AND tab_id IN ('FINAL_PROJECT','OTHER') FOR UPDATE;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT id INTO latest FROM public.file_versions
    WHERE file_id=NEW.file_id AND client_visible_at IS NOT NULL
      AND validation_status IN ('FORMAT_VERIFIED','SCREENED') AND content_sha256 IS NOT NULL
    ORDER BY sequence_no DESC LIMIT 1;
  IF target.review_version_id IS DISTINCT FROM latest THEN
    -- Keep the existing access pointer; never invent a submission or decision.
    UPDATE public.files SET review_version_id=latest WHERE id=NEW.file_id;
  END IF;
  IF NEW.client_visible_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.client_visible_at IS NULL) THEN
    INSERT INTO public.activity_logs (organization_id,project_id,user_id,action,entity_type,entity_id,details,created_at)
    SELECT p.organization_id,target.project_id,COALESCE(auth.uid(),NEW.uploader_id),'FILE_VERSION_PUBLISHED','FILE',target.id::text,
      jsonb_build_object('name',NEW.name,'tabId',target.tab_id,'contentVersionId',NEW.id,'contentSequenceNo',NEW.sequence_no,'server_event_version',1),clock_timestamp()
    FROM public.projects p WHERE p.id=target.project_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.publish_shared_document_after() FROM PUBLIC;

CREATE TRIGGER shared_document_publish_before BEFORE INSERT OR UPDATE OF validation_status,content_sha256,storage_path ON public.file_versions
FOR EACH ROW EXECUTE FUNCTION public.publish_shared_document_before();
CREATE TRIGGER shared_document_publish_after AFTER INSERT OR UPDATE OF validation_status,content_sha256,storage_path ON public.file_versions
FOR EACH ROW EXECUTE FUNCTION public.publish_shared_document_after();

CREATE OR REPLACE FUNCTION public.guard_shared_document_review()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.tab_id IN ('FINAL_PROJECT','OTHER') AND
     (NEW.approval_status IS DISTINCT FROM OLD.approval_status OR NEW.client_comment IS DISTINCT FROM OLD.client_comment) THEN
    RAISE EXCEPTION 'review_not_supported_in_section' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_shared_document_review() FROM PUBLIC;
CREATE TRIGGER shared_document_review_guard BEFORE UPDATE ON public.files
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_document_review();

-- Current live RPC definitions, with narrowly scoped section guards, follow.

CREATE OR REPLACE FUNCTION public.create_file_remark(p_file_version_id uuid, p_body text, p_source_remark_id uuid DEFAULT NULL::uuid)
 RETURNS file_remarks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  actor public.profiles%ROWTYPE;
  source public.file_remarks%ROWTYPE;
  created public.file_remarks%ROWTYPE;
BEGIN
  IF EXISTS (SELECT 1 FROM public.file_versions guard_v JOIN public.files guard_f ON guard_f.id=guard_v.file_id WHERE guard_v.id=p_file_version_id AND guard_f.tab_id IN ('FINAL_PROJECT','OTHER')) THEN
    RAISE EXCEPTION 'review_not_supported_in_section' USING ERRCODE='42501';
  END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid_remark_body' USING ERRCODE = '22023';
  END IF;
  -- Serialize remark creation with submit/decision so an approval cannot commit
  -- between the open-remark check and this insert.
  SELECT * INTO v FROM public.file_versions WHERE id = p_file_version_id FOR UPDATE;
  SELECT * INTO f FROM public.files WHERE id = v.file_id;
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid();
  IF v.id IS NULL OR f.id IS NULL OR actor.id IS NULL OR upper(actor.role) <> 'CLIENT'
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
$function$
;

CREATE OR REPLACE FUNCTION public.files_create_initial_content_version()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_version_id uuid;
BEGIN
  IF NEW.current_version_id IS NOT NULL THEN RETURN NEW; END IF;
  INSERT INTO public.file_versions (
    file_id, sequence_no, origin, name, url, type, storage_path,
    thumbnail_storage_path, size, uploader_id, uploaded_at, content_sha256,
    validation_status, review_state
  ) VALUES (
    NEW.id, 1, 'UPLOADED', NEW.name, NEW.url, NEW.type, NEW.storage_path,
    NEW.thumbnail_storage_path, NEW.size, NEW.uploader_id, clock_timestamp(),
    NEW.content_sha256, NEW.content_validation_status, 'DRAFT'
  ) RETURNING id INTO v_version_id;
  UPDATE public.files SET current_version_id = v_version_id WHERE id = NEW.id;
  RETURN NEW;
END
$function$
;

CREATE OR REPLACE FUNCTION public.get_next_required_action(p_project_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(action_type text, priority integer, project_id uuid, tab_id text, file_id uuid, file_version_id uuid, remark_id uuid, title text, detail text, required_since timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    WHERE r.status = 'OPEN' AND f.tab_id NOT IN ('FINAL_PROJECT','OTHER')
      AND (p_project_id IS NULL OR r.project_id = p_project_id)
      AND public.can_edit_project_tab(r.project_id, f.tab_id)
    UNION ALL
    SELECT 'MATERIAL_REVIEW', 200, f.project_id, f.tab_id, f.id, v.id, NULL::uuid,
      'Посмотреть материал'::text, v.name, v.submitted_for_review_at
    FROM public.files f
    JOIN public.file_versions v ON v.id = f.review_version_id
    JOIN public.projects p ON p.id = f.project_id
    JOIN actor a ON a.role = 'CLIENT'
    WHERE p.client_id = auth.uid() AND v.review_state = 'SUBMITTED' AND f.tab_id NOT IN ('FINAL_PROJECT','OTHER')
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
$function$
;

CREATE OR REPLACE FUNCTION public.get_required_actions(p_project_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(action_type text, priority integer, project_id uuid, tab_id text, file_id uuid, file_version_id uuid, remark_id uuid, title text, detail text, required_since timestamp with time zone, project_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    WHERE r.status = 'OPEN' AND f.tab_id NOT IN ('FINAL_PROJECT','OTHER')
      AND (p_project_id IS NULL OR r.project_id = p_project_id)
      AND public.can_edit_project_tab(r.project_id, f.tab_id)
    UNION ALL
    SELECT 'MATERIAL_REVIEW', 200, f.project_id, f.tab_id, f.id, v.id, NULL::uuid,
      'Посмотреть материал'::text, v.name, v.submitted_for_review_at
    FROM public.files f
    JOIN public.file_versions v ON v.id = f.review_version_id
    JOIN public.projects p ON p.id = f.project_id
    JOIN actor a ON a.role = 'CLIENT'
    WHERE p.client_id = auth.uid() AND v.review_state = 'SUBMITTED' AND f.tab_id NOT IN ('FINAL_PROJECT','OTHER')
      AND v.client_visible_at IS NOT NULL AND public.can_view_project_tab(f.project_id, f.tab_id)
      AND (p_project_id IS NULL OR f.project_id = p_project_id)
    UNION ALL
    SELECT 'QUESTIONNAIRE', 100, p.id, 'QUESTIONNAIRE', NULL::uuid, NULL::uuid, NULL::uuid,
      'Завершить бриф'::text, 'Продолжить заполнение анкеты', COALESCE(q.updated_at, p.created_at)
    FROM public.projects p
    JOIN actor a ON a.role = 'CLIENT'
    LEFT JOIN public.project_questionnaires q ON q.project_id = p.id
    WHERE p.client_id = auth.uid() AND COALESCE(q.is_completed, false) = false
      AND public.can_view_project_tab(p.id, 'QUESTIONNAIRE')
      AND (p_project_id IS NULL OR p.id = p_project_id)
  )
  SELECT c.*, p.name::text FROM candidates c JOIN public.projects p ON p.id = c.project_id
  ORDER BY c.priority DESC, c.required_since ASC, c.project_id ASC,
    COALESCE(c.remark_id, c.file_version_id, c.file_id) ASC

$function$
;

CREATE OR REPLACE FUNCTION public.record_file_version_decision(p_file_version_id uuid, p_status text, p_comment text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  p public.projects%ROWTYPE;
  open_count integer;
  created_remark public.file_remarks%ROWTYPE;
BEGIN
  IF EXISTS (SELECT 1 FROM public.file_versions guard_v JOIN public.files guard_f ON guard_f.id=guard_v.file_id WHERE guard_v.id=p_file_version_id AND guard_f.tab_id IN ('FINAL_PROJECT','OTHER')) THEN
    RAISE EXCEPTION 'review_not_supported_in_section' USING ERRCODE='42501';
  END IF;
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
$function$
;

CREATE OR REPLACE FUNCTION public.submit_file_version_for_review(p_file_version_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  p public.projects%ROWTYPE;
BEGIN
  IF EXISTS (SELECT 1 FROM public.file_versions guard_v JOIN public.files guard_f ON guard_f.id=guard_v.file_id WHERE guard_v.id=p_file_version_id AND guard_f.tab_id IN ('FINAL_PROJECT','OTHER')) THEN
    RAISE EXCEPTION 'review_not_supported_in_section' USING ERRCODE='42501';
  END IF;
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
$function$
;
DROP POLICY file_comments_version_insert ON public.file_comments;
CREATE POLICY file_comments_version_insert ON public.file_comments AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((file_version_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM (((file_versions v
     JOIN files f ON ((f.id = v.file_id)))
     JOIN projects p ON ((p.id = f.project_id)))
     JOIN profiles actor ON ((actor.id = auth.uid())))
  WHERE ((v.id = file_comments.file_version_id) AND (f.id = file_comments.file_id) AND (f.tab_id <> 'FINAL_PROJECT'::text) AND can_view_project_tab(f.project_id, f.tab_id) AND ((upper(actor.role) <> 'CLIENT'::text) OR ((p.client_id = auth.uid()) AND (v.client_visible_at IS NOT NULL) AND (f.tab_id = 'OTHER'::text OR ((f.review_version_id = v.id) AND (v.review_state = 'SUBMITTED'::text))))))))));

-- Only checked, hashed and physically present objects can become newly visible.
UPDATE public.file_versions v SET validation_status=v.validation_status
FROM public.files f WHERE f.id=v.file_id AND f.tab_id IN ('FINAL_PROJECT','OTHER')
AND v.validation_status IN ('FORMAT_VERIFIED','SCREENED') AND v.content_sha256 IS NOT NULL;
CREATE OR REPLACE FUNCTION public.change_file_remark_status(p_remark_id uuid, p_status text, p_resolution_version_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS file_remarks
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r public.file_remarks%ROWTYPE;
  locked_version public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  actor public.profiles%ROWTYPE;
  changed public.file_remarks%ROWTYPE;
BEGIN
  IF EXISTS (SELECT 1 FROM public.file_remarks guard_r JOIN public.files guard_f ON guard_f.id=guard_r.file_id WHERE guard_r.id=p_remark_id AND guard_f.tab_id IN ('FINAL_PROJECT','OTHER')) THEN
    RAISE EXCEPTION 'review_not_supported_in_section' USING ERRCODE='42501';
  END IF;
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
$function$
;
NOTIFY pgrst,'reload schema';
CREATE OR REPLACE FUNCTION public.can_read_registered_file_version_object(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
        OR (p.client_id = auth.uid() AND v.client_visible_at IS NOT NULL AND (f.tab_id NOT IN ('FINAL_PROJECT','OTHER') OR (v.validation_status IN ('FORMAT_VERIFIED','SCREENED') AND v.content_sha256 IS NOT NULL))))
  );
$function$
;
DROP POLICY file_versions_select ON public.file_versions;
CREATE POLICY file_versions_select ON public.file_versions FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM ((files f
     JOIN projects p ON ((p.id = f.project_id)))
     JOIN profiles actor ON ((actor.id = auth.uid())))
  WHERE ((f.id = file_versions.file_id) AND can_view_project_tab(f.project_id, f.tab_id) AND ((upper(actor.role) <> 'CLIENT'::text) OR ((p.client_id = auth.uid()) AND (file_versions.client_visible_at IS NOT NULL AND (f.tab_id NOT IN ('FINAL_PROJECT','OTHER') OR (file_versions.validation_status IN ('FORMAT_VERIFIED','SCREENED') AND file_versions.content_sha256 IS NOT NULL)))))))));
COMMIT;
