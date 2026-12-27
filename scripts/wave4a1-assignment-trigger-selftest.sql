-- Wave 4A1 assignment_notify_version trigger self-test.
-- TEMP tables + production trigger function. ROLLBACK. No Telegram. No real projects.

BEGIN;

CREATE TEMP TABLE tp_asg (
  client_id uuid,
  client_email text,
  assignment_notify_version bigint NOT NULL DEFAULT 0,
  dummy text
);

CREATE TRIGGER tp_asg_sync
  BEFORE INSERT OR UPDATE ON tp_asg
  FOR EACH ROW
  EXECUTE FUNCTION public.projects_sync_assignment_notify();

-- A/B. historical-style / INSERT with no client/email → 0 (tamper 999 overwritten)
INSERT INTO tp_asg (assignment_notify_version) VALUES (999);
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 0 THEN RAISE EXCEPTION 'A/B insert empty expected 0, got %', v; END IF;
END $$;

-- C. INSERT with client_email → 1 even if browser tries 999
DELETE FROM tp_asg;
INSERT INTO tp_asg (client_email, assignment_notify_version) VALUES ('client@example.com', 999);
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 1 THEN RAISE EXCEPTION 'C insert email expected 1, got %', v; END IF;
END $$;

-- D. unrelated update: version unchanged
UPDATE tp_asg SET dummy = 'x', assignment_notify_version = 50;
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 1 THEN RAISE EXCEPTION 'D unrelated expected 1, got %', v; END IF;
END $$;

-- E. same email whitespace/case: unchanged
UPDATE tp_asg SET client_email = '  Client@Example.COM  ';
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 1 THEN RAISE EXCEPTION 'E case/space expected 1, got %', v; END IF;
END $$;

-- F. real email A→B: +1
UPDATE tp_asg SET client_email = 'other@example.com';
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 2 THEN RAISE EXCEPTION 'F email A→B expected 2, got %', v; END IF;
END $$;

-- G. client_id NULL→UUID: +1
UPDATE tp_asg SET client_id = '11111111-1111-4111-8111-111111111111';
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 3 THEN RAISE EXCEPTION 'G client_id null→uuid expected 3, got %', v; END IF;
END $$;

-- H. client_id UUID→different UUID: +1
UPDATE tp_asg SET client_id = '22222222-2222-4222-8222-222222222222';
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 4 THEN RAISE EXCEPTION 'H client_id change expected 4, got %', v; END IF;
END $$;

-- I. client id and email both changed in one UPDATE: +1 once
UPDATE tp_asg
SET client_id = '33333333-3333-4333-8333-333333333333',
    client_email = 'third@example.com';
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 5 THEN RAISE EXCEPTION 'I combined change expected 5, got %', v; END IF;
END $$;

-- J. manual version tamper: blocked
UPDATE tp_asg SET assignment_notify_version = 99;
DO $$
DECLARE v bigint;
BEGIN
  SELECT assignment_notify_version INTO v FROM tp_asg;
  IF v <> 5 THEN RAISE EXCEPTION 'J tamper expected 5, got %', v; END IF;
END $$;

ROLLBACK;

SELECT 'WAVE4A1_ASSIGNMENT_TRIGGER_SELFTEST_OK' AS result;
