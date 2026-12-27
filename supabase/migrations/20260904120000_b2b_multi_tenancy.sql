-- B2B multi-tenancy: организации, орг-роли, инвайты, журнал действий, безопасное удаление файлов.
-- ORM в проекте нет: схема живёт в raw SQL (Supabase/Postgres). Пользователь = public.profiles.
--
-- Совместимость с текущим SPA:
--   profiles.role (ADMIN | DESIGNER | CLIENT) — платформенная роль для дашбордов. НЕ трогаем.
--   profiles.org_role — роль внутри организации (ORG_DIRECTOR | LEAD_DESIGNER | EMPLOYEE | CLIENT).
--   files.status / approval_status — согласование сдачи с заказчиком. НЕ переиспользуем.
--   files.lifecycle_status — жизненный цикл объекта (ACTIVE | PENDING_DELETION).
--   deletion_requests — право на забвение (152-ФЗ), не удаление файлов проекта.

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE public.org_role AS ENUM (
    'ORG_DIRECTOR',
    'LEAD_DESIGNER',
    'EMPLOYEE',
    'CLIENT'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.invite_status AS ENUM (
    'PENDING',
    'ACCEPTED',
    'EXPIRED'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.file_lifecycle_status AS ENUM (
    'ACTIVE',
    'PENDING_DELETION'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Organization
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  inn text,
  legal_address text,
  bank_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organizations_name_len CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT organizations_inn_format CHECK (
    inn IS NULL OR inn ~ '^\d{10}$' OR inn ~ '^\d{12}$'
  ),
  CONSTRAINT organizations_bank_details_object CHECK (jsonb_typeof(bank_details) = 'object')
);

COMMENT ON TABLE public.organizations IS 'B2B-тенант: юрлицо / ИП студии.';
COMMENT ON COLUMN public.organizations.inn IS 'ИНН: 10 цифр (юрлицо) или 12 (ИП).';
COMMENT ON COLUMN public.organizations.bank_details IS 'Реквизиты: {bik, account, corrAccount, bankName, ...}.';

CREATE UNIQUE INDEX IF NOT EXISTS organizations_inn_unique
  ON public.organizations (inn)
  WHERE inn IS NOT NULL;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organizations_set_updated_at ON public.organizations;
CREATE TRIGGER organizations_set_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. User (profiles): связь с организацией, орг-роль, permissions
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS org_role public.org_role,
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_permissions_is_array
    CHECK (jsonb_typeof(permissions) = 'array');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_staff_must_belong_to_org
    CHECK (
      org_role IS NULL
      OR org_role = 'CLIENT'
      OR organization_id IS NOT NULL
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS profiles_organization_id_idx
  ON public.profiles (organization_id);

CREATE INDEX IF NOT EXISTS profiles_org_role_idx
  ON public.profiles (org_role);

COMMENT ON COLUMN public.profiles.role IS 'Платформенная роль SPA: ADMIN | DESIGNER | CLIENT.';
COMMENT ON COLUMN public.profiles.org_role IS 'Роль в организации. Nullable: заказчик может быть без тенанта.';
COMMENT ON COLUMN public.profiles.permissions IS 'Гранулярные права сотрудника, например ["view:contract","edit:visuals"].';

-- Проекты тоже принадлежат тенанту (иначе audit/файлы не режутся по организации).
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS projects_organization_id_idx
  ON public.projects (organization_id);

CREATE OR REPLACE FUNCTION public.stamp_project_organization()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.organization_id IS NULL THEN
    SELECT p.organization_id
      INTO NEW.organization_id
    FROM public.profiles p
    WHERE p.id = NEW.designer_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS projects_stamp_organization ON public.projects;
CREATE TRIGGER projects_stamp_organization
  BEFORE INSERT ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.stamp_project_organization();

-- ---------------------------------------------------------------------------
-- 4. Invite
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.org_role NOT NULL,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  token text NOT NULL,
  status public.invite_status NOT NULL DEFAULT 'PENDING',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invites_email_format CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT invites_permissions_is_array CHECK (jsonb_typeof(permissions) = 'array'),
  CONSTRAINT invites_token_len CHECK (char_length(token) >= 32),
  CONSTRAINT invites_staff_role CHECK (role IN ('ORG_DIRECTOR', 'LEAD_DESIGNER', 'EMPLOYEE'))
);

COMMENT ON TABLE public.invites IS 'Приглашение сотрудника директором. Заказчики сюда не входят.';
COMMENT ON COLUMN public.invites.token IS 'Уникальный секрет для ссылки /#/invite/<token>. Хранить как opaque hash/hex.';

CREATE UNIQUE INDEX IF NOT EXISTS invites_token_unique ON public.invites (token);
CREATE INDEX IF NOT EXISTS invites_organization_id_idx ON public.invites (organization_id);
CREATE INDEX IF NOT EXISTS invites_email_idx ON public.invites (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS invites_pending_email_per_org
  ON public.invites (organization_id, lower(email))
  WHERE status = 'PENDING';

-- ---------------------------------------------------------------------------
-- 5. ActivityLog
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_logs_action_len CHECK (char_length(action) BETWEEN 1 AND 80),
  CONSTRAINT activity_logs_entity_type_len CHECK (char_length(entity_type) BETWEEN 1 AND 80),
  CONSTRAINT activity_logs_details_object CHECK (jsonb_typeof(details) = 'object')
);

COMMENT ON TABLE public.activity_logs IS 'Журнал действий сотрудников. Не путать с admin_audit_log (152-ФЗ / админка).';
COMMENT ON COLUMN public.activity_logs.action IS 'Например UPLOAD_FILE, REQUEST_DELETE, UPDATE_STATUS.';
COMMENT ON COLUMN public.activity_logs.entity_type IS 'Например VISUALIZATION, CONTRACT, PROJECT.';

CREATE INDEX IF NOT EXISTS activity_logs_org_created_idx
  ON public.activity_logs (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_logs_project_idx
  ON public.activity_logs (project_id, created_at DESC)
  WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS activity_logs_user_idx
  ON public.activity_logs (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Approval workflow: безопасное удаление файлов проекта
--    Одна таблица files покрывает чертежи, визуализации, договоры (поле tab_id).
-- ---------------------------------------------------------------------------

ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS lifecycle_status public.file_lifecycle_status NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS deletion_requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE public.files
    ADD CONSTRAINT files_deletion_request_consistent CHECK (
      (lifecycle_status = 'ACTIVE' AND deletion_requested_by IS NULL)
      OR (lifecycle_status = 'PENDING_DELETION' AND deletion_requested_by IS NOT NULL)
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS files_pending_deletion_idx
  ON public.files (project_id, deletion_requested_by)
  WHERE lifecycle_status = 'PENDING_DELETION';

COMMENT ON COLUMN public.files.lifecycle_status IS 'ACTIVE или PENDING_DELETION. Не путать с files.status (согласование заказчиком).';
COMMENT ON COLUMN public.files.deletion_requested_by IS 'Линейный сотрудник, запросивший удаление. Директор подтверждает отдельно.';

-- ---------------------------------------------------------------------------
-- 7. Helpers (SECURITY DEFINER — без рекурсии RLS)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = auth.uid()
      AND pr.role ILIKE 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT organization_id
  FROM public.profiles
  WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_org_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = auth.uid()
      AND pr.organization_id = p_org_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_director(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = auth.uid()
      AND pr.organization_id = p_org_id
      AND pr.org_role = 'ORG_DIRECTOR'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_org_invites(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = auth.uid()
      AND pr.organization_id = p_org_id
      AND pr.org_role IN ('ORG_DIRECTOR', 'LEAD_DESIGNER')
  );
$$;

-- Поля тенанта нельзя менять с клиента (иначе сотрудник назначит себя директором).
CREATE OR REPLACE FUNCTION public.protect_profile_org_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('vizium.allow_org_assign', true) = 'on' THEN
    RETURN NEW;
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

DROP TRIGGER IF EXISTS profiles_protect_org_fields ON public.profiles;
CREATE TRIGGER profiles_protect_org_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_org_fields();

-- ---------------------------------------------------------------------------
-- 8. RPC: создать организацию и принять инвайт
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_organization(
  p_name text,
  p_inn text DEFAULT NULL,
  p_legal_address text DEFAULT NULL,
  p_bank_details jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  new_org_id uuid;
  my_role text;
  my_org uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT role, organization_id INTO my_role, my_org
  FROM public.profiles
  WHERE id = uid;

  IF my_org IS NOT NULL THEN
    RAISE EXCEPTION 'Вы уже состоите в организации';
  END IF;

  IF my_role IS NULL OR (my_role NOT ILIKE 'designer' AND my_role NOT ILIKE 'admin') THEN
    RAISE EXCEPTION 'Организацию может создать дизайнер или администратор';
  END IF;

  INSERT INTO public.organizations (name, inn, legal_address, bank_details)
  VALUES (
    btrim(p_name),
    NULLIF(btrim(COALESCE(p_inn, '')), ''),
    NULLIF(btrim(COALESCE(p_legal_address, '')), ''),
    COALESCE(p_bank_details, '{}'::jsonb)
  )
  RETURNING id INTO new_org_id;

  PERFORM set_config('vizium.allow_org_assign', 'on', true);

  UPDATE public.profiles
  SET
    organization_id = new_org_id,
    org_role = 'ORG_DIRECTOR',
    permissions = '[]'::jsonb
  WHERE id = uid;

  INSERT INTO public.activity_logs (organization_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    new_org_id,
    uid,
    'CREATE_ORGANIZATION',
    'ORGANIZATION',
    new_org_id::text,
    jsonb_build_object('name', btrim(p_name))
  );

  RETURN new_org_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_invite(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  inv public.invites%ROWTYPE;
  my_email text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT * INTO inv
  FROM public.invites
  WHERE token = p_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Приглашение не найдено';
  END IF;

  IF inv.status = 'EXPIRED' OR inv.expires_at <= now() THEN
    UPDATE public.invites SET status = 'EXPIRED' WHERE id = inv.id AND status = 'PENDING';
    RAISE EXCEPTION 'Срок приглашения истёк';
  END IF;

  IF inv.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Приглашение уже использовано';
  END IF;

  SELECT lower(email) INTO my_email FROM public.profiles WHERE id = uid;
  IF my_email IS DISTINCT FROM lower(inv.email) THEN
    RAISE EXCEPTION 'Это приглашение выдано на другой email';
  END IF;

  PERFORM set_config('vizium.allow_org_assign', 'on', true);

  UPDATE public.profiles
  SET
    organization_id = inv.organization_id,
    org_role = inv.role,
    permissions = inv.permissions
  WHERE id = uid;

  UPDATE public.invites
  SET status = 'ACCEPTED'
  WHERE id = inv.id;

  INSERT INTO public.activity_logs (organization_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    inv.organization_id,
    uid,
    'ACCEPT_INVITE',
    'INVITE',
    inv.id::text,
    jsonb_build_object('role', inv.role)
  );

  RETURN inv.organization_id;
END;
$$;

-- Если профиль создали после инвайта — сразу привязать.
CREATE OR REPLACE FUNCTION public.apply_pending_invite_on_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv public.invites%ROWTYPE;
BEGIN
  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO inv
  FROM public.invites
  WHERE status = 'PENDING'
    AND expires_at > now()
    AND lower(email) = lower(NEW.email)
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  NEW.organization_id := inv.organization_id;
  NEW.org_role := inv.role;
  NEW.permissions := inv.permissions;

  UPDATE public.invites SET status = 'ACCEPTED' WHERE id = inv.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_apply_pending_invite ON public.profiles;
CREATE TRIGGER profiles_apply_pending_invite
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_pending_invite_on_profile();

-- ---------------------------------------------------------------------------
-- 9. RLS
-- ---------------------------------------------------------------------------

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "organizations_select" ON public.organizations;
CREATE POLICY "organizations_select"
  ON public.organizations
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin() OR public.is_org_member(id));

DROP POLICY IF EXISTS "organizations_update" ON public.organizations;
CREATE POLICY "organizations_update"
  ON public.organizations
  FOR UPDATE
  TO authenticated
  USING (public.is_platform_admin() OR public.is_org_director(id))
  WITH CHECK (public.is_platform_admin() OR public.is_org_director(id));

DROP POLICY IF EXISTS "invites_select" ON public.invites;
CREATE POLICY "invites_select"
  ON public.invites
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR public.can_manage_org_invites(organization_id)
    OR (
      status = 'PENDING'
      AND lower(email) = lower((SELECT pr.email FROM public.profiles pr WHERE pr.id = auth.uid()))
    )
  );

DROP POLICY IF EXISTS "invites_insert" ON public.invites;
CREATE POLICY "invites_insert"
  ON public.invites
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_platform_admin()
    OR public.can_manage_org_invites(organization_id)
  );

DROP POLICY IF EXISTS "invites_update" ON public.invites;
CREATE POLICY "invites_update"
  ON public.invites
  FOR UPDATE
  TO authenticated
  USING (public.is_platform_admin() OR public.can_manage_org_invites(organization_id))
  WITH CHECK (public.is_platform_admin() OR public.can_manage_org_invites(organization_id));

DROP POLICY IF EXISTS "invites_delete" ON public.invites;
CREATE POLICY "invites_delete"
  ON public.invites
  FOR DELETE
  TO authenticated
  USING (public.is_platform_admin() OR public.is_org_director(organization_id));

DROP POLICY IF EXISTS "activity_logs_select" ON public.activity_logs;
CREATE POLICY "activity_logs_select"
  ON public.activity_logs
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin() OR public.is_org_member(organization_id));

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
        public.is_org_member(organization_id)
        AND organization_id = public.current_org_id()
      )
    )
  );

GRANT SELECT, UPDATE ON public.organizations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invites TO authenticated;
GRANT SELECT, INSERT ON public.activity_logs TO authenticated;

GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_org_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_director(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_org_invites(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_organization(text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;

GRANT USAGE ON TYPE public.org_role TO authenticated, anon;
GRANT USAGE ON TYPE public.invite_status TO authenticated, anon;
GRANT USAGE ON TYPE public.file_lifecycle_status TO authenticated, anon;

NOTIFY pgrst, 'reload schema';
