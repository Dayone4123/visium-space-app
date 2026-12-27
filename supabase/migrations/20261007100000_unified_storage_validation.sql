-- Unified quarantine and full-object SHA-256 for user-uploaded project/support objects.
-- FORMAT_VERIFIED and SCREENED are validation states, not antivirus verdicts.

CREATE TABLE IF NOT EXISTS public.storage_object_validations (
  storage_object_id uuid PRIMARY KEY REFERENCES storage.objects(id) ON DELETE CASCADE,
  bucket_id text NOT NULL,
  object_name text NOT NULL,
  uploaded_by uuid,
  status text NOT NULL DEFAULT 'PENDING',
  sha256 text,
  byte_size bigint,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  validated_at timestamptz,
  CONSTRAINT storage_object_validations_object_unique UNIQUE (bucket_id, object_name),
  CONSTRAINT storage_object_validations_status_check CHECK (status IN ('PENDING', 'FORMAT_VERIFIED', 'SCREENED', 'REJECTED', 'LEGACY')),
  CONSTRAINT storage_object_validations_sha_check CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT storage_object_validations_size_check CHECK (byte_size IS NULL OR byte_size >= 0)
);

ALTER TABLE public.storage_object_validations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storage_object_validations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.storage_object_validations TO service_role;

INSERT INTO public.storage_object_validations (
  storage_object_id, bucket_id, object_name, uploaded_by, status, byte_size, details, created_at, validated_at
)
SELECT o.id, o.bucket_id, o.name,
       CASE WHEN COALESCE(o.owner_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
            THEN o.owner_id::uuid END,
       'LEGACY',
       CASE WHEN COALESCE(o.metadata->>'size', '') ~ '^[0-9]+$'
            THEN (o.metadata->>'size')::bigint END,
       jsonb_build_object('method', 'legacy_pre_unified_gate', 'antivirus_scanned', false),
       COALESCE(o.created_at, clock_timestamp()), clock_timestamp()
FROM storage.objects o
WHERE o.bucket_id IN ('project-files', 'chat-attachments', 'avatars')
ON CONFLICT (storage_object_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.register_storage_object_validation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.bucket_id IN ('project-files', 'chat-attachments', 'avatars') THEN
    INSERT INTO public.storage_object_validations (
      storage_object_id, bucket_id, object_name, uploaded_by, status, details
    ) VALUES (
      NEW.id, NEW.bucket_id, NEW.name,
      CASE WHEN COALESCE(NEW.owner_id, '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
           THEN NEW.owner_id::uuid END,
      'PENDING',
      jsonb_build_object('method', 'awaiting_server_validation', 'antivirus_scanned', false)
    )
    ON CONFLICT (storage_object_id) DO UPDATE
      SET bucket_id = EXCLUDED.bucket_id,
          object_name = EXCLUDED.object_name,
          uploaded_by = EXCLUDED.uploaded_by,
          status = 'PENDING',
          sha256 = NULL,
          byte_size = NULL,
          details = EXCLUDED.details,
          validated_at = NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS objects_register_validation ON storage.objects;
CREATE TRIGGER objects_register_validation
  AFTER INSERT ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.register_storage_object_validation();

CREATE OR REPLACE FUNCTION public.can_validate_storage_object(p_bucket text, p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT p_bucket IN ('project-files', 'chat-attachments', 'avatars')
    AND public.session_is_active()
    AND (
      public.is_platform_admin()
      OR public.can_write_own_storage_prefix(p_name)
      OR (p_bucket = 'project-files' AND public.can_write_vizium_storage(p_name))
    )
    AND EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = p_bucket AND o.name = p_name
    );
$$;
REVOKE ALL ON FUNCTION public.can_validate_storage_object(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_validate_storage_object(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_delete_vizium_storage(p_bucket text, p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.files f
    WHERE p_bucket = 'project-files'
      AND (f.storage_path = p_name OR f.thumbnail_storage_path = p_name)
      AND (COALESCE(f.approval_status_version, 0) > 0 OR f.approval_status IS DISTINCT FROM 'pending')
  );
$$;
REVOKE ALL ON FUNCTION public.can_delete_vizium_storage(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_delete_vizium_storage(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.storage_object_is_releasable(p_object_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.storage_object_validations v
    WHERE v.storage_object_id = p_object_id
      AND v.status IN ('FORMAT_VERIFIED', 'SCREENED', 'LEGACY')
  );
$$;
REVOKE ALL ON FUNCTION public.storage_object_is_releasable(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_object_is_releasable(uuid) TO authenticated, service_role;

-- Remove browser UPDATE on protected objects. Replacement always uses a new random path.
DROP POLICY IF EXISTS "users_own_storage_prefix" ON storage.objects;
DROP POLICY IF EXISTS "admins_manage_storage" ON storage.objects;
DROP POLICY IF EXISTS "designers_write_client_project_folder" ON storage.objects;
DROP POLICY IF EXISTS "users_insert_own_storage_prefix" ON storage.objects;
DROP POLICY IF EXISTS "users_delete_own_storage_prefix" ON storage.objects;
DROP POLICY IF EXISTS "admins_insert_storage" ON storage.objects;
DROP POLICY IF EXISTS "admins_delete_storage" ON storage.objects;
DROP POLICY IF EXISTS "designers_insert_client_project_folder" ON storage.objects;
DROP POLICY IF EXISTS "designers_delete_client_project_folder" ON storage.objects;

CREATE POLICY "users_insert_own_storage_prefix" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND public.can_write_own_storage_prefix(name)
  );
CREATE POLICY "users_delete_own_storage_prefix" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND public.can_write_own_storage_prefix(name)
    AND public.can_delete_vizium_storage(bucket_id, name)
  );
CREATE POLICY "admins_insert_storage" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_admin() AND public.session_is_active());
CREATE POLICY "admins_delete_storage" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    public.is_platform_admin() AND public.session_is_active()
    AND public.can_delete_vizium_storage(bucket_id, name)
  );
CREATE POLICY "designers_insert_client_project_folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'project-files' AND public.can_write_vizium_storage(name));
CREATE POLICY "designers_delete_client_project_folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'project-files'
    AND public.can_write_vizium_storage(name)
    AND public.can_delete_vizium_storage(bucket_id, name)
  );

DROP POLICY IF EXISTS "org_approvers_storage_project_files" ON storage.objects;
CREATE POLICY "org_approvers_storage_project_files" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'project-files'
    AND split_part(storage.objects.name, '/', 2) = 'projects'
    AND public.can_approve_file_deletion()
    AND public.session_is_active()
    AND public.can_delete_vizium_storage(bucket_id, name)
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id::text = split_part(storage.objects.name, '/', 3)
        AND public.staff_can_touch_project(p.id)
    )
  );

DROP POLICY IF EXISTS storage_quarantine_select ON storage.objects;
CREATE POLICY storage_quarantine_select ON storage.objects
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    bucket_id NOT IN ('project-files', 'chat-attachments', 'avatars')
    OR public.storage_object_is_releasable(storage.objects.id)
  );

ALTER TABLE public.files ADD COLUMN IF NOT EXISTS content_sha256 text;
ALTER TABLE public.files DROP CONSTRAINT IF EXISTS files_content_sha256_check;
ALTER TABLE public.files ADD CONSTRAINT files_content_sha256_check
  CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');

UPDATE public.files SET content_validation_status = 'LEGACY'
WHERE content_validation_status = 'CLEAN';
ALTER TABLE public.files DROP CONSTRAINT IF EXISTS files_content_validation_status_check;
ALTER TABLE public.files ADD CONSTRAINT files_content_validation_status_check
  CHECK (content_validation_status IN ('PENDING', 'FORMAT_VERIFIED', 'SCREENED', 'REJECTED', 'LEGACY'));

CREATE OR REPLACE FUNCTION public.apply_file_storage_validation_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE v public.storage_object_validations%ROWTYPE;
BEGIN
  IF NEW.storage_path IS NULL OR NEW.storage_path = '' THEN RETURN NEW; END IF;
  SELECT * INTO v FROM public.storage_object_validations
  WHERE bucket_id = 'project-files' AND object_name = NEW.storage_path;
  IF NOT FOUND OR v.status NOT IN ('FORMAT_VERIFIED', 'SCREENED', 'LEGACY') THEN
    RAISE EXCEPTION 'storage object is not format-verified' USING ERRCODE = '42501';
  END IF;
  NEW.content_validation_status := v.status;
  NEW.content_validation_details := v.details;
  NEW.content_sha256 := v.sha256;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS files_apply_storage_validation ON public.files;
CREATE TRIGGER files_apply_storage_validation
  BEFORE INSERT ON public.files
  FOR EACH ROW EXECUTE FUNCTION public.apply_file_storage_validation_on_insert();

CREATE OR REPLACE FUNCTION public.protect_file_validation_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user IN ('postgres', 'supabase_admin')
     OR current_setting('request.jwt.claim.role', true) = 'service_role' THEN RETURN NEW; END IF;
  IF NEW.content_validation_status IS DISTINCT FROM OLD.content_validation_status
     OR NEW.content_validation_details IS DISTINCT FROM OLD.content_validation_details
     OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256
     OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
     OR NEW.scan_details IS DISTINCT FROM OLD.scan_details THEN
    RAISE EXCEPTION 'file validation fields are server-managed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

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
      OR OLD.content_sha256 IS DISTINCT FROM NEW.content_sha256
    )
  THEN
    RAISE EXCEPTION 'Approved file content is immutable; upload a new version';
  END IF;
  RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS files_content_validation_select ON public.files;
CREATE POLICY files_content_validation_select ON public.files AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  content_validation_status IN ('FORMAT_VERIFIED', 'SCREENED', 'LEGACY')
  OR uploader_id = auth.uid()
  OR public.is_platform_admin()
);

ALTER TABLE public.file_approval_events ADD COLUMN IF NOT EXISTS content_sha256 text;
ALTER TABLE public.file_approval_events DROP CONSTRAINT IF EXISTS file_approval_events_sha_check;
ALTER TABLE public.file_approval_events ADD CONSTRAINT file_approval_events_sha_check
  CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');

CREATE OR REPLACE FUNCTION public.record_file_approval_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor uuid := auth.uid(); v_actor_role text; v_org uuid;
BEGIN
  IF OLD.approval_status IS NOT DISTINCT FROM NEW.approval_status THEN RETURN NEW; END IF;
  SELECT role::text INTO v_actor_role FROM public.profiles WHERE id = v_actor;
  IF v_actor IS NULL OR v_actor_role IS NULL THEN RAISE EXCEPTION 'Approval actor could not be resolved'; END IF;
  IF NEW.content_validation_status IN ('FORMAT_VERIFIED', 'SCREENED') AND NEW.content_sha256 IS NULL THEN
    RAISE EXCEPTION 'Approved file requires a server-computed content hash';
  END IF;
  SELECT organization_id INTO v_org FROM public.projects WHERE id = NEW.project_id;
  INSERT INTO public.file_approval_events (
    file_id, project_id, organization_id, actor_user_id, actor_role,
    approval_status, approval_version, client_comment, file_name,
    storage_path, file_uploaded_at, content_validation_status, content_sha256, occurred_at
  ) VALUES (
    NEW.id, NEW.project_id, v_org, v_actor, v_actor_role,
    NEW.approval_status, NEW.approval_status_version, NEW.client_comment, NEW.name,
    NEW.storage_path, NEW.upload_date, NEW.content_validation_status, NEW.content_sha256, clock_timestamp()
  );
  INSERT INTO public.activity_logs (
    organization_id, project_id, user_id, action, entity_type, entity_id, details, created_at
  ) VALUES (
    v_org, NEW.project_id, v_actor,
    CASE NEW.approval_status WHEN 'approved' THEN 'FILE_APPROVED' WHEN 'edits' THEN 'FILE_REVISION'
      WHEN 'rejected' THEN 'FILE_REJECTED' ELSE 'UPDATE_STATUS' END,
    'FILE', NEW.id::text,
    jsonb_build_object('name', NEW.name, 'tabId', NEW.tab_id, 'comment', COALESCE(NEW.client_comment, ''),
      'approvalVersion', NEW.approval_status_version, 'contentSha256', NEW.content_sha256,
      'server_event_version', 2), clock_timestamp()
  );
  RETURN NEW;
END;
$$;

COMMENT ON COLUMN public.files.content_validation_status IS
  'FORMAT_VERIFIED means known type/container validation. SCREENED means active/executable checks for an unrecognized safe extension. Neither status is an antivirus verdict.';
COMMENT ON COLUMN public.files.content_sha256 IS
  'SHA-256 of the complete Storage object, computed by the server validation function.';
COMMENT ON COLUMN public.file_approval_events.content_sha256 IS
  'Immutable server-computed SHA-256 binding an approval to exact file bytes.';

NOTIFY pgrst, 'reload schema';
