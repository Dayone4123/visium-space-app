-- Full live action list; keep get_next_required_action unchanged for older clients.
BEGIN;
CREATE OR REPLACE FUNCTION public.get_required_actions(p_project_id uuid DEFAULT NULL)
RETURNS TABLE (
  action_type text, priority integer, project_id uuid, tab_id text,
  file_id uuid, file_version_id uuid, remark_id uuid,
  title text, detail text, required_since timestamptz, project_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH actor AS (
    SELECT id, upper(role) AS role FROM public.profiles WHERE id = auth.uid()
  ), candidates (
    action_type, priority, project_id, tab_id, file_id, file_version_id,
    remark_id, title, detail, required_since
  ) AS (
    SELECT 'OPEN_REMARK'::text,
      CASE WHEN f.current_version_id = r.file_version_id THEN 400 ELSE 300 END,
      r.project_id, f.tab_id, r.file_id, r.file_version_id, r.id,
      'Исправить замечание'::text, left(r.body, 240), r.last_changed_at
    FROM public.file_remarks r
    JOIN public.files f ON f.id = r.file_id
    JOIN actor a ON a.role = 'DESIGNER'
    WHERE r.status = 'OPEN'
      AND (p_project_id IS NULL OR r.project_id = p_project_id)
      AND public.can_edit_project_tab(r.project_id, f.tab_id)
    UNION ALL
    SELECT 'MATERIAL_REVIEW', 200, f.project_id, f.tab_id, f.id, v.id, NULL::uuid,
      'Посмотреть материал'::text, v.name, v.submitted_for_review_at
    FROM public.files f
    JOIN public.file_versions v ON v.id = f.review_version_id
    JOIN public.projects p ON p.id = f.project_id
    JOIN actor a ON a.role = 'CLIENT'
    WHERE p.client_id = auth.uid() AND v.review_state = 'SUBMITTED'
      AND v.client_visible_at IS NOT NULL AND public.can_view_project_tab(f.project_id, f.tab_id)
      AND (p_project_id IS NULL OR f.project_id = p_project_id)
    UNION ALL
    SELECT 'QUESTIONNAIRE', 100, p.id, 'QUESTIONNAIRE', NULL::uuid, NULL::uuid, NULL::uuid,
      'Завершить бриф'::text, 'Продолжить заполнение анкеты', COALESCE(q.updated_at, p.created_at)
    FROM public.projects p
    JOIN actor a ON a.role = 'CLIENT'
    LEFT JOIN public.project_questionnaires q ON q.project_id = p.id
    WHERE p.client_id = auth.uid() AND COALESCE(q.is_completed, false) = false
      AND public.can_view_project_tab(p.id, 'QUESTIONNAIRE')
      AND (p_project_id IS NULL OR p.id = p_project_id)
  )
  SELECT c.*, p.name::text FROM candidates c JOIN public.projects p ON p.id = c.project_id
  ORDER BY c.priority DESC, c.required_since ASC, c.project_id ASC,
    COALESCE(c.remark_id, c.file_version_id, c.file_id) ASC

$$;
REVOKE ALL ON FUNCTION public.get_required_actions(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_required_actions(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
