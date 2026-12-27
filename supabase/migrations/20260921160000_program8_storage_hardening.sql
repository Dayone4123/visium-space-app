-- Program 8: Storage object authorization, public leftover bucket, size/MIME.
-- Idempotent. Safe to rerun. Does not delete user objects.

-- 1) Leftover public bucket `projects` (historical; app uses project-files).
UPDATE storage.buckets
SET public = false,
    file_size_limit = 1048576,
    allowed_mime_types = NULL
WHERE id = 'projects';

UPDATE storage.buckets
SET public = false
WHERE id IN ('project-files', 'chat-attachments', 'consent-logs', 'deletion-archive', 'legacy-yandex-archive');

UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY[
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif'
    ]
WHERE id = 'avatars';

UPDATE storage.buckets
SET file_size_limit = 83886080,
    allowed_mime_types = NULL
WHERE id IN ('project-files', 'chat-attachments');

UPDATE storage.buckets
SET file_size_limit = 10485760
WHERE id = 'consent-logs';

UPDATE storage.buckets
SET file_size_limit = 104857600,
    public = false
WHERE id IN ('deletion-archive', 'legacy-yandex-archive');

-- 2) Designer/admin write helper: session + path, not any bucket.
CREATE OR REPLACE FUNCTION public.can_write_vizium_storage(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  owner_id text := split_part(object_name, '/', 1);
  kind text := split_part(object_name, '/', 2);
  project_id_text text := split_part(object_name, '/', 3);
BEGIN
  IF uid IS NULL THEN
    RETURN false;
  END IF;
  IF NOT public.session_is_active() THEN
    RETURN false;
  END IF;
  IF public.is_platform_admin() THEN
    RETURN true;
  END IF;
  IF kind <> 'projects' THEN
    RETURN false;
  END IF;
  IF project_id_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id::text = project_id_text
      AND p.designer_id = uid
      AND owner_id IN (COALESCE(p.client_id::text, ''), p.designer_id::text)
  );
END;
$$;

ALTER FUNCTION public.can_write_vizium_storage(text) OWNER TO supabase_admin;
REVOKE ALL ON FUNCTION public.can_write_vizium_storage(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_vizium_storage(text) TO authenticated, service_role;

-- 3) Own-prefix writes: session, own first segment, project/chat must be a related project.
--    legal/ is Edge/service_role only.
CREATE OR REPLACE FUNCTION public.can_write_own_storage_prefix(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  owner_id text := split_part(object_name, '/', 1);
  kind text := split_part(object_name, '/', 2);
  project_id_text text := split_part(object_name, '/', 3);
BEGIN
  IF uid IS NULL OR NOT public.session_is_active() THEN
    RETURN false;
  END IF;
  IF owner_id IS NULL OR owner_id = '' OR owner_id <> uid::text THEN
    RETURN false;
  END IF;
  IF position('/../' in '/' || object_name || '/') > 0 OR object_name LIKE '%//%' OR object_name LIKE '/%' THEN
    RETURN false;
  END IF;
  IF kind IS NULL OR kind = '' OR kind IN ('legal', 'guests') THEN
    RETURN false;
  END IF;
  IF kind IN ('projects', 'chat') THEN
    IF project_id_text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
      RETURN false;
    END IF;
    RETURN EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id::text = project_id_text
        AND (p.client_id = uid OR p.designer_id = uid)
    );
  END IF;
  RETURN true;
END;
$$;

ALTER FUNCTION public.can_write_own_storage_prefix(text) OWNER TO supabase_admin;
REVOKE ALL ON FUNCTION public.can_write_own_storage_prefix(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_own_storage_prefix(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "users_own_storage_prefix" ON storage.objects;
CREATE POLICY "users_own_storage_prefix"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND public.can_write_own_storage_prefix(name)
  )
  WITH CHECK (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND public.can_write_own_storage_prefix(name)
  );

DROP POLICY IF EXISTS "admins_manage_storage" ON storage.objects;
CREATE POLICY "admins_manage_storage"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin() AND public.session_is_active())
  WITH CHECK (public.is_platform_admin() AND public.session_is_active());

DROP POLICY IF EXISTS "designers_write_client_project_folder" ON storage.objects;
CREATE POLICY "designers_write_client_project_folder"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'project-files'
    AND public.can_write_vizium_storage(name)
  )
  WITH CHECK (
    bucket_id = 'project-files'
    AND public.can_write_vizium_storage(name)
  );

DROP POLICY IF EXISTS "org_approvers_storage_project_files" ON storage.objects;
CREATE POLICY "org_approvers_storage_project_files"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'project-files'
    AND split_part(storage.objects.name, '/', 2) = 'projects'
    AND public.can_approve_file_deletion()
    AND public.session_is_active()
    AND EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id::text = split_part(storage.objects.name, '/', 3)
        AND public.staff_can_touch_project(p.id)
    )
  );

-- 4) MIME/extension lock includes legacy archive; fixed search_path.
CREATE OR REPLACE FUNCTION storage.protect_object_kind()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = storage, pg_temp
AS $$
DECLARE
  object_name text := lower(coalesce(NEW.name, ''));
  mime text := lower(coalesce(NEW.metadata->>'mimetype', NEW.metadata->>'contentType', ''));
BEGIN
  IF NEW.bucket_id NOT IN (
    'project-files', 'chat-attachments', 'avatars', 'projects',
    'consent-logs', 'deletion-archive', 'legacy-yandex-archive'
  ) THEN
    RETURN NEW;
  END IF;

  IF object_name ~ '\.(svgz?|html?|xhtml|m?js|cjs|wasm|exe|dll|bat|cmd|ps1|php|sh|htm|jar|apk)$' THEN
    RAISE EXCEPTION 'Этот тип файла нельзя загружать';
  END IF;

  IF mime ~ '^(text/html|application/xhtml\+xml|image/svg\+xml|text/javascript|application/javascript|application/x-javascript|text/xml|application/xml)' THEN
    RAISE EXCEPTION 'Этот тип файла нельзя загружать';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS objects_protect_kind ON storage.objects;
CREATE TRIGGER objects_protect_kind
  BEFORE INSERT OR UPDATE ON storage.objects
  FOR EACH ROW
  EXECUTE FUNCTION storage.protect_object_kind();

-- 5) files.storage_path is the trusted object key; callers must not retarget it.
CREATE OR REPLACE FUNCTION public.protect_file_storage_path()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
    RAISE EXCEPTION 'Нельзя менять путь файла в хранилище';
  END IF;
  IF NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    RAISE EXCEPTION 'Нельзя переносить файл в другой проект';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS files_protect_storage_path ON public.files;
CREATE TRIGGER files_protect_storage_path
  BEFORE UPDATE ON public.files
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_file_storage_path();

NOTIFY pgrst, 'reload schema';
