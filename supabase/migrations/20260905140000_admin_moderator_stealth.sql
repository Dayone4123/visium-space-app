-- Платформенный админ — модератор: действия не пишутся в журнал работы
-- и не видны дизайнеру/клиенту. Чат поддержки не затрагивается.

DROP POLICY IF EXISTS "activity_logs_select" ON public.activity_logs;
CREATE POLICY "activity_logs_select"
  ON public.activity_logs
  FOR SELECT
  TO authenticated
  USING (
    (
      public.is_platform_admin()
      OR public.is_org_member(organization_id)
      OR EXISTS (
        SELECT 1
        FROM public.projects p
        WHERE p.id = activity_logs.project_id
          AND (
            p.designer_id = auth.uid()
            OR public.is_org_member(p.organization_id)
          )
      )
    )
    AND (
      public.is_platform_admin()
      OR activity_logs.user_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.profiles pr
        WHERE pr.id = activity_logs.user_id
          AND pr.role ILIKE 'admin'
      )
    )
  );

DROP POLICY IF EXISTS "activity_logs_insert" ON public.activity_logs;
CREATE POLICY "activity_logs_insert"
  ON public.activity_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND NOT public.is_platform_admin()
    AND (
      (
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

  IF public.is_platform_admin() THEN
    RETURN;
  END IF;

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

  IF public.is_platform_admin() THEN
    RETURN;
  END IF;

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

  IF public.is_platform_admin() THEN
    RETURN;
  END IF;

  INSERT INTO public.activity_logs (organization_id, project_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    org_id, f.project_id, auth.uid(),
    'APPROVED_DELETION', 'FILE', p_file_id::text,
    jsonb_build_object('name', f.name, 'tabId', f.tab_id, 'storagePath', f.storage_path)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_designer_chats_summary(p_designer_id uuid)
 RETURNS TABLE(project_id text, project_name text, client_id uuid, client_name text, client_email text, client_avatar text, unread_count bigint, last_message text, last_message_date timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    p.id::text as project_id,
    p.name as project_name,
    p.client_id as client_id,
    c.name as client_name,
    c.email as client_email,
    c.avatar_url as client_avatar,
    COUNT(m.id) FILTER (
      WHERE m.is_read = false
        AND m.sender_id != p_designer_id
        AND NOT EXISTS (
          SELECT 1 FROM public.profiles pr
          WHERE pr.id = m.sender_id AND pr.role ILIKE 'admin'
        )
    ) as unread_count,
    (
      SELECT m2.text
      FROM public.messages m2
      JOIN public.profiles pr2 ON pr2.id = m2.sender_id
      WHERE m2.project_id = p.id
        AND pr2.role NOT ILIKE 'admin'
      ORDER BY m2.created_at DESC
      LIMIT 1
    ) as last_message,
    (
      SELECT m3.created_at
      FROM public.messages m3
      JOIN public.profiles pr3 ON pr3.id = m3.sender_id
      WHERE m3.project_id = p.id
        AND pr3.role NOT ILIKE 'admin'
      ORDER BY m3.created_at DESC
      LIMIT 1
    ) as last_message_date
  FROM projects p
  JOIN profiles c ON p.client_id = c.id
  LEFT JOIN messages m ON p.id = m.project_id
  WHERE p.designer_id = p_designer_id
  GROUP BY p.id, p.name, p.client_id, c.id, c.name, c.email, c.avatar_url

  UNION ALL

  SELECT
    'support-' || p_designer_id::text as project_id,
    'Чат с поддержкой'::text as project_name,
    p_designer_id as client_id,
    'Центр Поддержки'::text as client_name,
    ''::text as client_email,
    'SUPPORT_ICON'::text as client_avatar,
    COUNT(sm.id) FILTER (WHERE sm.is_read = false AND sm.sender_type = 'admin') as unread_count,
    (
      SELECT payload
      FROM support_messages
      WHERE user_id = p_designer_id
      ORDER BY created_at DESC
      LIMIT 1
    ) as last_message,
    (
      SELECT created_at
      FROM support_messages
      WHERE user_id = p_designer_id
      ORDER BY created_at DESC
      LIMIT 1
    ) as last_message_date
  FROM profiles p
  LEFT JOIN support_messages sm ON sm.user_id = p.id
  WHERE p.id = p_designer_id
  GROUP BY p.id;

END;
$function$;
