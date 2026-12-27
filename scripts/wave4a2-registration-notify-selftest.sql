-- Wave 4A2 registration notify snapshot self-test.
-- TEMP fixtures + transaction rollback. No Telegram. No real registrations.
-- Matching predicates must stay in sync with public.capture_registration_notify_targets.

BEGIN;

CREATE TEMP TABLE t_projects (
  id uuid PRIMARY KEY,
  client_id uuid,
  client_email text,
  designer_id uuid
);

CREATE TEMP TABLE t_profiles (
  id uuid PRIMARY KEY
);

CREATE TEMP TABLE t_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  target_type text NOT NULL,
  project_id uuid,
  recipient_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (target_type IN ('REGISTRATION_ADMIN', 'DESIGNER_CLIENT_JOINED')),
  CHECK (
    (target_type = 'REGISTRATION_ADMIN' AND project_id IS NULL AND recipient_user_id IS NULL)
    OR (target_type = 'DESIGNER_CLIENT_JOINED' AND project_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX t_targets_admin_profile_uidx
  ON t_targets (profile_id)
  WHERE target_type = 'REGISTRATION_ADMIN';

CREATE UNIQUE INDEX t_targets_joined_profile_project_uidx
  ON t_targets (profile_id, project_id)
  WHERE target_type = 'DESIGNER_CLIENT_JOINED';

CREATE FUNCTION pg_temp.capture_registration_notify_targets(
  p_profile_id uuid,
  p_role text,
  p_email text
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  normalized_email text;
  role_key text;
BEGIN
  IF p_profile_id IS NULL THEN
    RETURN;
  END IF;

  role_key := upper(trim(COALESCE(p_role, '')));
  IF role_key IS DISTINCT FROM 'CLIENT' AND role_key IS DISTINCT FROM 'DESIGNER' THEN
    RETURN;
  END IF;

  INSERT INTO t_targets (profile_id, target_type, project_id, recipient_user_id)
  VALUES (p_profile_id, 'REGISTRATION_ADMIN', NULL, NULL)
  ON CONFLICT (profile_id) WHERE (target_type = 'REGISTRATION_ADMIN')
  DO NOTHING;

  IF role_key IS DISTINCT FROM 'CLIENT' THEN
    RETURN;
  END IF;

  normalized_email := lower(trim(COALESCE(p_email, '')));
  IF normalized_email = '' THEN
    normalized_email := NULL;
  END IF;

  INSERT INTO t_targets (profile_id, target_type, project_id, recipient_user_id)
  SELECT
    p_profile_id,
    'DESIGNER_CLIENT_JOINED',
    p.id,
    p.designer_id
  FROM t_projects p
  WHERE p.designer_id IS NOT NULL
    AND p.designer_id IS DISTINCT FROM p_profile_id
    AND (
      p.client_id = p_profile_id
      OR (
        p.client_id IS NULL
        AND normalized_email IS NOT NULL
        AND lower(trim(COALESCE(p.client_email, ''))) = normalized_email
      )
    )
    AND EXISTS (
      SELECT 1
      FROM t_profiles recipient
      WHERE recipient.id = p.designer_id
    )
  ON CONFLICT (profile_id, project_id) WHERE (target_type = 'DESIGNER_CLIENT_JOINED')
  DO NOTHING;
END;
$$;

CREATE FUNCTION pg_temp.count_targets(p_profile uuid, p_type text)
RETURNS integer
LANGUAGE sql
AS $$
  SELECT count(*)::integer FROM t_targets WHERE profile_id = p_profile AND target_type = p_type;
$$;

-- Production objects + no PII text columns
DO $$
DECLARE
  def text;
  trg text;
  public_before bigint;
  col text;
BEGIN
  IF to_regclass('public.registration_notify_targets') IS NULL THEN
    RAISE EXCEPTION 'missing registration_notify_targets';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'profiles'
      AND t.tgname = 'profiles_capture_registration_notify_targets'
      AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'missing profiles AFTER INSERT capture trigger';
  END IF;

  SELECT pg_get_triggerdef(t.oid) INTO trg
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'profiles'
    AND t.tgname = 'profiles_capture_registration_notify_targets'
    AND NOT t.tgisinternal;
  IF trg IS NULL OR trg !~* 'AFTER INSERT' THEN
    RAISE EXCEPTION 'capture trigger is not AFTER INSERT: %', trg;
  END IF;

  def := pg_get_functiondef('public.capture_registration_notify_targets(uuid,text,text)'::regprocedure);
  IF def ~* 'INSERT[[:space:]]+INTO[[:space:]]+public\.registration_notify_targets[[:space:]]+SELECT[[:space:]]' AND def ~* 'FROM[[:space:]]+public\.profiles' THEN
    RAISE EXCEPTION 'capture function looks like a historical profile backfill';
  END IF;
  IF def ~* 'pg_net|http_post|net\.http' THEN
    RAISE EXCEPTION 'capture function must not have network side-effects';
  END IF;

  SELECT count(*) INTO public_before FROM public.registration_notify_targets;
  PERFORM set_config('vizium.wave4a2_targets_before', public_before::text, true);

  FOR col IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'registration_notify_targets'
  LOOP
    IF col IN ('email', 'name', 'phone', 'full_name', 'chat_id', 'telegram_chat_id', 'message', 'title', 'text', 'html') THEN
      RAISE EXCEPTION 'PII/text column on targets: %', col;
    END IF;
  END LOOP;
END $$;

-- A. historical profile: no capture call → 0 targets
DO $$
DECLARE
  hist uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
BEGIN
  INSERT INTO t_profiles (id) VALUES (hist);
  IF pg_temp.count_targets(hist, 'REGISTRATION_ADMIN') <> 0
     OR pg_temp.count_targets(hist, 'DESIGNER_CLIENT_JOINED') <> 0 THEN
    RAISE EXCEPTION 'A historical expected 0 targets';
  END IF;
END $$;

-- B. new DESIGNER → admin 1, joined 0
DO $$
DECLARE
  designer uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
BEGIN
  INSERT INTO t_profiles (id) VALUES (designer);
  PERFORM pg_temp.capture_registration_notify_targets(designer, 'DESIGNER', 'Wave4A2.Designer@example.test');
  IF pg_temp.count_targets(designer, 'REGISTRATION_ADMIN') <> 1 THEN
    RAISE EXCEPTION 'B designer admin expected 1';
  END IF;
  IF pg_temp.count_targets(designer, 'DESIGNER_CLIENT_JOINED') <> 0 THEN
    RAISE EXCEPTION 'B designer joined expected 0';
  END IF;
END $$;

-- C. new CLIENT, no matching project → admin 1, joined 0
DO $$
DECLARE
  client uuid := 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
BEGIN
  PERFORM pg_temp.capture_registration_notify_targets(client, 'CLIENT', 'wave4a2.nomatch@example.test');
  IF pg_temp.count_targets(client, 'REGISTRATION_ADMIN') <> 1 THEN
    RAISE EXCEPTION 'C client admin expected 1';
  END IF;
  IF pg_temp.count_targets(client, 'DESIGNER_CLIENT_JOINED') <> 0 THEN
    RAISE EXCEPTION 'C client joined expected 0';
  END IF;
END $$;

-- D. CLIENT + one matching unlinked email project → admin 1, joined 1
DO $$
DECLARE
  client uuid := 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
  designer uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  project uuid := 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2';
BEGIN
  INSERT INTO t_projects (id, client_id, client_email, designer_id)
  VALUES (project, NULL, '  Client.One@example.test ', designer);
  PERFORM pg_temp.capture_registration_notify_targets(client, 'CLIENT', 'client.one@example.test');
  IF pg_temp.count_targets(client, 'REGISTRATION_ADMIN') <> 1 THEN
    RAISE EXCEPTION 'D admin expected 1';
  END IF;
  IF pg_temp.count_targets(client, 'DESIGNER_CLIENT_JOINED') <> 1 THEN
    RAISE EXCEPTION 'D joined expected 1';
  END IF;
END $$;

-- E. same client email + 3 projects → admin 1, joined 3
DO $$
DECLARE
  client uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
  designer uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
BEGIN
  INSERT INTO t_projects (id, client_id, client_email, designer_id) VALUES
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2', NULL, 'multi@example.test', designer),
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3', NULL, 'MULTI@example.test', designer),
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4', NULL, ' multi@example.test ', designer);
  PERFORM pg_temp.capture_registration_notify_targets(client, 'CLIENT', '  Multi@example.test ');
  IF pg_temp.count_targets(client, 'REGISTRATION_ADMIN') <> 1 THEN
    RAISE EXCEPTION 'E admin expected 1';
  END IF;
  IF pg_temp.count_targets(client, 'DESIGNER_CLIENT_JOINED') <> 3 THEN
    RAISE EXCEPTION 'E joined expected 3';
  END IF;
END $$;

-- F. client_id points to another user, email matches → no joined target
DO $$
DECLARE
  client uuid := 'ffffffff-ffff-4fff-8fff-fffffffffff1';
  other uuid := 'ffffffff-ffff-4fff-8fff-fffffffffff9';
  designer uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  project uuid := 'ffffffff-ffff-4fff-8fff-fffffffffff2';
BEGIN
  INSERT INTO t_projects (id, client_id, client_email, designer_id)
  VALUES (project, other, 'taken@example.test', designer);
  PERFORM pg_temp.capture_registration_notify_targets(client, 'CLIENT', 'taken@example.test');
  IF pg_temp.count_targets(client, 'REGISTRATION_ADMIN') <> 1 THEN
    RAISE EXCEPTION 'F admin expected 1';
  END IF;
  IF pg_temp.count_targets(client, 'DESIGNER_CLIENT_JOINED') <> 0 THEN
    RAISE EXCEPTION 'F joined expected 0 for other client_id';
  END IF;
END $$;

-- G. project.client_id = NEW.id → joined target even if email differs
DO $$
DECLARE
  client uuid := '11111111-1111-4111-8111-111111111111';
  designer uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  project uuid := '11111111-1111-4111-8111-111111111112';
BEGIN
  INSERT INTO t_projects (id, client_id, client_email, designer_id)
  VALUES (project, client, 'other-text@example.test', designer);
  PERFORM pg_temp.capture_registration_notify_targets(client, 'CLIENT', 'g-client@example.test');
  IF pg_temp.count_targets(client, 'REGISTRATION_ADMIN') <> 1 THEN
    RAISE EXCEPTION 'G admin expected 1';
  END IF;
  IF pg_temp.count_targets(client, 'DESIGNER_CLIENT_JOINED') <> 1 THEN
    RAISE EXCEPTION 'G joined expected 1 for explicit client_id';
  END IF;
END $$;

-- H. duplicate capture is idempotent
DO $$
DECLARE
  client uuid := 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
BEGIN
  PERFORM pg_temp.capture_registration_notify_targets(client, 'CLIENT', 'client.one@example.test');
  IF pg_temp.count_targets(client, 'REGISTRATION_ADMIN') <> 1 THEN
    RAISE EXCEPTION 'H admin duplicate expected 1';
  END IF;
  IF pg_temp.count_targets(client, 'DESIGNER_CLIENT_JOINED') <> 1 THEN
    RAISE EXCEPTION 'H joined duplicate expected 1';
  END IF;
END $$;

-- ADMIN / internal role: no targets
DO $$
DECLARE
  admin_id uuid := '99999999-9999-4999-8999-999999999999';
BEGIN
  PERFORM pg_temp.capture_registration_notify_targets(admin_id, 'ADMIN', 'admin@example.test');
  IF pg_temp.count_targets(admin_id, 'REGISTRATION_ADMIN') <> 0
     OR pg_temp.count_targets(admin_id, 'DESIGNER_CLIENT_JOINED') <> 0 THEN
    RAISE EXCEPTION 'ADMIN role must not create targets';
  END IF;
END $$;

-- I. TEMP/public target schema has no PII text columns (public checked above)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 't_targets'
      AND column_name IN ('email', 'name', 'phone', 'message', 'title')
  ) THEN
    RAISE EXCEPTION 'TEMP targets must not have PII text columns';
  END IF;
END $$;

-- J. public table unchanged (no backfill, no selftest writes)
DO $$
DECLARE
  public_after bigint;
  public_before bigint;
BEGIN
  public_before := current_setting('vizium.wave4a2_targets_before')::bigint;
  SELECT count(*) INTO public_after FROM public.registration_notify_targets;
  IF public_after <> public_before THEN
    RAISE EXCEPTION 'public registration_notify_targets mutated during selftest';
  END IF;
END $$;

ROLLBACK;

SELECT 'WAVE4A2_REGISTRATION_NOTIFY_SELFTEST_OK' AS result;
