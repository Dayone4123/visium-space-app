CREATE OR REPLACE FUNCTION public.project_tab_permission_key(p_tab_id text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE upper(coalesce(p_tab_id, ''))
    WHEN 'ABOUT' THEN 'about'
    WHEN 'MEASUREMENTS' THEN 'measurements'
    WHEN 'QUESTIONNAIRE' THEN 'questionnaire'
    WHEN 'CONTRACT' THEN 'contract'
    WHEN 'LAYOUTS' THEN 'layouts'
    WHEN 'VISUALIZATIONS' THEN 'visuals'
    WHEN 'DRAWINGS' THEN 'drawings'
    WHEN 'PROCUREMENT' THEN 'procurement'
    WHEN 'FINAL_PROJECT' THEN 'final'
    WHEN 'OTHER' THEN 'other'
    WHEN 'CONTACT' THEN 'contact'
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION public.can_view_project_tab(p_project_id uuid, p_tab_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.profiles actor ON actor.id = auth.uid()
    WHERE p.id = p_project_id
      AND (
        public.is_platform_admin()
        OR p.client_id = auth.uid()
        OR (p.designer_id = auth.uid() AND actor.organization_id IS NULL)
        OR (
          actor.org_role IN ('ORG_DIRECTOR', 'LEAD_DESIGNER')
          AND p.organization_id = actor.organization_id
        )
        OR (
          p.organization_id IS NOT NULL
          AND p.organization_id = actor.organization_id
          AND (
            COALESCE(actor.permissions, '[]'::jsonb) ? ('view:' || public.project_tab_permission_key(p_tab_id))
            OR COALESCE(actor.permissions, '[]'::jsonb) ? ('edit:' || public.project_tab_permission_key(p_tab_id))
          )
        )
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.can_edit_project_tab(p_project_id uuid, p_tab_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.profiles actor ON actor.id = auth.uid()
    WHERE p.id = p_project_id
      AND (
        public.is_platform_admin()
        OR (p.designer_id = auth.uid() AND actor.organization_id IS NULL)
        OR (
          actor.org_role IN ('ORG_DIRECTOR', 'LEAD_DESIGNER')
          AND p.organization_id = actor.organization_id
        )
        OR (
          p.organization_id IS NOT NULL
          AND p.organization_id = actor.organization_id
          AND COALESCE(actor.permissions, '[]'::jsonb) ? ('edit:' || public.project_tab_permission_key(p_tab_id))
        )
        OR (
          p.client_id = auth.uid()
          AND upper(p_tab_id) IN ('QUESTIONNAIRE', 'CONTACT')
        )
      )
  )
$$;

GRANT EXECUTE ON FUNCTION public.can_view_project_tab(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_project_tab(uuid, text) TO authenticated;

DROP POLICY IF EXISTS "files_tab_select" ON public.files;
CREATE POLICY "files_tab_select" ON public.files AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.can_view_project_tab(project_id, tab_id));

DROP POLICY IF EXISTS "files_tab_insert" ON public.files;
CREATE POLICY "files_tab_insert" ON public.files AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.can_edit_project_tab(project_id, tab_id));

DROP POLICY IF EXISTS "files_tab_delete" ON public.files;
CREATE POLICY "files_tab_delete" ON public.files AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.can_edit_project_tab(project_id, tab_id));

DROP POLICY IF EXISTS "files_tab_update" ON public.files;
CREATE POLICY "files_tab_update" ON public.files AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.can_view_project_tab(project_id, tab_id))
  WITH CHECK (public.can_view_project_tab(project_id, tab_id));

CREATE OR REPLACE FUNCTION public.enforce_file_tab_update_permission()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.can_edit_project_tab(OLD.project_id, OLD.tab_id) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id = OLD.project_id AND p.client_id = auth.uid()
  ) AND (
    to_jsonb(NEW) - ARRAY['approval_status', 'client_comment']
    = to_jsonb(OLD) - ARRAY['approval_status', 'client_comment']
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Нет права изменять эту вкладку проекта';
END;
$$;

DROP TRIGGER IF EXISTS files_enforce_tab_update ON public.files;
CREATE TRIGGER files_enforce_tab_update
  BEFORE UPDATE ON public.files
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_file_tab_update_permission();

DROP POLICY IF EXISTS "messages_contact_permission" ON public.messages;
CREATE POLICY "messages_contact_permission" ON public.messages AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.can_view_project_tab(project_id, 'CONTACT'))
  WITH CHECK (public.can_edit_project_tab(project_id, 'CONTACT'));

DROP POLICY IF EXISTS "questionnaires_tab_permission" ON public.project_questionnaires;
CREATE POLICY "questionnaires_tab_permission" ON public.project_questionnaires AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.can_view_project_tab(project_id, 'QUESTIONNAIRE'))
  WITH CHECK (public.can_edit_project_tab(project_id, 'QUESTIONNAIRE'));

NOTIFY pgrst, 'reload schema';
