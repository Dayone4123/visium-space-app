-- Загрузка дизайнера в папку клиента падала: RLS storage.objects
-- не видел строку проекта (вложенный SELECT шёл через RLS public.projects)
-- либо auth.uid() в схеме storage был пустой. Проверка — SECURITY DEFINER.

CREATE OR REPLACE FUNCTION public.can_write_vizium_storage(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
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

  IF EXISTS (
    SELECT 1 FROM public.profiles me
    WHERE me.id = uid AND me.role ILIKE 'admin'
  ) THEN
    RETURN true;
  END IF;

  IF kind <> 'projects' THEN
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
GRANT EXECUTE ON FUNCTION public.can_write_vizium_storage(text) TO authenticated, anon, service_role;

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

DROP POLICY IF EXISTS "admins_manage_storage" ON storage.objects;
CREATE POLICY "admins_manage_storage"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (public.can_write_vizium_storage(name))
  WITH CHECK (public.can_write_vizium_storage(name));

DROP POLICY IF EXISTS "users_own_storage_prefix" ON storage.objects;
CREATE POLICY "users_own_storage_prefix"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND split_part(name, '/', 1) = (SELECT auth.uid()::text)
  )
  WITH CHECK (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND split_part(name, '/', 1) = (SELECT auth.uid()::text)
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;

NOTIFY pgrst, 'reload schema';
