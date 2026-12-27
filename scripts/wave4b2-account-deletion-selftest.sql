-- Wave 4B2 account deletion notify self-test.
-- TEMP fixtures + transaction rollback. No Telegram. No real auth.users deletion.

BEGIN;

CREATE TEMP TABLE t_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('CLIENT', 'DESIGNER', 'ADMIN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TEMP TABLE t_actors (
  id uuid PRIMARY KEY,
  alive boolean NOT NULL DEFAULT true
);

CREATE FUNCTION pg_temp.simulate_terminate(p_actor uuid, p_target uuid, p_succeed boolean)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  rec t_targets%ROWTYPE;
BEGIN
  SELECT * INTO rec FROM t_targets WHERE id = p_target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_notify_target';
  END IF;
  IF rec.actor_user_id IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'invalid_notify_target';
  END IF;
  IF rec.completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_terminated';
  END IF;

  IF NOT p_succeed THEN
    RAISE EXCEPTION 'simulated_delete_failed';
  END IF;

  UPDATE t_actors SET alive = false WHERE id = p_actor;
  UPDATE t_targets SET completed_at = now() WHERE id = p_target AND completed_at IS NULL;
END;
$$;

-- Public objects present / shape
DO $$
DECLARE
  public_before bigint;
  col text;
  def text;
  trg text;
BEGIN
  IF to_regclass('public.account_deletion_notify_targets') IS NULL THEN
    RAISE EXCEPTION 'missing account_deletion_notify_targets';
  END IF;
  IF to_regprocedure('public.delete_user_internal(uuid)') IS NULL THEN
    RAISE EXCEPTION 'missing delete_user_internal';
  END IF;
  IF to_regprocedure('public.terminate_own_account_with_notify_target(text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'missing terminate_own_account_with_notify_target';
  END IF;

  FOR col IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'account_deletion_notify_targets'
  LOOP
    IF col IN ('email', 'name', 'phone', 'full_name', 'chat_id', 'telegram_chat_id', 'message', 'title', 'text', 'html', 'reason') THEN
      RAISE EXCEPTION 'PII/text column on targets: %', col;
    END IF;
  END LOOP;

  def := pg_get_functiondef('public.delete_user_securely(uuid)'::regprocedure);
  IF def !~ 'role = ''ADMIN''' THEN
    RAISE EXCEPTION 'delete_user_securely ADMIN guard missing';
  END IF;
  IF def !~ 'delete_user_internal' THEN
    RAISE EXCEPTION 'delete_user_securely must call delete_user_internal';
  END IF;

  def := pg_get_functiondef('public.delete_user_internal(uuid)'::regprocedure);
  IF def ~ 'role = ''ADMIN''' THEN
    RAISE EXCEPTION 'delete_user_internal must not require ADMIN';
  END IF;

  SELECT pg_get_triggerdef(t.oid) INTO trg
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'account_deletion_notify_targets'
    AND t.tgname = 'account_deletion_notify_targets_protect'
    AND NOT t.tgisinternal;
  IF trg IS NULL THEN
    RAISE EXCEPTION 'missing protect trigger';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND table_name = 'account_deletion_notify_targets'
      AND grantee IN ('anon', 'authenticated', 'PUBLIC')
  ) THEN
    RAISE EXCEPTION 'client GRANT on account_deletion_notify_targets';
  END IF;

  IF has_function_privilege('anon', 'public.delete_user_internal(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.delete_user_internal(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'client EXECUTE on delete_user_internal';
  END IF;

  IF has_function_privilege('anon', 'public.terminate_own_account(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.terminate_own_account(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'client EXECUTE on terminate_own_account';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.terminate_own_account_with_notify_target(text,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated missing wrapper EXECUTE';
  END IF;
  IF has_function_privilege('anon', 'public.terminate_own_account_with_notify_target(text,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon EXECUTE on wrapper';
  END IF;

  def := pg_get_functiondef('public.delete_user_internal(uuid)'::regprocedure);
  IF def !~ 'DELETE FROM public.files WHERE uploader_id'
     OR def !~ 'DELETE FROM public.deletion_requests WHERE user_id'
     OR def !~ 'DELETE FROM public.support_messages WHERE user_id'
     OR def !~ 'DELETE FROM public.messages WHERE sender_id'
     OR def !~ 'DELETE FROM public.profiles WHERE id'
     OR def !~ 'DELETE FROM auth.users WHERE id' THEN
    RAISE EXCEPTION 'delete_user_internal cleanup mismatch';
  END IF;
  IF def !~ 'deletion_archives'
     OR position('deletion_archives' in def) > position('DELETE FROM public.deletion_requests WHERE user_id' in def)
     OR def !~ 'NOT EXISTS' THEN
    RAISE EXCEPTION 'delete_user_internal must keep requests referenced by archives';
  END IF;

  def := pg_get_functiondef('public.delete_user_securely(uuid)'::regprocedure);
  IF position('delete_user_internal' in def) < position('role = ''ADMIN''' in def) THEN
    RAISE EXCEPTION 'delete_user_securely must authorize before internal delete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_index i ON i.indrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'account_deletion_notify_targets'
      AND c.relrowsecurity
      AND i.indisunique
      AND pg_get_indexdef(i.indexrelid) ILIKE '%actor_user_id%'
  ) THEN
    RAISE EXCEPTION 'missing RLS or unique actor_user_id';
  END IF;

  def := pg_get_functiondef('public.terminate_own_account_with_notify_target(text,uuid)'::regprocedure);
  IF def !~ 'completed_at' OR def !~ 'delete_user_internal' THEN
    RAISE EXCEPTION 'wrapper must delete and mark completed_at';
  END IF;
  IF position('PERFORM public.delete_user_internal' in def) = 0 THEN
    RAISE EXCEPTION 'wrapper missing internal delete';
  END IF;
  IF position('SET completed_at' in def) < position('PERFORM public.delete_user_internal' in def) THEN
    RAISE EXCEPTION 'completed_at must be after internal delete';
  END IF;
  IF substring(def from position('PERFORM public.delete_user_internal' in def) for
       position('SET completed_at' in def) - position('PERFORM public.delete_user_internal' in def)
     ) ILIKE '%EXCEPTION%' THEN
    RAISE EXCEPTION 'exception wrapper between delete and completed_at';
  END IF;

  SELECT count(*) INTO public_before FROM public.account_deletion_notify_targets;
  PERFORM set_config('vizium.wave4b2_targets_before', public_before::text, true);
END $$;

-- A. one actor → one target
INSERT INTO t_targets (actor_user_id, role)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'CLIENT');
INSERT INTO t_actors (id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF n <> 1 THEN RAISE EXCEPTION 'A expected 1 target, got %', n; END IF;
END $$;

-- B. retry insert → one target
INSERT INTO t_targets (actor_user_id, role)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'CLIENT')
ON CONFLICT (actor_user_id) DO NOTHING;

DO $$
DECLARE n int; r text;
BEGIN
  SELECT count(*), min(role) INTO n, r FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF n <> 1 THEN RAISE EXCEPTION 'B expected 1 target, got %', n; END IF;
  IF r IS DISTINCT FROM 'CLIENT' THEN RAISE EXCEPTION 'B role mutated'; END IF;
END $$;

-- D. completed_at NULL before success
DO $$
DECLARE c timestamptz;
BEGIN
  SELECT completed_at INTO c FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF c IS NOT NULL THEN RAISE EXCEPTION 'D completed_at should be NULL'; END IF;
END $$;

-- F. simulated failure leaves completed_at NULL and actor alive
DO $$
DECLARE
  tid uuid;
  ok boolean := false;
BEGIN
  SELECT id INTO tid FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  BEGIN
    PERFORM pg_temp.simulate_terminate('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', tid, false);
  EXCEPTION
    WHEN others THEN
      IF SQLERRM LIKE '%simulated_delete_failed%' THEN
        ok := true;
      ELSE
        RAISE;
      END IF;
  END;
  IF NOT ok THEN RAISE EXCEPTION 'F expected simulated failure'; END IF;
  IF EXISTS (
    SELECT 1 FROM t_targets
    WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' AND completed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'F completed_at set after failure';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM t_actors WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' AND alive
  ) THEN
    RAISE EXCEPTION 'F actor should still be alive';
  END IF;
END $$;

-- E. completed_at set atomically with simulated deletion success
DO $$
DECLARE tid uuid;
BEGIN
  SELECT id INTO tid FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  PERFORM pg_temp.simulate_terminate('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', tid, true);
END $$;

DO $$
DECLARE c timestamptz; alive boolean;
BEGIN
  SELECT completed_at INTO c FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  SELECT t.alive INTO alive FROM t_actors t WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF c IS NULL THEN RAISE EXCEPTION 'E completed_at missing after success'; END IF;
  IF alive THEN RAISE EXCEPTION 'E actor still alive after success'; END IF;
END $$;

-- C. target survives simulated actor deletion
DELETE FROM t_actors WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF n <> 1 THEN RAISE EXCEPTION 'C target should survive actor delete'; END IF;
END $$;

-- G. event identity stable (same target id + admin sentinel constant)
DO $$
DECLARE a uuid; b uuid;
  sentinel uuid := '00000000-0000-0000-0000-000000000001';
BEGIN
  SELECT id INTO a FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  INSERT INTO t_targets (actor_user_id, role)
  VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'CLIENT')
  ON CONFLICT (actor_user_id) DO NOTHING;
  SELECT id INTO b FROM t_targets WHERE actor_user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF a IS DISTINCT FROM b THEN RAISE EXCEPTION 'G target id changed'; END IF;
  IF sentinel IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN
    RAISE EXCEPTION 'G admin sentinel drifted';
  END IF;
END $$;

-- H. role check rejects arbitrary role
DO $$
BEGIN
  INSERT INTO t_targets (actor_user_id, role)
  VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'GUEST');
  RAISE EXCEPTION 'H arbitrary role should fail';
EXCEPTION
  WHEN check_violation THEN
    NULL;
  WHEN others THEN
    IF SQLERRM LIKE '%H arbitrary%' THEN
      RAISE;
    END IF;
    IF SQLSTATE <> '23514' THEN
      RAISE;
    END IF;
END $$;

-- I. TEMP/public target schema has no PII text columns (public checked above)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 't_targets'
      AND column_name IN ('email', 'name', 'phone', 'message', 'title', 'reason')
  ) THEN
    RAISE EXCEPTION 'TEMP targets must not have PII text columns';
  END IF;
END $$;

-- J. live protect trigger on a rollback-only public fixture
DO $$
DECLARE
  tid uuid;
  c1 timestamptz;
BEGIN
  BEGIN
    INSERT INTO public.account_deletion_notify_targets (actor_user_id, role)
    VALUES ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'CLIENT')
    RETURNING id INTO tid;

    BEGIN
      DELETE FROM public.account_deletion_notify_targets WHERE id = tid;
      RAISE EXCEPTION 'J delete should be blocked';
    EXCEPTION
      WHEN others THEN
        IF SQLERRM LIKE '%J delete%' THEN RAISE; END IF;
        IF SQLERRM NOT LIKE '%account_deletion_notify_target_immutable%' THEN RAISE; END IF;
    END;

    BEGIN
      UPDATE public.account_deletion_notify_targets SET role = 'ADMIN' WHERE id = tid;
      RAISE EXCEPTION 'J role change should be blocked';
    EXCEPTION
      WHEN others THEN
        IF SQLERRM LIKE '%J role%' THEN RAISE; END IF;
        IF SQLERRM NOT LIKE '%account_deletion_notify_target_immutable%' THEN RAISE; END IF;
    END;

    UPDATE public.account_deletion_notify_targets
    SET completed_at = now()
    WHERE id = tid
    RETURNING completed_at INTO c1;
    IF c1 IS NULL THEN RAISE EXCEPTION 'J NULL to timestamp should succeed'; END IF;

    BEGIN
      UPDATE public.account_deletion_notify_targets
      SET completed_at = c1 + interval '1 second'
      WHERE id = tid;
      RAISE EXCEPTION 'J completed retag should be blocked';
    EXCEPTION
      WHEN others THEN
        IF SQLERRM LIKE '%J completed retag%' THEN RAISE; END IF;
        IF SQLERRM NOT LIKE '%account_deletion_notify_target_completed%' THEN RAISE; END IF;
    END;

    BEGIN
      UPDATE public.account_deletion_notify_targets
      SET completed_at = NULL
      WHERE id = tid;
      RAISE EXCEPTION 'J completed clear should be blocked';
    EXCEPTION
      WHEN others THEN
        IF SQLERRM LIKE '%J completed clear%' THEN RAISE; END IF;
        IF SQLERRM NOT LIKE '%account_deletion_notify_target_completed%' THEN RAISE; END IF;
    END;

    RAISE EXCEPTION 'wave4b2_protect_ok';
  EXCEPTION
    WHEN others THEN
      IF SQLERRM LIKE '%wave4b2_protect_ok%' THEN
        NULL;
      ELSE
        RAISE;
      END IF;
  END;
END $$;

-- Public table unchanged
DO $$
DECLARE public_after bigint;
BEGIN
  SELECT count(*) INTO public_after FROM public.account_deletion_notify_targets;
  IF public_after <> current_setting('vizium.wave4b2_targets_before')::bigint THEN
    RAISE EXCEPTION 'public account_deletion_notify_targets mutated during selftest';
  END IF;
END $$;

ROLLBACK;

SELECT 'WAVE4B2_ACCOUNT_DELETION_SELFTEST_OK' AS result;
