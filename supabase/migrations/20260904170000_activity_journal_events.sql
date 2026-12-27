-- Журнал: клиент пишет свои события по проекту (просмотр, утверждение, правки).
-- Удаление файлов пишется в журнал и у дизайнера без студии (organization_id может быть NULL).

DROP POLICY IF EXISTS "activity_logs_insert" ON public.activity_logs;
CREATE POLICY "activity_logs_insert"
  ON public.activity_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      public.is_platform_admin()
      OR (
        organization_id IS NOT NULL
        AND public.is_org_member(organization_id)
        AND organization_id = public.current_org_id()
      )
      OR EXISTS (
        SELECT 1
        FROM public.projects p
        WHERE p.id = project_id
          AND (
            p.designer_id = auth.uid()
            OR p.client_id = auth.uid()
            OR public.is_org_member(p.organization_id)
          )
      )
    )
  );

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
  INSERT INTO public.activity_logs (organization_id, project_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    org_id, f.project_id, auth.uid(),
    'REQUESTED_DELETION', 'FILE', p_file_id::text,
    jsonb_build_object('name', f.name, 'tabId', f.tab_id)
  );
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
  INSERT INTO public.activity_logs (organization_id, project_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    org_id, f.project_id, auth.uid(),
    'REJECTED_DELETION', 'FILE', p_file_id::text,
    jsonb_build_object('name', f.name, 'tabId', f.tab_id)
  );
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

  INSERT INTO public.activity_logs (organization_id, project_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    org_id, f.project_id, auth.uid(),
    'APPROVED_DELETION', 'FILE', p_file_id::text,
    jsonb_build_object('name', f.name, 'tabId', f.tab_id, 'storagePath', f.storage_path)
  );
END;
$$;
