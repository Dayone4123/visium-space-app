-- Wave 3B trigger self-test. Uses TEMP tables + production trigger functions.
-- Safe: no telegram_dispatch_log writes, no real project/questionnaire rows.
-- Run inside a transaction and ROLLBACK.

BEGIN;

CREATE TEMP TABLE tq (
  is_completed boolean NOT NULL DEFAULT false,
  designer_file_url text,
  client_response_url text,
  telegram_epoch integer NOT NULL DEFAULT 0
);

CREATE TRIGGER tq_epoch
  BEFORE INSERT OR UPDATE ON tq
  FOR EACH ROW
  EXECUTE FUNCTION public.questionnaires_sync_telegram_epoch();

-- INSERT: epoch=0 even if client tries 999
INSERT INTO tq (is_completed, telegram_epoch) VALUES (false, 999);
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 0 THEN RAISE EXCEPTION 'insert epoch expected 0, got %', e; END IF;
END $$;

-- normal progress UPDATE: epoch unchanged
UPDATE tq SET is_completed = false;
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 0 THEN RAISE EXCEPTION 'progress epoch expected 0, got %', e; END IF;
END $$;

-- is_completed false→true: epoch unchanged
UPDATE tq SET is_completed = true;
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 0 THEN RAISE EXCEPTION 'complete epoch expected 0, got %', e; END IF;
END $$;

-- true→false: epoch +1
UPDATE tq SET is_completed = false;
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 1 THEN RAISE EXCEPTION 'reset complete epoch expected 1, got %', e; END IF;
END $$;

-- designer URL nonnull→null: epoch +1
UPDATE tq SET designer_file_url = 'x';
UPDATE tq SET designer_file_url = NULL;
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 2 THEN RAISE EXCEPTION 'designer url wipe epoch expected 2, got %', e; END IF;
END $$;

-- client URL nonnull→null: epoch +1
UPDATE tq SET client_response_url = 'y';
UPDATE tq SET client_response_url = NULL;
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 3 THEN RAISE EXCEPTION 'client url wipe epoch expected 3, got %', e; END IF;
END $$;

-- both URL clear + completion reset in one UPDATE: +1 only
UPDATE tq SET designer_file_url = 'a', client_response_url = 'b', is_completed = true;
UPDATE tq SET designer_file_url = NULL, client_response_url = NULL, is_completed = false, telegram_epoch = 999;
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 4 THEN RAISE EXCEPTION 'combined reset epoch expected 4, got %', e; END IF;
END $$;

-- manual epoch tamper on non-reset: blocked
UPDATE tq SET telegram_epoch = 50;
DO $$
DECLARE e int;
BEGIN
  SELECT telegram_epoch INTO e FROM tq;
  IF e <> 4 THEN RAISE EXCEPTION 'tamper epoch expected 4, got %', e; END IF;
END $$;

CREATE TEMP TABLE tp (
  workflow_completed jsonb NOT NULL DEFAULT '[]'::jsonb,
  workflow_notify_version bigint NOT NULL DEFAULT 0,
  workflow_last_added_stage text,
  workflow_notify_changed_at timestamptz
);

CREATE TRIGGER tp_wf
  BEFORE INSERT OR UPDATE ON tp
  FOR EACH ROW
  EXECUTE FUNCTION public.projects_sync_workflow_notify();

INSERT INTO tp (workflow_notify_version, workflow_last_added_stage) VALUES (9, 'MEASUREMENTS');
DO $$
DECLARE v bigint; last text;
BEGIN
  SELECT workflow_notify_version, workflow_last_added_stage INTO v, last FROM tp;
  IF v <> 0 OR last IS NOT NULL THEN
    RAISE EXCEPTION 'insert version/last expected 0/NULL, got %/%', v, last;
  END IF;
END $$;

-- unrelated update: version unchanged, tamper overwritten
UPDATE tp SET workflow_notify_version = 44, workflow_last_added_stage = 'CONTRACT';
DO $$
DECLARE v bigint; last text;
BEGIN
  SELECT workflow_notify_version, workflow_last_added_stage INTO v, last FROM tp;
  IF v <> 0 OR last IS NOT NULL THEN
    RAISE EXCEPTION 'unrelated tamper expected 0/NULL, got %/%', v, last;
  END IF;
END $$;

-- [] → [MEASUREMENTS]
UPDATE tp SET workflow_completed = '["MEASUREMENTS"]'::jsonb;
DO $$
DECLARE v bigint; last text;
BEGIN
  SELECT workflow_notify_version, workflow_last_added_stage INTO v, last FROM tp;
  IF v <> 1 OR last <> 'MEASUREMENTS' THEN
    RAISE EXCEPTION 'add one expected v1/MEASUREMENTS, got %/%', v, last;
  END IF;
END $$;

-- [MEASUREMENTS] → []
UPDATE tp SET workflow_completed = '[]'::jsonb;
DO $$
DECLARE v bigint; last text;
BEGIN
  SELECT workflow_notify_version, workflow_last_added_stage INTO v, last FROM tp;
  IF v <> 2 OR last IS NOT NULL THEN
    RAISE EXCEPTION 'uncomplete expected v2/NULL, got %/%', v, last;
  END IF;
END $$;

-- [] → [MEASUREMENTS] again
UPDATE tp SET workflow_completed = '["MEASUREMENTS"]'::jsonb;
DO $$
DECLARE v bigint; last text;
BEGIN
  SELECT workflow_notify_version, workflow_last_added_stage INTO v, last FROM tp;
  IF v <> 3 OR last <> 'MEASUREMENTS' THEN
    RAISE EXCEPTION 're-add expected v3/MEASUREMENTS, got %/%', v, last;
  END IF;
END $$;

-- add exactly one new stage: MEASUREMENTS → MEASUREMENTS+CONTRACT
UPDATE tp SET workflow_completed = '["MEASUREMENTS","CONTRACT"]'::jsonb;
DO $$
DECLARE v bigint; last text;
BEGIN
  SELECT workflow_notify_version, workflow_last_added_stage INTO v, last FROM tp;
  IF v <> 4 OR last <> 'CONTRACT' THEN
    RAISE EXCEPTION 'add one extra expected v4/CONTRACT, got %/%', v, last;
  END IF;
END $$;

-- add exactly two new stages in one UPDATE
UPDATE tp SET workflow_completed = '["MEASUREMENTS","CONTRACT","QUESTIONNAIRE","LAYOUTS"]'::jsonb;
DO $$
DECLARE v bigint; last text;
BEGIN
  SELECT workflow_notify_version, workflow_last_added_stage INTO v, last FROM tp;
  IF v <> 5 OR last IS NOT NULL THEN
    RAISE EXCEPTION 'add two extra expected v5/NULL, got %/%', v, last;
  END IF;
END $$;

ROLLBACK;

SELECT 'WAVE3B_TRIGGER_SELFTEST_OK' AS result;
