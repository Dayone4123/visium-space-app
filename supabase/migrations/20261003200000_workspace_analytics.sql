-- Role-scoped aggregate analytics for designer and platform admin dashboards.
-- The SECURITY DEFINER function intentionally returns aggregates and a small
-- authorised project/designer summary. It never returns contact details.

CREATE OR REPLACE FUNCTION public.get_workspace_analytics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role text;
  v_organization_id uuid;
  v_result jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT p.role, p.organization_id
    INTO v_role, v_organization_id
  FROM public.profiles AS p
  WHERE p.id = v_user_id
    AND p.blocked_at IS NULL;

  IF v_role NOT IN ('ADMIN', 'DESIGNER') THEN
    RAISE EXCEPTION 'analytics access denied' USING ERRCODE = '42501';
  END IF;

  WITH RECURSIVE
  stage_catalog(ord, id, label) AS (
    VALUES
      (1, 'MEASUREMENTS', 'Замеры'),
      (2, 'QUESTIONNAIRE', 'Анкета'),
      (3, 'CONTRACT', 'Договор'),
      (4, 'LAYOUTS', 'Планировки'),
      (5, 'VISUALIZATIONS', 'Визуализации'),
      (6, 'DRAWINGS', 'Чертежи'),
      (7, 'PROCUREMENT', 'Комплектация'),
      (8, 'FINAL_PROJECT', 'Итоговый проект'),
      (9, 'COMPLETED', 'Выполнено')
  ),
  visible_projects AS MATERIALIZED (
    SELECT p.*
    FROM public.projects AS p
    WHERE v_role = 'ADMIN'
       OR p.designer_id = v_user_id
       OR (v_organization_id IS NOT NULL AND p.organization_id = v_organization_id)
  ),
  project_stage AS (
    SELECT
      p.id,
      p.name,
      p.status,
      p.designer_id,
      p.client_id,
      p.client_email,
      p.created_at,
      COALESCE(p.workflow_completed, '[]'::jsonb) AS completed,
      CASE
        WHEN p.status = 'COMPLETED' OR COALESCE(p.workflow_completed, '[]'::jsonb) ? 'COMPLETED'
          THEN 'COMPLETED'
        ELSE COALESCE(
          (
            SELECT sc.id
            FROM stage_catalog AS sc
            WHERE NOT (COALESCE(p.workflow_completed, '[]'::jsonb) ? sc.id)
            ORDER BY sc.ord
            LIMIT 1
          ),
          'COMPLETED'
        )
      END AS stage_id,
      CASE
        WHEN p.status = 'COMPLETED' OR COALESCE(p.workflow_completed, '[]'::jsonb) ? 'COMPLETED' THEN 100
        ELSE LEAST(
          100,
          ROUND(
            100.0 * (
              SELECT count(*)
              FROM stage_catalog AS done_stage
              WHERE COALESCE(p.workflow_completed, '[]'::jsonb) ? done_stage.id
            ) / 9.0
          )::integer
        )
      END AS progress
    FROM visible_projects AS p
  ),
  visible_files AS MATERIALIZED (
    SELECT f.*
    FROM public.files AS f
    JOIN visible_projects AS p ON p.id = f.project_id
    WHERE f.lifecycle_status = 'ACTIVE'
  ),
  decision_catalog(ord, id, label) AS (
    VALUES
      (1, 'pending', 'Ожидают решения'),
      (2, 'approved', 'Утверждены'),
      (3, 'edits', 'Нужны правки'),
      (4, 'rejected', 'Отклонены')
  ),
  months AS (
    SELECT generate_series(
      date_trunc('month', current_date) - interval '11 months',
      date_trunc('month', current_date),
      interval '1 month'
    )::date AS month_start
  ),
  project_attention AS (
    SELECT
      ps.id,
      ps.name,
      ps.stage_id,
      ps.progress,
      (ps.client_id IS NOT NULL) AS client_connected,
      count(vf.id) FILTER (WHERE COALESCE(vf.approval_status, 'pending') = 'pending')::integer AS pending_decisions
    FROM project_stage AS ps
    LEFT JOIN visible_files AS vf ON vf.project_id = ps.id
    WHERE ps.status <> 'COMPLETED'
    GROUP BY ps.id, ps.name, ps.stage_id, ps.progress, ps.client_id, ps.created_at
    ORDER BY
      count(vf.id) FILTER (WHERE COALESCE(vf.approval_status, 'pending') = 'pending') DESC,
      ps.created_at ASC
    LIMIT 6
  ),
  designer_ranking AS (
    SELECT
      d.id,
      COALESCE(NULLIF(BTRIM(d.name), ''), 'Без имени') AS name,
      count(vp.id)::integer AS total_projects,
      count(vp.id) FILTER (WHERE vp.status <> 'COMPLETED')::integer AS active_projects,
      count(vp.id) FILTER (WHERE vp.status = 'COMPLETED')::integer AS completed_projects,
      count(vp.id) FILTER (WHERE vp.client_id IS NOT NULL)::integer AS connected_projects
    FROM public.profiles AS d
    LEFT JOIN visible_projects AS vp ON vp.designer_id = d.id
    WHERE v_role = 'ADMIN' AND d.role = 'DESIGNER'
    GROUP BY d.id, d.name
    ORDER BY count(vp.id) FILTER (WHERE vp.status <> 'COMPLETED') DESC, count(vp.id) DESC, d.name
    LIMIT 8
  )
  SELECT jsonb_build_object(
    'role', v_role,
    'scopeLabel', CASE
      WHEN v_role = 'ADMIN' THEN 'Весь сервис'
      WHEN v_organization_id IS NOT NULL THEN 'Моя студия'
      ELSE 'Мои проекты'
    END,
    'generatedAt', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'summary', jsonb_build_object(
      'totalProjects', (SELECT count(*) FROM visible_projects),
      'activeProjects', (SELECT count(*) FROM visible_projects WHERE status <> 'COMPLETED'),
      'completedProjects', (SELECT count(*) FROM visible_projects WHERE status = 'COMPLETED'),
      'designers', CASE WHEN v_role = 'ADMIN' THEN (SELECT count(*) FROM public.profiles WHERE role = 'DESIGNER') ELSE 0 END,
      'clients', CASE WHEN v_role = 'ADMIN'
        THEN (SELECT count(*) FROM public.profiles WHERE role = 'CLIENT')
        ELSE (SELECT count(DISTINCT client_id) FROM visible_projects WHERE client_id IS NOT NULL)
      END,
      'blockedProfiles', CASE WHEN v_role = 'ADMIN' THEN (SELECT count(*) FROM public.profiles WHERE blocked_at IS NOT NULL) ELSE 0 END,
      'files', (SELECT count(*) FROM visible_files)
    ),
    'connection', jsonb_build_object(
      'connectedProjects', (SELECT count(*) FROM visible_projects WHERE client_id IS NOT NULL),
      'awaitingProjects', (SELECT count(*) FROM visible_projects WHERE client_id IS NULL AND NULLIF(BTRIM(COALESCE(client_email, '')), '') IS NOT NULL),
      'withoutClientProjects', (SELECT count(*) FROM visible_projects WHERE client_id IS NULL AND NULLIF(BTRIM(COALESCE(client_email, '')), '') IS NULL),
      'uniqueClients', (SELECT count(DISTINCT client_id) FROM visible_projects WHERE client_id IS NOT NULL),
      'maxLinkedUsers', CASE WHEN v_role = 'ADMIN' THEN (SELECT count(*) FROM public.profiles WHERE max_user_id IS NOT NULL) ELSE 0 END
    ),
    'stages', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', sc.id, 'label', sc.label, 'count', COALESCE(stage_count.count, 0)) ORDER BY sc.ord)
      FROM stage_catalog AS sc
      LEFT JOIN (
        SELECT stage_id, count(*)::integer AS count
        FROM project_stage
        GROUP BY stage_id
      ) AS stage_count ON stage_count.stage_id = sc.id
    ), '[]'::jsonb),
    'decisions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', dc.id, 'label', dc.label, 'count', COALESCE(decision_count.count, 0)) ORDER BY dc.ord)
      FROM decision_catalog AS dc
      LEFT JOIN (
        SELECT COALESCE(approval_status, 'pending') AS decision_id, count(*)::integer AS count
        FROM visible_files
        GROUP BY COALESCE(approval_status, 'pending')
      ) AS decision_count ON decision_count.decision_id = dc.id
    ), '[]'::jsonb),
    'trend', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'month', to_char(m.month_start, 'YYYY-MM'),
        'projects', (SELECT count(*) FROM visible_projects p WHERE p.created_at >= m.month_start AND p.created_at < m.month_start + interval '1 month'),
        'registrations', CASE WHEN v_role = 'ADMIN' THEN (
          SELECT count(*) FROM public.profiles pr WHERE pr.created_at >= m.month_start AND pr.created_at < m.month_start + interval '1 month'
        ) ELSE 0 END
      ) ORDER BY m.month_start)
      FROM months AS m
    ), '[]'::jsonb),
    'attentionProjects', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pa.id,
        'name', pa.name,
        'stageId', pa.stage_id,
        'progress', pa.progress,
        'clientConnected', pa.client_connected,
        'pendingDecisions', pa.pending_decisions
      ) ORDER BY pa.pending_decisions DESC, pa.name)
      FROM project_attention AS pa
    ), '[]'::jsonb),
    'topDesigners', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', dr.id,
        'name', dr.name,
        'totalProjects', dr.total_projects,
        'activeProjects', dr.active_projects,
        'completedProjects', dr.completed_projects,
        'connectedProjects', dr.connected_projects
      ) ORDER BY dr.active_projects DESC, dr.total_projects DESC, dr.name)
      FROM designer_ranking AS dr
    ), '[]'::jsonb),
    'operations', jsonb_build_object(
      'pendingDeletionRequests', CASE WHEN v_role = 'ADMIN' THEN (SELECT count(*) FROM public.deletion_requests WHERE status = 'pending') ELSE 0 END,
      'unreadSupportMessages', CASE WHEN v_role = 'ADMIN' THEN (
        SELECT count(*) FROM public.support_messages WHERE sender_type <> 'admin' AND is_read = false
      ) ELSE 0 END
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_analytics() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_workspace_analytics() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_analytics() TO authenticated;

COMMENT ON FUNCTION public.get_workspace_analytics() IS
  'Returns role-scoped aggregate workspace analytics. ADMIN sees the service; DESIGNER sees own or same-organization projects. No contact data is returned.';
