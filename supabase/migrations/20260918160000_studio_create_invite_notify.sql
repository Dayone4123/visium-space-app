-- Wave 4C1: studio create / invite send / invite accept Telegram event markers.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. Does not backfill historical activity_logs.
-- Does not embed service_role / JWT secrets. No pg_net.

-- ---------------------------------------------------------------------------
-- 1. Marked event uniqueness (historical unmarked rows do not conflict)
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS activity_logs_marked_accept_invite_uidx
  ON public.activity_logs (entity_id)
  WHERE action = 'ACCEPT_INVITE'
    AND details->>'telegram_event_version' = '1';

CREATE UNIQUE INDEX IF NOT EXISTS activity_logs_marked_create_org_uidx
  ON public.activity_logs (entity_id)
  WHERE action = 'CREATE_ORGANIZATION'
    AND details->>'telegram_event_version' = '1';

COMMENT ON INDEX public.activity_logs_marked_accept_invite_uidx IS
  'Wave 4C1: one telegram_event_version=1 ACCEPT_INVITE log per invite.id. Unmarked historical logs are excluded.';
COMMENT ON INDEX public.activity_logs_marked_create_org_uidx IS
  'Wave 4C1: one telegram_event_version=1 CREATE_ORGANIZATION log per organization.id. Unmarked historical logs are excluded.';

-- Authenticated journal INSERT stays. Marked telegram events are SECURITY DEFINER only.
DROP POLICY IF EXISTS "activity_logs_insert" ON public.activity_logs;
CREATE POLICY "activity_logs_insert"
  ON public.activity_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND NOT public.is_platform_admin()
    AND COALESCE(details->>'telegram_event_version', '') = ''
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

REVOKE UPDATE, DELETE ON TABLE public.activity_logs FROM anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.activity_logs TO authenticated;

-- Invite create/resend must go through RPCs. Preserve revoke DELETE and column SELECT.
REVOKE INSERT, UPDATE ON TABLE public.invites FROM anon, authenticated;
GRANT DELETE ON TABLE public.invites TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Marked ACCEPT_INVITE helper — snapshot recipient + studio name
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_marked_accept_invite_event(
  p_organization_id uuid,
  p_user_id uuid,
  p_invite_id uuid,
  p_role public.org_role
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  log_id uuid;
  director_id uuid;
  studio_name text;
BEGIN
  SELECT pr.id INTO director_id
  FROM public.profiles pr
  WHERE pr.organization_id = p_organization_id
    AND pr.org_role = 'ORG_DIRECTOR'
    AND pr.id IS DISTINCT FROM p_user_id
  ORDER BY pr.id ASC
  LIMIT 1;

  SELECT o.name INTO studio_name
  FROM public.organizations o
  WHERE o.id = p_organization_id;

  INSERT INTO public.activity_logs (
    organization_id,
    user_id,
    action,
    entity_type,
    entity_id,
    details
  ) VALUES (
    p_organization_id,
    p_user_id,
    'ACCEPT_INVITE',
    'INVITE',
    p_invite_id::text,
    jsonb_strip_nulls(
      jsonb_build_object(
        'role', p_role,
        'telegram_event_version', 1,
        'telegram_recipient_user_id', director_id,
        'studio_name', NULLIF(btrim(COALESCE(studio_name, '')), '')
      )
    )
  )
  RETURNING id INTO log_id;
  RETURN log_id;
EXCEPTION
  WHEN unique_violation THEN
    SELECT al.id INTO log_id
    FROM public.activity_logs al
    WHERE al.action = 'ACCEPT_INVITE'
      AND al.entity_id = p_invite_id::text
      AND al.details->>'telegram_event_version' = '1'
    ORDER BY al.created_at ASC
    LIMIT 1;
    RETURN log_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_marked_accept_invite_event(uuid, uuid, uuid, public.org_role) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_marked_accept_invite_event(uuid, uuid, uuid, public.org_role) FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. create_organization — new logs carry telegram_event_version = 1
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
    jsonb_build_object(
      'name', btrim(p_name),
      'telegram_event_version', 1
    )
  );

  RETURN new_org_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Invite send / resend RPCs (hash-at-rest; raw token never stored)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.send_organization_invite(
  p_organization_id uuid,
  p_email text,
  p_role public.org_role,
  p_permissions jsonb,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  uid uuid := auth.uid();
  inv public.invites%ROWTYPE;
  log_id uuid;
  email_norm text;
  perms jsonb;
  hash_norm text;
  studio_name text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  IF p_organization_id IS NULL THEN
    RAISE EXCEPTION 'Не указана организация';
  END IF;

  hash_norm := lower(btrim(COALESCE(p_token_hash, '')));
  IF hash_norm !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Некорректный токен приглашения';
  END IF;

  email_norm := lower(btrim(COALESCE(p_email, '')));
  IF email_norm !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Укажите рабочий email сотрудника';
  END IF;

  IF p_role NOT IN ('ORG_DIRECTOR', 'LEAD_DESIGNER', 'EMPLOYEE') THEN
    RAISE EXCEPTION 'Некорректная роль приглашения';
  END IF;

  perms := COALESCE(p_permissions, '[]'::jsonb);
  IF jsonb_typeof(perms) <> 'array' THEN
    RAISE EXCEPTION 'Некорректные права приглашения';
  END IF;

  IF NOT public.is_platform_admin() THEN
    IF p_organization_id IS DISTINCT FROM public.current_org_id() THEN
      RAISE EXCEPTION 'Инвайт только в свою организацию';
    END IF;
    IF NOT public.can_manage_org_invites(p_organization_id) THEN
      RAISE EXCEPTION 'Нет права выдавать приглашения';
    END IF;
    IF p_role = 'ORG_DIRECTOR' AND NOT public.is_org_director(p_organization_id) THEN
      RAISE EXCEPTION 'Роль директора студии может выдать только директор';
    END IF;
  END IF;

  SELECT o.name INTO studio_name
  FROM public.organizations o
  WHERE o.id = p_organization_id;

  INSERT INTO public.invites (
    organization_id,
    email,
    role,
    permissions,
    token_hash,
    status,
    expires_at
  ) VALUES (
    p_organization_id,
    email_norm,
    p_role,
    perms,
    hash_norm,
    'PENDING',
    now() + interval '7 days'
  )
  RETURNING * INTO inv;

  INSERT INTO public.activity_logs (
    organization_id,
    user_id,
    action,
    entity_type,
    entity_id,
    details
  ) VALUES (
    inv.organization_id,
    uid,
    'SEND_ORG_INVITE',
    'INVITE',
    inv.id::text,
    jsonb_build_object(
      'telegram_event_version', 1,
      'role', inv.role,
      'studio_name', NULLIF(btrim(COALESCE(studio_name, '')), '')
    )
  )
  RETURNING id INTO log_id;

  RETURN jsonb_build_object(
    'id', inv.id,
    'organization_id', inv.organization_id,
    'email', inv.email,
    'role', inv.role,
    'permissions', inv.permissions,
    'status', inv.status,
    'expires_at', inv.expires_at,
    'created_at', inv.created_at,
    'event_id', log_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.resend_organization_invite(
  p_invite_id uuid,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  uid uuid := auth.uid();
  inv public.invites%ROWTYPE;
  log_id uuid;
  hash_norm text;
  studio_name text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  IF p_invite_id IS NULL THEN
    RAISE EXCEPTION 'Не указано приглашение';
  END IF;

  hash_norm := lower(btrim(COALESCE(p_token_hash, '')));
  IF hash_norm !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Некорректный токен приглашения';
  END IF;

  SELECT * INTO inv
  FROM public.invites
  WHERE id = p_invite_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Приглашение не найдено';
  END IF;

  IF inv.status = 'ACCEPTED' THEN
    RAISE EXCEPTION 'Приглашение уже использовано';
  END IF;

  IF NOT public.is_platform_admin() THEN
    IF inv.organization_id IS DISTINCT FROM public.current_org_id() THEN
      RAISE EXCEPTION 'Инвайт только в свою организацию';
    END IF;
    IF NOT public.can_manage_org_invites(inv.organization_id) THEN
      RAISE EXCEPTION 'Нет права выдавать приглашения';
    END IF;
  END IF;

  SELECT o.name INTO studio_name
  FROM public.organizations o
  WHERE o.id = inv.organization_id;

  UPDATE public.invites
  SET
    token_hash = hash_norm,
    status = 'PENDING',
    expires_at = now() + interval '7 days'
  WHERE id = inv.id
  RETURNING * INTO inv;

  INSERT INTO public.activity_logs (
    organization_id,
    user_id,
    action,
    entity_type,
    entity_id,
    details
  ) VALUES (
    inv.organization_id,
    uid,
    'SEND_ORG_INVITE',
    'INVITE',
    inv.id::text,
    jsonb_build_object(
      'telegram_event_version', 1,
      'role', inv.role,
      'studio_name', NULLIF(btrim(COALESCE(studio_name, '')), '')
    )
  )
  RETURNING id INTO log_id;

  RETURN jsonb_build_object(
    'id', inv.id,
    'organization_id', inv.organization_id,
    'email', inv.email,
    'role', inv.role,
    'permissions', inv.permissions,
    'status', inv.status,
    'expires_at', inv.expires_at,
    'created_at', inv.created_at,
    'event_id', log_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.send_organization_invite(uuid, text, public.org_role, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resend_organization_invite(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_organization_invite(uuid, text, public.org_role, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resend_organization_invite(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Invite accept — RPC + AFTER INSERT trigger (profile row exists first)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.accept_invite(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  uid uuid := auth.uid();
  inv public.invites%ROWTYPE;
  my_email text;
  my_org uuid;
  lookup_hash text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  lookup_hash := public.invite_token_sha256(p_token);

  SELECT * INTO inv
  FROM public.invites
  WHERE token_hash = lookup_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Приглашение не найдено или уже использовано';
  END IF;

  SELECT lower(email), organization_id INTO my_email, my_org
  FROM public.profiles
  WHERE id = uid;

  IF my_email IS NULL THEN
    my_email := lower(COALESCE(auth.jwt() ->> 'email', ''));
  END IF;

  IF my_email IS DISTINCT FROM lower(inv.email) THEN
    RAISE EXCEPTION 'Это приглашение выдано на другой email';
  END IF;

  IF inv.status = 'EXPIRED' OR inv.expires_at <= now() THEN
    UPDATE public.invites
    SET
      status = 'EXPIRED',
      token_hash = NULL
    WHERE id = inv.id AND status = 'PENDING';
    RAISE EXCEPTION 'Срок приглашения истёк';
  END IF;

  IF inv.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Приглашение не найдено или уже использовано';
  END IF;

  PERFORM set_config('vizium.allow_org_assign', 'on', true);

  UPDATE public.profiles
  SET
    organization_id = inv.organization_id,
    org_role = inv.role,
    permissions = inv.permissions,
    role = CASE WHEN role ILIKE 'admin' THEN role ELSE 'DESIGNER' END,
    email = COALESCE(email, inv.email)
  WHERE id = uid;

  UPDATE public.invites
  SET
    status = 'ACCEPTED',
    token_hash = NULL,
    accepted_at = now()
  WHERE id = inv.id;

  PERFORM public.record_marked_accept_invite_event(
    inv.organization_id,
    uid,
    inv.id,
    inv.role
  );

  RETURN inv.organization_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_pending_invite_on_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  inv public.invites%ROWTYPE;
  invite_id uuid;
BEGIN
  PERFORM set_config('vizium.pending_accept_invite_id', '', true);

  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT i.id INTO invite_id
  FROM public.invites i
  WHERE i.status = 'PENDING'
    AND i.expires_at > now()
    AND lower(i.email) = lower(NEW.email)
  ORDER BY i.created_at DESC
  LIMIT 1;

  IF invite_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO inv
  FROM public.invites
  WHERE id = invite_id
  FOR UPDATE;

  IF NOT FOUND OR inv.status <> 'PENDING' OR inv.expires_at <= now() THEN
    RETURN NEW;
  END IF;

  NEW.organization_id := inv.organization_id;
  NEW.org_role := inv.role;
  NEW.permissions := inv.permissions;
  IF NEW.role IS NULL OR NEW.role NOT ILIKE 'admin' THEN
    NEW.role := 'DESIGNER';
  END IF;

  UPDATE public.invites
  SET
    status = 'ACCEPTED',
    token_hash = NULL,
    accepted_at = now()
  WHERE id = inv.id;

  PERFORM set_config('vizium.pending_accept_invite_id', inv.id::text, true);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_pending_invite_accept_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  invite_id uuid;
  inv public.invites%ROWTYPE;
  raw text;
BEGIN
  raw := nullif(current_setting('vizium.pending_accept_invite_id', true), '');
  PERFORM set_config('vizium.pending_accept_invite_id', '', true);
  IF raw IS NULL THEN
    RETURN NEW;
  END IF;

  BEGIN
    invite_id := raw::uuid;
  EXCEPTION
    WHEN invalid_text_representation THEN
      RETURN NEW;
  END;

  SELECT * INTO inv
  FROM public.invites
  WHERE id = invite_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  PERFORM public.record_marked_accept_invite_event(
    COALESCE(inv.organization_id, NEW.organization_id),
    NEW.id,
    inv.id,
    inv.role
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_apply_pending_invite ON public.profiles;
CREATE TRIGGER profiles_apply_pending_invite
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_pending_invite_on_profile();

DROP TRIGGER IF EXISTS profiles_record_accept_invite_notify ON public.profiles;
CREATE TRIGGER profiles_record_accept_invite_notify
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.record_pending_invite_accept_notify();

REVOKE ALL ON FUNCTION public.accept_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;
REVOKE ALL ON FUNCTION public.record_pending_invite_accept_notify() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_pending_invite_accept_notify() FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
