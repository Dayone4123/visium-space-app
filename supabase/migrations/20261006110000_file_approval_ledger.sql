-- Authoritative immutable file-decision ledger.

CREATE TABLE IF NOT EXISTS public.file_approval_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL,
  project_id uuid NOT NULL,
  organization_id uuid,
  actor_user_id uuid,
  actor_role text NOT NULL,
  approval_status text NOT NULL,
  approval_version bigint NOT NULL,
  client_comment text,
  file_name text NOT NULL,
  storage_path text,
  file_uploaded_at timestamptz,
  content_validation_status text,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT file_approval_events_status_check CHECK (approval_status IN ('pending', 'approved', 'edits', 'rejected')),
  CONSTRAINT file_approval_events_version_check CHECK (approval_version > 0),
  CONSTRAINT file_approval_events_file_version_unique UNIQUE (file_id, approval_version)
);
COMMENT ON TABLE public.file_approval_events IS 'Server-authored immutable ledger of every file approval-status change, bound to a file content snapshot.';
COMMENT ON COLUMN public.file_approval_events.occurred_at IS 'Database server time; never accepted from a browser request.';
CREATE INDEX IF NOT EXISTS file_approval_events_project_time_idx ON public.file_approval_events (project_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS file_approval_events_actor_time_idx ON public.file_approval_events (actor_user_id, occurred_at DESC) WHERE actor_user_id IS NOT NULL;
ALTER TABLE public.file_approval_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS file_approval_events_select ON public.file_approval_events;
CREATE POLICY file_approval_events_select ON public.file_approval_events FOR SELECT TO authenticated
USING (
  public.is_platform_admin()
  OR EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id = file_approval_events.project_id
      AND (p.designer_id = auth.uid() OR p.client_id = auth.uid() OR public.is_org_member(p.organization_id))
  )
);
REVOKE ALL ON TABLE public.file_approval_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.file_approval_events TO authenticated;

CREATE OR REPLACE FUNCTION public.files_protect_approved_content()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role'
     OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;
  IF (
      COALESCE(OLD.approval_status_version, 0) > 0
      OR OLD.approval_status IS DISTINCT FROM 'pending'
      OR OLD.approval_status IS DISTINCT FROM NEW.approval_status
    )
    AND (
      OLD.project_id IS DISTINCT FROM NEW.project_id
      OR OLD.storage_path IS DISTINCT FROM NEW.storage_path
      OR OLD.url IS DISTINCT FROM NEW.url
      OR OLD.type IS DISTINCT FROM NEW.type
      OR OLD.tab_id IS DISTINCT FROM NEW.tab_id
      OR OLD.uploader_id IS DISTINCT FROM NEW.uploader_id
      OR OLD.upload_date IS DISTINCT FROM NEW.upload_date
      OR OLD.content_validation_status IS DISTINCT FROM NEW.content_validation_status
    )
  THEN
    RAISE EXCEPTION 'Approved file content is immutable; upload a new version';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS files_protect_approved_content ON public.files;
CREATE TRIGGER files_protect_approved_content BEFORE UPDATE ON public.files
FOR EACH ROW EXECUTE FUNCTION public.files_protect_approved_content();

CREATE OR REPLACE FUNCTION public.record_file_approval_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_org uuid;
BEGIN
  IF OLD.approval_status IS NOT DISTINCT FROM NEW.approval_status THEN RETURN NEW; END IF;
  SELECT role::text INTO v_actor_role FROM public.profiles WHERE id = v_actor;
  IF v_actor IS NULL OR v_actor_role IS NULL THEN RAISE EXCEPTION 'Approval actor could not be resolved'; END IF;
  SELECT organization_id INTO v_org FROM public.projects WHERE id = NEW.project_id;
  INSERT INTO public.file_approval_events (
    file_id, project_id, organization_id, actor_user_id, actor_role,
    approval_status, approval_version, client_comment, file_name,
    storage_path, file_uploaded_at, content_validation_status, occurred_at
  ) VALUES (
    NEW.id, NEW.project_id, v_org, v_actor, v_actor_role,
    NEW.approval_status, NEW.approval_status_version, NEW.client_comment, NEW.name,
    NEW.storage_path, NEW.upload_date, NEW.content_validation_status, clock_timestamp()
  );
  INSERT INTO public.activity_logs (
    organization_id, project_id, user_id, action, entity_type, entity_id, details, created_at
  ) VALUES (
    v_org, NEW.project_id, v_actor,
    CASE NEW.approval_status
      WHEN 'approved' THEN 'FILE_APPROVED'
      WHEN 'edits' THEN 'FILE_REVISION'
      WHEN 'rejected' THEN 'FILE_REJECTED'
      ELSE 'UPDATE_STATUS'
    END,
    'FILE', NEW.id::text,
    jsonb_build_object(
      'name', NEW.name, 'tabId', NEW.tab_id, 'comment', COALESCE(NEW.client_comment, ''),
      'approvalVersion', NEW.approval_status_version, 'server_event_version', 1
    ),
    clock_timestamp()
  );
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS files_record_approval_event ON public.files;
CREATE TRIGGER files_record_approval_event AFTER UPDATE OF approval_status ON public.files
FOR EACH ROW WHEN (OLD.approval_status IS DISTINCT FROM NEW.approval_status)
EXECUTE FUNCTION public.record_file_approval_event();

DROP POLICY IF EXISTS activity_logs_insert ON public.activity_logs;
CREATE POLICY activity_logs_insert ON public.activity_logs FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND NOT public.is_platform_admin()
  AND COALESCE(details->>'telegram_event_version', '') = ''
  AND COALESCE(details->>'server_event_version', '') = ''
  AND (
    (organization_id IS NOT NULL AND public.is_org_member(organization_id) AND organization_id = public.current_org_id())
    OR EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id
        AND (p.designer_id = auth.uid() OR p.client_id = auth.uid() OR public.is_org_member(p.organization_id))
    )
  )
);
REVOKE UPDATE, DELETE ON TABLE public.activity_logs FROM anon, authenticated;
REVOKE UPDATE, DELETE ON TABLE public.admin_audit_log FROM anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.activity_logs TO authenticated;
NOTIFY pgrst, 'reload schema';
