-- WAVE 2: studio invite hash-only cleanup.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Wave 1 (20260914180000_invite_token_hash.sql) is already applied and must not be edited.
--
-- Atomic: backfill, hash-only RPC, DROP token, and column-level SELECT grants
-- commit together so clients never observe a half-migrated lookup path.

BEGIN;

-- Leftover Wave 1 drafts (already dropped there; safe if absent).
DROP TRIGGER IF EXISTS invites_hash_incoming_token ON public.invites;
DROP TRIGGER IF EXISTS invites_clear_raw_token ON public.invites;
DROP FUNCTION IF EXISTS public.invites_hash_incoming_token();
DROP FUNCTION IF EXISTS public.invites_clear_raw_token();

CREATE OR REPLACE FUNCTION public.invite_token_sha256(p_raw text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public, extensions
AS $$
  SELECT encode(digest(convert_to(p_raw, 'UTF8'), 'sha256'), 'hex');
$$;

REVOKE ALL ON FUNCTION public.invite_token_sha256(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.invite_token_sha256(text) FROM anon, authenticated;

LOCK TABLE public.invites IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  pending_missing integer;
  consumed_with_hash integer;
  has_token boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'invites'
      AND column_name = 'token'
  ) INTO has_token;

  IF has_token THEN
    IF EXISTS (
      SELECT 1
      FROM (
        SELECT public.invite_token_sha256(token) AS h
        FROM public.invites
        WHERE status = 'PENDING'
          AND token_hash IS NULL
          AND token IS NOT NULL
      ) s
      GROUP BY h
      HAVING COUNT(*) > 1
    ) THEN
      RAISE EXCEPTION 'Wave 2 abort: backfill would create duplicate token_hash values';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.invites a
      JOIN public.invites b
        ON b.id <> a.id
       AND b.token_hash IS NOT NULL
       AND b.token_hash = public.invite_token_sha256(a.token)
      WHERE a.status = 'PENDING'
        AND a.token_hash IS NULL
        AND a.token IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Wave 2 abort: backfill token_hash collides with an existing hash';
    END IF;

    -- Legacy PENDING only: hash the stored raw so old URLs keep working.
    -- BOTH-state (token_hash IS NOT NULL AND token IS NOT NULL) is skipped:
    -- canonical secret is the existing token_hash from Wave 1.5 resend.
    UPDATE public.invites
    SET token_hash = public.invite_token_sha256(token)
    WHERE status = 'PENDING'
      AND token_hash IS NULL
      AND token IS NOT NULL;

    -- ACCEPTED / EXPIRED must not keep a usable secret.
    UPDATE public.invites
    SET token_hash = NULL
    WHERE status <> 'PENDING'
      AND token_hash IS NOT NULL;
  END IF;

  SELECT COUNT(*) INTO pending_missing
  FROM public.invites
  WHERE status = 'PENDING'
    AND token_hash IS NULL;
  IF pending_missing > 0 THEN
    RAISE EXCEPTION 'Wave 2 abort: % PENDING invite(s) have no token_hash', pending_missing;
  END IF;

  SELECT COUNT(*) INTO consumed_with_hash
  FROM public.invites
  WHERE status <> 'PENDING'
    AND token_hash IS NOT NULL;
  IF consumed_with_hash > 0 THEN
    RAISE EXCEPTION 'Wave 2 abort: % consumed invite(s) still have token_hash', consumed_with_hash;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.invites
    WHERE token_hash IS NOT NULL
    GROUP BY token_hash
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Wave 2 abort: duplicate non-null token_hash values exist';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS invites_token_hash_unique
  ON public.invites (token_hash)
  WHERE token_hash IS NOT NULL;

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
SET search_path = pg_catalog, public, extensions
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
  WHERE i.token_hash = public.invite_token_sha256(p_token)
  LIMIT 1;
$$;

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
SET search_path = pg_catalog, public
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
    accepted_at = now()
  WHERE id = inv.id;
  RETURN NEW;
END;
$$;

ALTER TABLE public.invites DROP CONSTRAINT IF EXISTS invites_token_len;
DROP INDEX IF EXISTS invites_token_unique;
ALTER TABLE public.invites DROP COLUMN IF EXISTS token;

DO $$
BEGIN
  ALTER TABLE public.invites
    ADD CONSTRAINT invites_pending_has_token_hash
    CHECK (status <> 'PENDING' OR token_hash IS NOT NULL);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

COMMENT ON COLUMN public.invites.token_hash IS
  'SHA-256 hex of the raw invite URL secret. Set for PENDING; NULL after consume. Not selectable by authenticated UI.';
COMMENT ON COLUMN public.invites.accepted_at IS
  'Set when the invite is consumed. token_hash is cleared at the same time.';

REVOKE ALL ON FUNCTION public.preview_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_invite(text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_invite(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;

-- Hide token_hash from ordinary authenticated SELECT. INSERT/UPDATE remain
-- table-level so create/resend can still write token_hash. RETURNING in the
-- Wave 1.5 UI lists only the granted columns below.
REVOKE SELECT ON public.invites FROM authenticated;
GRANT SELECT (
  id,
  organization_id,
  email,
  role,
  permissions,
  status,
  expires_at,
  created_at,
  accepted_at
) ON public.invites TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.invites TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
