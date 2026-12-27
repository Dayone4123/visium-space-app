-- Program 10: retention function present; hashed buckets only.
BEGIN;
DO $$
DECLARE
  n integer;
BEGIN
  IF to_regprocedure('public.purge_ops_retention()') IS NULL THEN
    RAISE EXCEPTION 'P10 purge_ops_retention missing';
  END IF;
  n := public.purge_ops_retention();
  IF n < 0 THEN
    RAISE EXCEPTION 'P10 purge returned %', n;
  END IF;
END $$;
ROLLBACK;
