GRANT UPDATE ON public.legal_log TO authenticated;
GRANT SELECT, INSERT ON public.legal_log TO authenticated;

ALTER TABLE public.files ALTER COLUMN storage_provider SET DEFAULT 'supabase';

-- Волна 3: папка на каждого пользователя в Storage + журнал согласий без дублей с фронта.
-- Дерево в бакете project-files:
--   {user_id}/legal/*
--   {user_id}/projects/{project_id}/{TAB_ID|COVER|QUESTIONNAIRE}/*
-- chat-attachments: {user_id}/chat|{support}/*  и guests/{guest_id}/support/*

-- Пользователь может дописать pep_id / пути к PDF в свои строки legal_log
DROP POLICY IF EXISTS "Users update own legal logs" ON public.legal_log;
CREATE POLICY "Users update own legal logs"
  ON public.legal_log
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Пустая PERMISSIVE INSERT с CHECK false ничего не блокирует и только путает
DROP POLICY IF EXISTS "Block Frontend Writes" ON public.legal_log;

-- Журнал согласий: не отдавать всем авторизованным чужие IP и документы
DROP POLICY IF EXISTS "Admins (or Auth users) can view logs" ON public.legal_log;
DROP POLICY IF EXISTS "Allow Select for Admin" ON public.legal_log;
DROP POLICY IF EXISTS "Enable read access for authenticated users" ON public.legal_log;
DROP POLICY IF EXISTS "Insert log" ON public.legal_log;

-- Storage: публичное чтение как у текущих public-бакетов
DROP POLICY IF EXISTS "public_read_vizium_buckets" ON storage.objects;
CREATE POLICY "public_read_vizium_buckets"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id IN ('project-files', 'avatars', 'chat-attachments', 'projects'));

DROP POLICY IF EXISTS "users_own_storage_prefix" ON storage.objects;
CREATE POLICY "users_own_storage_prefix"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND split_part(name, '/', 1) = auth.uid()::text
  )
  WITH CHECK (
    bucket_id IN ('project-files', 'avatars', 'chat-attachments')
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "designers_write_client_project_folder" ON storage.objects;
CREATE POLICY "designers_write_client_project_folder"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'project-files'
    AND split_part(name, '/', 2) = 'projects'
    AND EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id::text = split_part(name, '/', 3)
        AND p.designer_id = auth.uid()
        AND split_part(name, '/', 1) IN (
          COALESCE(p.client_id::text, ''),
          p.designer_id::text
        )
    )
  )
  WITH CHECK (
    bucket_id = 'project-files'
    AND split_part(name, '/', 2) = 'projects'
    AND EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id::text = split_part(name, '/', 3)
        AND p.designer_id = auth.uid()
        AND split_part(name, '/', 1) IN (
          COALESCE(p.client_id::text, ''),
          p.designer_id::text
        )
    )
  );

DROP POLICY IF EXISTS "admins_manage_storage" ON storage.objects;
CREATE POLICY "admins_manage_storage"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    )
  );

DROP POLICY IF EXISTS "anon_guest_chat_insert" ON storage.objects;
CREATE POLICY "anon_guest_chat_insert"
  ON storage.objects
  FOR INSERT
  TO anon
  WITH CHECK (
    bucket_id = 'chat-attachments'
    AND split_part(name, '/', 1) = 'guests'
  );
