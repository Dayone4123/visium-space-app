-- WAVE 1 (additive): studio invite hash-at-rest alongside legacy token.
-- Idempotent: deploy-ui.yml may re-run this file.
--
-- This wave does NOT:
--   hash/null existing PENDING tokens;
--   DROP token;
--   hide token_hash from table-level SELECT;
--   install triggers that write-then-clear plaintext.
-- Legacy preview/accept keeps working via token = p_token
-- only when token_hash IS NULL.
--
-- WAVE 2 (do not create/deploy now): backfill sha256(token) for remaining
-- PENDING plaintext, null secrets on non-PENDING, drop legacy fallback,
-- DROP COLUMN token.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DROP TRIGGER IF EXISTS invites_hash_incoming_token ON public.invites;
DROP TRIGGER IF EXISTS invites_clear_raw_token ON public.invites;
DROP FUNCTION IF EXISTS public.invites_hash_incoming_token();
DROP FUNCTION IF EXISTS public.invites_clear_raw_token();

ALTER TABLE public.invites DROP CONSTRAINT IF EXISTS invites_pending_has_token_hash;

CREATE OR REPLACE FUNCTION public.invite_token_sha256(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, extensions
AS $$
  SELECT encode(digest(convert_to(p_raw, 'UTF8'), 'sha256'), 'hex');
$$;

REVOKE ALL ON FUNCTION public.invite_token_sha256(text) FROM PUBLIC;

ALTER TABLE public.invites
  ADD COLUMN IF NOT EXISTS token_hash text;

ALTER TABLE public.invites
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz;

ALTER TABLE public.invites
  ADD COLUMN IF NOT EXISTS token text;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invites'
      AND column_name = 'token'
  ) THEN
    ALTER TABLE public.invites ALTER COLUMN token DROP NOT NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS invites_token_unique ON public.invites (token);
CREATE UNIQUE INDEX IF NOT EXISTS invites_token_hash_unique
  ON public.invites (token_hash)
  WHERE token_hash IS NOT NULL;

DO $$
BEGIN
  ALTER TABLE public.invites
    ADD CONSTRAINT invites_token_hash_sha256
    CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

COMMENT ON COLUMN public.invites.token_hash IS
  'Wave 1: SHA-256 hex of the raw invite secret for new invites. NULL on legacy rows until Wave 2 backfill. Cleared on consume.';
COMMENT ON COLUMN public.invites.accepted_at IS
  'Set when the invite is consumed. token and token_hash are cleared at the same time.';
COMMENT ON COLUMN public.invites.token IS
  'Wave 1 legacy secret for old UI. New UI must not write it. Cleared on consume/resend-from-new-UI. DROP in Wave 2.';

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
SET search_path = public, extensions
AS $$
  SELECT
    CASE
      WHEN i.status = 'PENDING' AND i.expires_at > now() THEN i.email
      ELSE NULL
    END,
    CASE
      WHEN i.status = 'PENDING' AND i.expires_at > now() THEN i.role
      ELSE NULL
    END,
    CASE
      WHEN i.status = 'PENDING' AND i.expires_at > now() THEN o.name
      ELSE NULL
    END,
    i.expires_at,
    CASE
      WHEN i.status = 'PENDING' AND i.expires_at <= now() THEN 'EXPIRED'::public.invite_status
      ELSE i.status
    END
  FROM public.invites i
  JOIN public.organizations o ON o.id = i.organization_id
  WHERE (
      i.token_hash IS NOT NULL
      AND i.token_hash = public.invite_token_sha256(p_token)
    )
    OR (
      i.token_hash IS NULL
      AND i.token IS NOT NULL
      AND i.token = p_token
    )
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.accept_invite(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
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
  WHERE (
      token_hash IS NOT NULL
      AND token_hash = lookup_hash
    )
    OR (
      token_hash IS NULL
      AND token IS NOT NULL
      AND token = p_token
    )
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
    SET status = 'EXPIRED'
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
    token = NULL,
    accepted_at = now()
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

  UPDATE public.invites
  SET
    status = 'ACCEPTED',
    token_hash = NULL,
    token = NULL,
    accepted_at = now()
  WHERE id = inv.id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sanitize_activity_details()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  k text;
BEGIN
  IF NEW.details IS NULL OR jsonb_typeof(NEW.details) <> 'object' THEN
    NEW.details := '{}'::jsonb;
    RETURN NEW;
  END IF;
  FOREACH k IN ARRAY ARRAY[
    'password', 'passwd', 'token', 'secret', 'authorization', 'cookie', 'jwt',
    'refresh_token', 'access_token', 'api_key', 'apikey', 'backup_password',
    'otp', 'invite_token', 'token_hash', 'session', 'ip', 'ip_address'
  ]
  LOOP
    IF NEW.details ? k THEN
      NEW.details := NEW.details || jsonb_build_object(k, '[redacted]');
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.preview_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_invite(text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;

-- Keep existing table-level SELECT/INSERT/UPDATE. Do not REVOKE SELECT on
-- token_hash: PostgREST .select() / select('*') is SELECT *, which fails if
-- any table column lacks SELECT. Wave 2 can tighten column grants after the
-- old bundle is gone.

NOTIFY pgrst, 'reload schema';
