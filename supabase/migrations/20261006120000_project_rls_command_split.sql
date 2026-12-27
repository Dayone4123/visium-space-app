-- Split the project guard by SQL command. A single restrictive ALL policy
-- made INSERT ... RETURNING depend on a STABLE lookup of the row being
-- inserted and also treated clients as project editors.

CREATE OR REPLACE FUNCTION public.staff_can_manage_project(p_project_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.profiles actor ON actor.id = auth.uid()
    WHERE p.id = p_project_id
      AND (
        public.is_platform_admin()
        OR p.designer_id = auth.uid()
        OR (
          p.organization_id IS NOT NULL
          AND p.organization_id = actor.organization_id
          AND upper(actor.role) = 'DESIGNER'
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.staff_can_manage_project(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_can_manage_project(uuid) TO authenticated;

DROP POLICY IF EXISTS projects_restrict_to_members ON public.projects;
DROP POLICY IF EXISTS projects_restrict_select ON public.projects;
DROP POLICY IF EXISTS projects_restrict_insert ON public.projects;
DROP POLICY IF EXISTS projects_restrict_update ON public.projects;
DROP POLICY IF EXISTS projects_restrict_delete ON public.projects;

CREATE POLICY projects_restrict_select
  ON public.projects
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR designer_id = auth.uid()
    OR client_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.profiles actor
      WHERE actor.id = auth.uid()
        AND upper(actor.role) = 'DESIGNER'
        AND projects.organization_id IS NOT NULL
        AND projects.organization_id = actor.organization_id
    )
  );

CREATE POLICY projects_restrict_insert
  ON public.projects
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_admin()
    OR (
      designer_id = auth.uid()
      AND EXISTS (
        SELECT 1
        FROM public.profiles actor
        WHERE actor.id = auth.uid()
          AND upper(actor.role) = 'DESIGNER'
      )
    )
  );

CREATE POLICY projects_restrict_update
  ON public.projects
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (public.staff_can_manage_project(id))
  WITH CHECK (
    public.is_platform_admin()
    OR designer_id = auth.uid()
    OR public.staff_can_manage_project(id)
  );

CREATE POLICY projects_restrict_delete
  ON public.projects
  AS RESTRICTIVE
  FOR DELETE
  TO authenticated
  USING (public.staff_can_manage_project(id));

NOTIFY pgrst, 'reload schema';
