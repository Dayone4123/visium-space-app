\set ON_ERROR_STOP on

DO $$
DECLARE
  v_oid oid := to_regprocedure('public.get_workspace_analytics()');
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'get_workspace_analytics() is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc
    WHERE oid = v_oid
      AND prosecdef
      AND proconfig @> ARRAY['search_path=pg_catalog, public']
  ) THEN
    RAISE EXCEPTION 'analytics function must be SECURITY DEFINER with fixed search_path';
  END IF;

  IF has_function_privilege('anon', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute analytics function';
  END IF;

  IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated role cannot execute analytics function';
  END IF;
END;
$$;

BEGIN;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM public.get_workspace_analytics();
    RAISE EXCEPTION 'anonymous analytics call unexpectedly succeeded';
  EXCEPTION
    WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
ROLLBACK;

SELECT 'WORKSPACE_ANALYTICS_DEPLOY_SELFTEST_OK' AS result;
