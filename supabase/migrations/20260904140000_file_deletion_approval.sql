-- Сотрудники студии могут запрашивать/согласовывать удаление файлов чужого designer_id.

CREATE OR REPLACE FUNCTION public.can_approve_file_deletion()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles pr
    WHERE pr.id = auth.uid()
      AND (
        pr.role ILIKE 'admin'
        OR pr.org_role IN ('ORG_DIRECTOR', 'LEAD_DESIGNER')
        OR COALESCE(pr.permissions, '[]'::jsonb) ? 'approve:deletion'
        OR (pr.role ILIKE 'designer' AND pr.organization_id IS NULL)
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_request_file_deletion()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.can_approve_file_deletion()
    OR EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid()
        AND COALESCE(pr.permissions, '[]'::jsonb) ? 'request:delete'
    );
$$;

CREATE OR REPLACE FUNCTION public.staff_can_touch_project(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.profiles pr ON pr.id = auth.uid()
    WHERE p.id = p_project_id
      AND (
        public.is_platform_admin()
        OR p.designer_id = auth.uid()
        OR p.client_id = auth.uid()
        OR (
          p.organization_id IS NOT NULL
          AND p.organization_id = pr.organization_id
        )
        OR (pr.role ILIKE 'designer' AND pr.organization_id IS NULL AND p.designer_id = auth.uid())
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.request_file_deletion(p_file_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f public.files%ROWTYPE;
  org_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;
  IF NOT public.can_request_file_deletion() THEN
    RAISE EXCEPTION 'Нет права запрашивать удаление';
  END IF;

  SELECT * INTO f FROM public.files WHERE id = p_file_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Файл не найден';
  END IF;
  IF NOT public.staff_can_touch_project(f.project_id) THEN
    RAISE EXCEPTION 'Нет доступа к проекту';
  END IF;
  IF f.lifecycle_status = 'PENDING_DELETION' THEN
    RETURN;
  END IF;

  UPDATE public.files
  SET lifecycle_status = 'PENDING_DELETION',
      deletion_requested_by = auth.uid()
  WHERE id = p_file_id;

  SELECT organization_id INTO org_id FROM public.projects WHERE id = f.project_id;
  IF org_id IS NOT NULL THEN
    INSERT INTO public.activity_logs (organization_id, project_id, user_id, action, entity_type, entity_id, details)
    VALUES (
      org_id, f.project_id, auth.uid(),
      'REQUESTED_DELETION', 'FILE', p_file_id::text,
      jsonb_build_object('name', f.name, 'tabId', f.tab_id)
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_file_deletion(p_file_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f public.files%ROWTYPE;
  org_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;
  IF NOT public.can_approve_file_deletion() THEN
    RAISE EXCEPTION 'Нет права отклонять удаление';
  END IF;

  SELECT * INTO f FROM public.files WHERE id = p_file_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Файл не найден';
  END IF;
  IF NOT public.staff_can_touch_project(f.project_id) THEN
    RAISE EXCEPTION 'Нет доступа к проекту';
  END IF;

  UPDATE public.files
  SET lifecycle_status = 'ACTIVE',
      deletion_requested_by = NULL
  WHERE id = p_file_id;

  SELECT organization_id INTO org_id FROM public.projects WHERE id = f.project_id;
  IF org_id IS NOT NULL THEN
    INSERT INTO public.activity_logs (organization_id, project_id, user_id, action, entity_type, entity_id, details)
    VALUES (
      org_id, f.project_id, auth.uid(),
      'REJECTED_DELETION', 'FILE', p_file_id::text,
      jsonb_build_object('name', f.name, 'tabId', f.tab_id)
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_file_deletion(p_file_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f public.files%ROWTYPE;
  org_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;
  IF NOT public.can_approve_file_deletion() THEN
    RAISE EXCEPTION 'Нет права подтверждать удаление';
  END IF;

  SELECT * INTO f FROM public.files WHERE id = p_file_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF NOT public.staff_can_touch_project(f.project_id) THEN
    RAISE EXCEPTION 'Нет доступа к проекту';
  END IF;

  SELECT organization_id INTO org_id FROM public.projects WHERE id = f.project_id;

  DELETE FROM public.files WHERE id = p_file_id;

  IF org_id IS NOT NULL THEN
    INSERT INTO public.activity_logs (organization_id, project_id, user_id, action, entity_type, entity_id, details)
    VALUES (
      org_id, f.project_id, auth.uid(),
      'APPROVED_DELETION', 'FILE', p_file_id::text,
      jsonb_build_object('name', f.name, 'tabId', f.tab_id, 'storagePath', f.storage_path)
    );
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_approve_file_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_request_file_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_can_touch_project(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_file_deletion(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_file_deletion(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_file_deletion(uuid) TO authenticated;

DROP POLICY IF EXISTS "org_approvers_storage_project_files" ON storage.objects;
CREATE POLICY "org_approvers_storage_project_files"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'project-files'
    AND split_part(name, '/', 2) = 'projects'
    AND public.can_approve_file_deletion()
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id::text = split_part(name, '/', 3)
        AND public.staff_can_touch_project(p.id)
    )
  )
  WITH CHECK (
    bucket_id = 'project-files'
    AND split_part(name, '/', 2) = 'projects'
    AND public.can_approve_file_deletion()
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id::text = split_part(name, '/', 3)
        AND public.staff_can_touch_project(p.id)
    )
  );

NOTIFY pgrst, 'reload schema';
