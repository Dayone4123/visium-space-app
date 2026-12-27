-- Пауза 3 дня перед удалением студии; журнал без обязательной организации;
-- независимые этапы «Ход работы» на проекте.

-- ---------------------------------------------------------------------------
-- 1. Организации: заявка на удаление
-- ---------------------------------------------------------------------------

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS deletion_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS deletion_requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.organizations.deletion_scheduled_at IS 'Не раньше этого момента директор (или участник) может завершить удаление. Пауза 3 дня.';

CREATE OR REPLACE FUNCTION public.protect_org_deletion_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('vizium.allow_org_delete', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.deletion_requested_at IS DISTINCT FROM OLD.deletion_requested_at
     OR NEW.deletion_scheduled_at IS DISTINCT FROM OLD.deletion_scheduled_at
     OR NEW.deletion_requested_by IS DISTINCT FROM OLD.deletion_requested_by THEN
    RAISE EXCEPTION 'Удаление студии только через запрос с паузой 3 дня';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organizations_protect_deletion ON public.organizations;
CREATE TRIGGER organizations_protect_deletion
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_org_deletion_fields();

-- ---------------------------------------------------------------------------
-- 2. Журнал: организация необязательна, при удалении студии строки остаются
-- ---------------------------------------------------------------------------

ALTER TABLE public.activity_logs
  ALTER COLUMN organization_id DROP NOT NULL;

DO $$
DECLARE
  fk_name text;
BEGIN
  SELECT conname INTO fk_name
  FROM pg_constraint
  WHERE conrelid = 'public.activity_logs'::regclass
    AND contype = 'f'
    AND pg_get_constraintdef(oid) ILIKE '%organization_id%';
  IF fk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.activity_logs DROP CONSTRAINT %I', fk_name);
  END IF;
END $$;

ALTER TABLE public.activity_logs
  ADD CONSTRAINT activity_logs_organization_id_fkey
  FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE SET NULL;

DROP POLICY IF EXISTS "activity_logs_select" ON public.activity_logs;
CREATE POLICY "activity_logs_select"
  ON public.activity_logs
  FOR SELECT
  TO authenticated
  USING (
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
  );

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
            OR public.is_org_member(p.organization_id)
          )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Этапы хода работы — набор отмеченных, не «всё до текущей»
-- ---------------------------------------------------------------------------

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS workflow_completed jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$ BEGIN
  ALTER TABLE public.projects
    ADD CONSTRAINT projects_workflow_completed_array CHECK (jsonb_typeof(workflow_completed) = 'array');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- 4. RPC удаления студии
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.request_organization_deletion()
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  org_id uuid;
  scheduled timestamptz;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT organization_id INTO org_id
  FROM public.profiles
  WHERE id = uid;

  IF org_id IS NULL OR NOT public.is_org_director(org_id) THEN
    RAISE EXCEPTION 'Удалить студию может только директор, который её создал';
  END IF;

  SELECT deletion_scheduled_at INTO scheduled
  FROM public.organizations
  WHERE id = org_id;

  IF scheduled IS NOT NULL THEN
    RETURN scheduled;
  END IF;

  scheduled := now() + interval '3 days';
  PERFORM set_config('vizium.allow_org_delete', 'on', true);

  UPDATE public.organizations
  SET
    deletion_requested_at = now(),
    deletion_scheduled_at = scheduled,
    deletion_requested_by = uid
  WHERE id = org_id;

  INSERT INTO public.activity_logs (organization_id, user_id, action, entity_type, entity_id, details)
  VALUES (org_id, uid, 'REQUEST_ORG_DELETE', 'ORGANIZATION', org_id::text, jsonb_build_object('scheduled_at', scheduled));

  RETURN scheduled;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_organization_deletion()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  org_id uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT organization_id INTO org_id
  FROM public.profiles
  WHERE id = uid;

  IF org_id IS NULL OR NOT public.is_org_director(org_id) THEN
    RAISE EXCEPTION 'Отменить удаление может только директор студии';
  END IF;

  PERFORM set_config('vizium.allow_org_delete', 'on', true);

  UPDATE public.organizations
  SET
    deletion_requested_at = NULL,
    deletion_scheduled_at = NULL,
    deletion_requested_by = NULL
  WHERE id = org_id;

  INSERT INTO public.activity_logs (organization_id, user_id, action, entity_type, entity_id, details)
  VALUES (org_id, uid, 'CANCEL_ORG_DELETE', 'ORGANIZATION', org_id::text, '{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_organization_deletion()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  org_id uuid;
  scheduled timestamptz;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT organization_id INTO org_id
  FROM public.profiles
  WHERE id = uid;

  IF org_id IS NULL OR NOT public.is_org_member(org_id) THEN
    RETURN false;
  END IF;

  SELECT deletion_scheduled_at INTO scheduled
  FROM public.organizations
  WHERE id = org_id;

  IF scheduled IS NULL THEN
    RETURN false;
  END IF;

  IF scheduled > now() THEN
    RETURN false;
  END IF;

  -- Проекты остаются у дизайнера (designer_id). organization_id снимаем явно.
  UPDATE public.projects
  SET organization_id = NULL
  WHERE organization_id = org_id;

  UPDATE public.activity_logs
  SET organization_id = NULL
  WHERE organization_id = org_id;

  PERFORM set_config('vizium.allow_org_assign', 'on', true);
  UPDATE public.profiles
  SET
    organization_id = NULL,
    org_role = NULL,
    permissions = '[]'::jsonb
  WHERE organization_id = org_id;

  DELETE FROM public.organizations WHERE id = org_id;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.request_organization_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_organization_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_organization_deletion() TO authenticated;

NOTIFY pgrst, 'reload schema';
