-- Only platform designers (or administrators) may create projects.
-- A client must not be able to become a project designer by submitting their
-- own auth.uid() as designer_id directly to PostgREST.

DROP POLICY IF EXISTS projects_restrict_to_members ON public.projects;
CREATE POLICY projects_restrict_to_members
  ON public.projects
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.staff_can_touch_project(id))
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
    OR public.staff_can_touch_project(id)
  );

CREATE OR REPLACE FUNCTION public.protect_project_parties()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF public.is_platform_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.designer_id IS DISTINCT FROM OLD.designer_id
       OR NEW.client_id IS DISTINCT FROM OLD.client_id
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
      IF OLD.designer_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Стороны проекта может менять ведущий дизайнер или администратор';
      END IF;
    END IF;
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
      IF NEW.organization_id IS NOT NULL
         AND NEW.organization_id IS DISTINCT FROM public.current_org_id() THEN
        RAISE EXCEPTION 'Нельзя присвоить проект чужой организации';
      END IF;
      IF OLD.organization_id IS NOT NULL
         AND NEW.organization_id IS NULL
         AND NOT public.is_org_director(OLD.organization_id) THEN
        RAISE EXCEPTION 'Отвязать проект от студии может директор';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.designer_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Проект создаётся только для собственной учётной записи дизайнера';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles actor
      WHERE actor.id = auth.uid()
        AND upper(actor.role) = 'DESIGNER'
    ) THEN
      RAISE EXCEPTION 'Создавать проекты может только дизайнер';
    END IF;
    IF NEW.organization_id IS NOT NULL
       AND NEW.organization_id IS DISTINCT FROM public.current_org_id() THEN
      RAISE EXCEPTION 'Нельзя создать проект в чужой организации';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_project_parties() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
