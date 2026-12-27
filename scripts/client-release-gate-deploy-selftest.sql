\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  denied boolean := false;
  state jsonb;
BEGIN
  IF to_regclass('public.app_release_control') IS NULL THEN
    RAISE EXCEPTION 'app_release_control missing';
  END IF;

  CREATE TEMP TABLE client_gate_probe(value integer NOT NULL) ON COMMIT DROP;
  INSERT INTO client_gate_probe VALUES (1);
  GRANT SELECT, UPDATE ON client_gate_probe TO authenticated;
  CREATE TRIGGER vizium_client_gate_probe
    BEFORE UPDATE ON client_gate_probe
    FOR EACH ROW EXECUTE FUNCTION public.enforce_vizium_client_write_protocol();

  SELECT public.set_app_release_control(2, 'OPEN', 'isolated-test', 'Обновите страницу')
  INTO state;
  IF state ->> 'writeMode' <> 'OPEN' OR (state ->> 'minimumProtocol')::integer <> 2 THEN
    RAISE EXCEPTION 'release state mismatch: %', state;
  END IF;

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.headers', '{"x-client-info":"supabase-js/2.39.7 vizium-protocol/1"}', true);
  BEGIN
    PERFORM public.assert_vizium_client_write_allowed();
  EXCEPTION WHEN SQLSTATE '55000' THEN
    denied := position('VIZIUM_CLIENT_UPGRADE_REQUIRED' in SQLERRM) > 0;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'protocol 1 write was not denied'; END IF;

  -- SECURITY DEFINER functions execute as their owner, but an authenticated
  -- HTTP request must still be governed by its originating request role.
  IF current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'selftest must run as database administrator';
  END IF;
  denied := false;
  BEGIN
    PERFORM public.assert_vizium_client_write_allowed();
  EXCEPTION WHEN SQLSTATE '55000' THEN
    denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'function-owner bypass accepted stale authenticated request'; END IF;

  denied := false;
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    UPDATE client_gate_probe SET value = value;
  EXCEPTION WHEN SQLSTATE '55000' THEN
    denied := true;
  END;
  EXECUTE 'RESET ROLE';
  IF NOT denied THEN RAISE EXCEPTION 'row trigger accepted stale authenticated request'; END IF;

  PERFORM set_config('request.headers', '{"x-client-info":"supabase-js/2.39.7 vizium-protocol/2"}', true);
  PERFORM public.assert_vizium_client_write_allowed();
  EXECUTE 'SET LOCAL ROLE authenticated';
  UPDATE client_gate_probe SET value = value;
  EXECUTE 'RESET ROLE';

  PERFORM public.set_app_release_control(2, 'DRAIN', 'isolated-test', 'Сохраняем обновление');
  denied := false;
  BEGIN
    PERFORM public.assert_vizium_client_write_allowed();
  EXCEPTION WHEN SQLSTATE '55000' THEN
    denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'DRAIN did not stop protocol 2 write'; END IF;

  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM public.assert_vizium_client_write_allowed();

  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'files'
      AND t.tgname = 'vizium_client_write_protocol_guard'
      AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'files write gate trigger missing';
  END IF;
END
$$;

ROLLBACK;
SELECT 'CLIENT_RELEASE_GATE_DEPLOY_SELFTEST_OK' AS result;
