BEGIN;

-- Transport authorization uses the same project/tab boundaries as the workspace.
CREATE OR REPLACE FUNCTION public.can_receive_max_project_target(
  p_recipient uuid, p_project uuid, p_tab text, p_file uuid DEFAULT NULL, p_version uuid DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.projects p JOIN public.profiles a ON a.id = p_recipient
    WHERE p.id = p_project AND a.blocked_at IS NULL
      AND public.project_tab_permission_key(COALESCE(p_tab, 'ABOUT')) IS NOT NULL
      AND (
        upper(a.role::text) = 'ADMIN' OR p.client_id = a.id
        OR (p.designer_id = a.id AND a.organization_id IS NULL)
        OR (p.organization_id = a.organization_id AND a.org_role IN ('ORG_DIRECTOR', 'LEAD_DESIGNER'))
        OR (p.organization_id = a.organization_id AND (
          COALESCE(a.permissions, '[]'::jsonb) ? ('view:' || public.project_tab_permission_key(p_tab))
          OR COALESCE(a.permissions, '[]'::jsonb) ? ('edit:' || public.project_tab_permission_key(p_tab))))
      )
      AND (p_file IS NULL OR EXISTS (
        SELECT 1 FROM public.files f WHERE f.id = p_file AND f.project_id = p.id
          AND f.tab_id::text = p_tab
          AND (upper(a.role::text) <> 'CLIENT' OR EXISTS (
            SELECT 1 FROM public.file_versions visible WHERE visible.file_id = f.id AND visible.client_visible_at IS NOT NULL
          ))
      ))
      AND (p_version IS NULL OR (p_file IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.file_versions v WHERE v.id = p_version AND v.file_id = p_file
          AND (upper(a.role::text) <> 'CLIENT' OR v.client_visible_at IS NOT NULL)
      )))
  );
$$;
REVOKE ALL ON FUNCTION public.can_receive_max_project_target(uuid, uuid, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_receive_max_project_target(uuid, uuid, text, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.resolve_own_app_deep_link(p_link_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE target public.app_deep_links%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF NOT public.session_is_active() THEN RETURN NULL; END IF;
  SELECT * INTO target FROM public.app_deep_links WHERE id = p_link_id AND recipient_user_id = auth.uid();
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF NOT public.can_view_project_tab(target.project_id, COALESCE(target.tab, 'ABOUT'))
    OR NOT public.can_receive_max_project_target(auth.uid(), target.project_id, target.tab, target.file_id, target.file_version_id)
  THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('projectId', target.project_id, 'tab', target.tab,
    'fileId', target.file_id, 'versionId', target.file_version_id, 'focus', target.focus);
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_own_app_deep_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_own_app_deep_link(uuid) TO authenticated;
COMMIT;
NOTIFY pgrst, 'reload schema';
