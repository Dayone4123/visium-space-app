-- Превью инвайта без сессии, чтение коллег, сотрудник всегда DESIGNER.

CREATE OR REPLACE FUNCTION public.preview_invite(p_token text)
RETURNS TABLE (
  email text,
  role public.org_role,
  organization_name text,
  expires_at timestamptz,
  status public.invite_status
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    i.email,
    i.role,
    o.name,
    i.expires_at,
    CASE
      WHEN i.status = 'PENDING' AND i.expires_at <= now() THEN 'EXPIRED'::public.invite_status
      ELSE i.status
    END
  FROM public.invites i
  JOIN public.organizations o ON o.id = i.organization_id
  WHERE i.token = p_token
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.preview_invite(text) TO anon, authenticated;

DROP POLICY IF EXISTS "org_members_read_colleagues" ON public.profiles;
CREATE POLICY "org_members_read_colleagues"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      organization_id IS NOT NULL
      AND organization_id = public.current_org_id()
    )
  );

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
  my_org uuid;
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

  SELECT lower(email), organization_id INTO my_email, my_org
  FROM public.profiles
  WHERE id = uid;

  IF my_email IS NULL THEN
    my_email := lower(COALESCE(auth.jwt() ->> 'email', ''));
  END IF;

  IF my_email IS DISTINCT FROM lower(inv.email) THEN
    RAISE EXCEPTION 'Это приглашение выдано на другой email';
  END IF;

  IF inv.status = 'ACCEPTED' AND my_org IS NOT DISTINCT FROM inv.organization_id THEN
    RETURN inv.organization_id;
  END IF;

  IF inv.status = 'EXPIRED' OR inv.expires_at <= now() THEN
    UPDATE public.invites SET status = 'EXPIRED' WHERE id = inv.id AND status = 'PENDING';
    RAISE EXCEPTION 'Срок приглашения истёк';
  END IF;

  IF inv.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Приглашение уже использовано';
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
  IF NEW.role IS NULL OR NEW.role NOT ILIKE 'admin' THEN
    NEW.role := 'DESIGNER';
  END IF;

  UPDATE public.invites SET status = 'ACCEPTED' WHERE id = inv.id;
  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
