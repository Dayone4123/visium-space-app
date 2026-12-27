-- Fixed Telegram pause audit. No client-supplied SQL.
-- Snapshot status counts, call claim functions with synthetic keys, then ROLLBACK.
-- A failed statement still reaches ROLLBACK in this same session.
-- Prints only the total, the three allowed status counts, and four result markers.

\set ON_ERROR_STOP on
\set VERBOSITY terse
\set ECHO none
SET client_min_messages TO warning;

CREATE TEMP TABLE pause_audit_status (
  status text PRIMARY KEY,
  n bigint NOT NULL
);

CREATE TEMP TABLE pause_audit_total (
  n bigint NOT NULL
);

INSERT INTO pause_audit_status (status, n)
SELECT status, count(*)::bigint
FROM public.telegram_dispatch_log
GROUP BY status;

INSERT INTO pause_audit_status (status, n)
SELECT allowed.status, 0
FROM (VALUES ('pending'::text), ('sent'), ('failed')) AS allowed(status)
WHERE NOT EXISTS (
  SELECT 1 FROM pause_audit_status seen WHERE seen.status = allowed.status
);

INSERT INTO pause_audit_total (n)
SELECT count(*)::bigint FROM public.telegram_dispatch_log;

CREATE OR REPLACE FUNCTION pg_temp.assert_queue_unchanged()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  live_total bigint;
  snap_total bigint;
  mismatch bigint;
  known_total bigint;
BEGIN
  SELECT count(*) INTO live_total FROM public.telegram_dispatch_log;
  SELECT n INTO snap_total FROM pause_audit_total;
  IF snap_total IS NULL OR live_total IS DISTINCT FROM snap_total THEN
    RAISE EXCEPTION 'queue_total_changed';
  END IF;

  SELECT count(*) INTO mismatch
  FROM (
    SELECT status, count(*)::bigint AS n
    FROM public.telegram_dispatch_log
    GROUP BY status
  ) live
  FULL OUTER JOIN pause_audit_status snap USING (status)
  WHERE coalesce(live.n, 0) IS DISTINCT FROM coalesce(snap.n, 0);

  IF mismatch <> 0 THEN
    RAISE EXCEPTION 'queue_status_changed';
  END IF;

  SELECT coalesce(sum(n), 0) INTO known_total
  FROM pause_audit_status
  WHERE status IN ('pending', 'sent', 'failed');

  IF live_total IS DISTINCT FROM known_total THEN
    RAISE EXCEPTION 'queue_status_incomplete';
  END IF;
END;
$$;

\set claim_ok 0
\set rollback_ok 0
\set ON_ERROR_STOP off
BEGIN;
\if :ERROR
\else
DO $$
DECLARE
  legacy_body text;
  batch_body text;
  enabled_body text;
  enabled_batch_body text;
  claim_result text;
BEGIN
  SELECT p.prosrc INTO legacy_body
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'claim_telegram_dispatch'
    AND pg_get_function_identity_arguments(p.oid) = 'p_event_type text, p_entity_id uuid, p_recipient_user_id uuid';

  SELECT p.prosrc INTO batch_body
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'claim_telegram_dispatch_batch'
    AND pg_get_function_identity_arguments(p.oid) = 'p_event_type text, p_entity_ids uuid[], p_recipient_user_id uuid';

  SELECT p.prosrc INTO enabled_body
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'claim_telegram_dispatch_enabled'
    AND pg_get_function_identity_arguments(p.oid) = 'p_event_type text, p_entity_id uuid, p_recipient_user_id uuid';

  SELECT p.prosrc INTO enabled_batch_body
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'claim_telegram_dispatch_batch_enabled'
    AND pg_get_function_identity_arguments(p.oid) = 'p_event_type text, p_entity_ids uuid[], p_recipient_user_id uuid';

  IF position('telegram_claim_stub' IN coalesce(legacy_body, '')) = 0
     OR position('telegram_claim_stub' IN coalesce(batch_body, '')) = 0
     OR position('RETURN ''paused''' IN coalesce(legacy_body, '')) = 0
     OR position('RETURN ''paused''' IN coalesce(batch_body, '')) = 0 THEN
    RAISE EXCEPTION 'telegram_claim_stub_missing';
  END IF;

  IF legacy_body ~* '\yINSERT\y'
     OR legacy_body ~* '\yUPDATE\y'
     OR batch_body ~* '\yINSERT\y'
     OR batch_body ~* '\yUPDATE\y' THEN
    RAISE EXCEPTION 'telegram_claim_stub_writes';
  END IF;

  IF position('IS DISTINCT FROM ''service_role''' IN coalesce(enabled_body, '')) = 0
     OR position('IS DISTINCT FROM ''service_role''' IN coalesce(enabled_batch_body, '')) = 0
     OR position('RETURN ''paused''' IN coalesce(enabled_body, '')) = 0
     OR position('RETURN ''paused''' IN coalesce(enabled_batch_body, '')) = 0 THEN
    RAISE EXCEPTION 'telegram_claim_pause_version_missing';
  END IF;

  IF to_regprocedure('public.enforce_telegram_outbound_pause()') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM pg_event_trigger WHERE evtname = 'enforce_telegram_outbound_pause'
     ) THEN
    RAISE EXCEPTION 'telegram_claim_pause_trigger_missing';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.telegram_dispatch_log
    WHERE event_type = 'pause_audit'
       OR entity_id IN (
         '00000000-0000-4000-8000-0000000000a1'::uuid,
         '00000000-0000-4000-8000-0000000000a2'::uuid,
         '00000000-0000-4000-8000-0000000000a3'::uuid
       )
       OR recipient_user_id IN (
         '00000000-0000-4000-8000-0000000000a1'::uuid,
         '00000000-0000-4000-8000-0000000000a2'::uuid,
         '00000000-0000-4000-8000-0000000000a3'::uuid
       )
  ) THEN
    RAISE EXCEPTION 'synthetic_collision';
  END IF;

  claim_result := public.claim_telegram_dispatch(
    'pause_audit',
    '00000000-0000-4000-8000-0000000000a1'::uuid,
    '00000000-0000-4000-8000-0000000000a2'::uuid
  );
  IF claim_result IS DISTINCT FROM 'paused' THEN
    RAISE EXCEPTION 'legacy_claim_not_paused';
  END IF;

  claim_result := public.claim_telegram_dispatch_batch(
    'pause_audit',
    ARRAY['00000000-0000-4000-8000-0000000000a3'::uuid],
    '00000000-0000-4000-8000-0000000000a2'::uuid
  );
  IF claim_result IS DISTINCT FROM 'paused' THEN
    RAISE EXCEPTION 'legacy_batch_not_paused';
  END IF;

  claim_result := public.claim_telegram_dispatch_enabled(
    'pause_audit',
    '00000000-0000-4000-8000-0000000000a1'::uuid,
    '00000000-0000-4000-8000-0000000000a2'::uuid
  );
  IF claim_result IS DISTINCT FROM 'paused' THEN
    RAISE EXCEPTION 'enabled_claim_not_paused';
  END IF;

  claim_result := public.claim_telegram_dispatch_batch_enabled(
    'pause_audit',
    ARRAY['00000000-0000-4000-8000-0000000000a3'::uuid],
    '00000000-0000-4000-8000-0000000000a2'::uuid
  );
  IF claim_result IS DISTINCT FROM 'paused' THEN
    RAISE EXCEPTION 'enabled_batch_not_paused';
  END IF;

  PERFORM pg_temp.assert_queue_unchanged();
END
$$;
\if :ERROR
\set claim_ok 0
\else
\set claim_ok 1
\endif
\endif
ROLLBACK;
\if :ERROR
\set rollback_ok 0
\else
\set rollback_ok 1
\endif
\set ON_ERROR_STOP on
\if :claim_ok
\if :rollback_ok
DO $$ BEGIN PERFORM pg_temp.assert_queue_unchanged(); END $$;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.telegram_dispatch_log WHERE event_type = 'pause_audit'
  ) THEN
    RAISE EXCEPTION 'synthetic_residue';
  END IF;
END
$$;
SELECT 'TELEGRAM_QUEUE_TOTAL=' || count(*)::bigint
FROM public.telegram_dispatch_log;
SELECT 'TELEGRAM_QUEUE_STATUS ' || allowed.status || '=' || count(live.status)::bigint
FROM (VALUES ('failed'::text), ('pending'), ('sent')) AS allowed(status)
LEFT JOIN public.telegram_dispatch_log live ON live.status = allowed.status
GROUP BY allowed.status
ORDER BY allowed.status;
SELECT 'TELEGRAM_QUEUE_AGGREGATES_OK';
SELECT 'TELEGRAM_CLAIM_PAUSED_OK';
SELECT 'TELEGRAM_ROLLBACK_OK';
SELECT 'TELEGRAM_NO_SIDE_EFFECTS_OK';
\else
DO $$ BEGIN RAISE EXCEPTION 'telegram_pause_audit_failed'; END $$;
\endif
\else
DO $$ BEGIN RAISE EXCEPTION 'telegram_pause_audit_failed'; END $$;
\endif
