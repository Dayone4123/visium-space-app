-- IDOR / эскалация: клиент не может стать ADMIN или ORG_DIRECTOR через REST.
-- Инвайт LEAD_DESIGNER не может выдать роль директора.
-- Доступ к projects/files режется по staff_can_touch_project даже если старые политики слишком широкие.

CREATE OR REPLACE FUNCTION public.protect_profile_org_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('vizium.allow_org_assign', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Платформенную роль меняет только администратор';
    END IF;
  END IF;

  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.org_role IS DISTINCT FROM OLD.org_role
     OR NEW.permissions IS DISTINCT FROM OLD.permissions THEN
    IF NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Поля организации может менять только директор через инвайт или администратор платформы';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_profile_insert_role()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('vizium.allow_org_assign', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF NEW.role ILIKE 'admin' THEN
    NEW.role := 'CLIENT';
  ELSIF NEW.role ILIKE 'designer' THEN
    NEW.role := 'DESIGNER';
  ELSE
    NEW.role := 'CLIENT';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_protect_insert_role ON public.profiles;
CREATE TRIGGER profiles_protect_insert_role
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_insert_role();

CREATE OR REPLACE FUNCTION public.protect_invite_privilege()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF public.is_platform_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.organization_id IS DISTINCT FROM public.current_org_id() THEN
    RAISE EXCEPTION 'Инвайт только в свою организацию';
  END IF;

  IF NOT public.can_manage_org_invites(NEW.organization_id) THEN
    RAISE EXCEPTION 'Нет права выдавать приглашения';
  END IF;

  IF NEW.role = 'ORG_DIRECTOR' AND NOT public.is_org_director(NEW.organization_id) THEN
    RAISE EXCEPTION 'Роль директора студии может выдать только директор';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS invites_protect_privilege ON public.invites;
CREATE TRIGGER invites_protect_privilege
  BEFORE INSERT OR UPDATE ON public.invites
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_invite_privilege();

DROP POLICY IF EXISTS "invites_insert" ON public.invites;
CREATE POLICY "invites_insert"
  ON public.invites
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_admin()
    OR (
      public.can_manage_org_invites(organization_id)
      AND organization_id = public.current_org_id()
      AND (
        role <> 'ORG_DIRECTOR'
        OR public.is_org_director(organization_id)
      )
    )
  );

DROP POLICY IF EXISTS "invites_update" ON public.invites;
CREATE POLICY "invites_update"
  ON public.invites
  FOR UPDATE
  TO authenticated
  USING (
    public.is_platform_admin()
    OR public.can_manage_org_invites(organization_id)
  )
  WITH CHECK (
    public.is_platform_admin()
    OR (
      public.can_manage_org_invites(organization_id)
      AND organization_id = public.current_org_id()
      AND (
        role <> 'ORG_DIRECTOR'
        OR public.is_org_director(organization_id)
      )
    )
  );

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin"
  ON public.profiles
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS "projects_restrict_to_members" ON public.projects;
CREATE POLICY "projects_restrict_to_members"
  ON public.projects
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.staff_can_touch_project(id))
  WITH CHECK (
    public.is_platform_admin()
    OR designer_id = auth.uid()
    OR public.staff_can_touch_project(id)
  );

DROP POLICY IF EXISTS "files_restrict_to_project_members" ON public.files;
CREATE POLICY "files_restrict_to_project_members"
  ON public.files
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.staff_can_touch_project(project_id))
  WITH CHECK (public.staff_can_touch_project(project_id));

CREATE OR REPLACE FUNCTION public.protect_project_parties()
RETURNS trigger
LANGUAGE plpgsql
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
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.designer_id IS DISTINCT FROM auth.uid() AND NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Проект создаёт только дизайнер своей учётки';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS projects_protect_parties ON public.projects;
CREATE TRIGGER projects_protect_parties
  BEFORE INSERT OR UPDATE ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_project_parties();
