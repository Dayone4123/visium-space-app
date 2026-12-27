-- Wave 4B1 deletion-request status lock + seed-shape self-test.
-- TEMP fixtures + transaction rollback. No Telegram. No public mutations.

BEGIN;

CREATE TEMP TABLE td_req (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text NOT NULL DEFAULT 'pending',
  reason text
);

CREATE TRIGGER td_req_protect
  BEFORE UPDATE ON td_req
  FOR EACH ROW
  EXECUTE FUNCTION public.deletion_requests_protect_status();

CREATE TEMP TABLE td_log (
  event_type text NOT NULL,
  entity_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'sent',
  PRIMARY KEY (event_type, entity_id, recipient_user_id)
);

CREATE TEMP TABLE td_seed_src (
  id uuid PRIMARY KEY,
  status text NOT NULL,
  request_kind text NOT NULL,
  user_id uuid,
  requester_id uuid
);

-- Production objects present
DO $$
DECLARE
  trg text;
  public_req bigint;
  public_log bigint;
BEGIN
  IF to_regclass('public.deletion_requests') IS NULL THEN
    RAISE EXCEPTION 'missing deletion_requests';
  END IF;
  IF to_regprocedure('public.deletion_requests_protect_status()') IS NULL THEN
    RAISE EXCEPTION 'missing deletion_requests_protect_status';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'deletion_requests'
      AND t.tgname = 'deletion_requests_protect_status'
      AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'missing deletion_requests_protect_status trigger';
  END IF;

  SELECT pg_get_triggerdef(t.oid) INTO trg
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'deletion_requests'
    AND t.tgname = 'deletion_requests_protect_status'
    AND NOT t.tgisinternal;
  IF trg IS NULL OR trg !~* 'BEFORE UPDATE' THEN
    RAISE EXCEPTION 'status trigger is not BEFORE UPDATE: %', trg;
  END IF;

  SELECT count(*) INTO public_req FROM public.deletion_requests;
  SELECT count(*) INTO public_log FROM public.telegram_dispatch_log;
  PERFORM set_config('vizium.wave4b1_req_before', public_req::text, true);
  PERFORM set_config('vizium.wave4b1_log_before', public_log::text, true);
END $$;

-- A. pending → approved PASS
INSERT INTO td_req (id, status) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'pending');
UPDATE td_req SET status = 'approved' WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
DO $$
DECLARE v text;
BEGIN
  SELECT status INTO v FROM td_req WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF v IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'A pending→approved expected approved, got %', v; END IF;
END $$;

-- B. pending → rejected PASS
INSERT INTO td_req (id, status) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'pending');
UPDATE td_req SET status = 'rejected' WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
DO $$
DECLARE v text;
BEGIN
  SELECT status INTO v FROM td_req WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  IF v IS DISTINCT FROM 'rejected' THEN RAISE EXCEPTION 'B pending→rejected expected rejected, got %', v; END IF;
END $$;

-- C. approved → rejected BLOCK
DO $$
BEGIN
  UPDATE td_req SET status = 'rejected' WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  RAISE EXCEPTION 'C approved→rejected should have been blocked';
EXCEPTION
  WHEN others THEN
    IF SQLERRM NOT LIKE '%deletion_request_terminal_status%' THEN
      RAISE;
    END IF;
END $$;
DO $$
DECLARE v text;
BEGIN
  SELECT status INTO v FROM td_req WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF v IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'C status mutated, got %', v; END IF;
END $$;

-- D. rejected → approved BLOCK
DO $$
BEGIN
  UPDATE td_req SET status = 'approved' WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  RAISE EXCEPTION 'D rejected→approved should have been blocked';
EXCEPTION
  WHEN others THEN
    IF SQLERRM NOT LIKE '%deletion_request_terminal_status%' THEN
      RAISE;
    END IF;
END $$;

-- E. approved → pending BLOCK
DO $$
BEGIN
  UPDATE td_req SET status = 'pending' WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  RAISE EXCEPTION 'E approved→pending should have been blocked';
EXCEPTION
  WHEN others THEN
    IF SQLERRM NOT LIKE '%deletion_request_terminal_status%' THEN
      RAISE;
    END IF;
END $$;

-- F. rejected → pending BLOCK
DO $$
BEGIN
  UPDATE td_req SET status = 'pending' WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  RAISE EXCEPTION 'F rejected→pending should have been blocked';
EXCEPTION
  WHEN others THEN
    IF SQLERRM NOT LIKE '%deletion_request_terminal_status%' THEN
      RAISE;
    END IF;
END $$;

-- G. unrelated UPDATE while pending allowed
INSERT INTO td_req (id, status, reason) VALUES ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'pending', 'old');
UPDATE td_req SET reason = 'new' WHERE id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
DO $$
DECLARE v text; s text;
BEGIN
  SELECT reason, status INTO v, s FROM td_req WHERE id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
  IF v IS DISTINCT FROM 'new' OR s IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'G unrelated pending update failed';
  END IF;
END $$;

-- H. unrelated UPDATE while terminal allowed
UPDATE td_req SET reason = 'archive-note' WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
DO $$
DECLARE v text; s text;
BEGIN
  SELECT reason, status INTO v, s FROM td_req WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF v IS DISTINCT FROM 'archive-note' OR s IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'H unrelated terminal update failed';
  END IF;
END $$;

-- I. same terminal → same terminal no-op allowed
UPDATE td_req SET status = 'approved' WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
DO $$
DECLARE v text;
BEGIN
  SELECT status INTO v FROM td_req WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  IF v IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'I same-terminal no-op failed'; END IF;
END $$;

-- Seed shape: admin sentinel + designer target + resolved recipients; ON CONFLICT idempotent
INSERT INTO td_seed_src (id, status, request_kind, user_id, requester_id) VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'pending',
    'designer_client',
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333'
  ),
  (
    '44444444-4444-4444-8444-444444444444',
    'approved',
    'designer_project',
    '55555555-5555-4555-8555-555555555555',
    '66666666-6666-4666-8666-666666666666'
  ),
  (
    '77777777-7777-4777-8777-777777777777',
    'rejected',
    'self',
    '88888888-8888-4888-8888-888888888888',
    '88888888-8888-4888-8888-888888888888'
  );

INSERT INTO td_log (event_type, entity_id, recipient_user_id, status)
SELECT seed.event_type, seed.entity_id, seed.recipient_user_id, 'sent'
FROM (
  SELECT 'DELETION_REQUEST_FILED'::text, r.id, '00000000-0000-0000-0000-000000000001'::uuid
  FROM td_seed_src r
  UNION
  SELECT 'DELETION_REQUEST_FILED', r.id, r.user_id
  FROM td_seed_src r
  WHERE r.request_kind IN ('designer_client', 'designer_project')
    AND r.user_id IS NOT NULL
    AND r.user_id IS DISTINCT FROM r.requester_id
  UNION
  SELECT
    CASE r.status
      WHEN 'approved' THEN 'DELETION_REQUEST_RESOLVED_APPROVED'
      WHEN 'rejected' THEN 'DELETION_REQUEST_RESOLVED_REJECTED'
    END,
    r.id,
    '00000000-0000-0000-0000-000000000001'::uuid
  FROM td_seed_src r
  WHERE r.status IN ('approved', 'rejected')
  UNION
  SELECT
    CASE r.status
      WHEN 'approved' THEN 'DELETION_REQUEST_RESOLVED_APPROVED'
      WHEN 'rejected' THEN 'DELETION_REQUEST_RESOLVED_REJECTED'
    END,
    r.id,
    r.user_id
  FROM td_seed_src r
  WHERE r.status IN ('approved', 'rejected') AND r.user_id IS NOT NULL
  UNION
  SELECT
    CASE r.status
      WHEN 'approved' THEN 'DELETION_REQUEST_RESOLVED_APPROVED'
      WHEN 'rejected' THEN 'DELETION_REQUEST_RESOLVED_REJECTED'
    END,
    r.id,
    r.requester_id
  FROM td_seed_src r
  WHERE r.status IN ('approved', 'rejected') AND r.requester_id IS NOT NULL
) AS seed(event_type, entity_id, recipient_user_id)
WHERE seed.event_type IS NOT NULL
ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING;

DO $$
DECLARE
  filed_pending int;
  filed_self int;
  resolved_approved int;
  resolved_rejected int;
BEGIN
  SELECT count(*) INTO filed_pending
  FROM td_log
  WHERE event_type = 'DELETION_REQUEST_FILED'
    AND entity_id = '11111111-1111-4111-8111-111111111111';
  -- admin + target
  IF filed_pending <> 2 THEN RAISE EXCEPTION 'seed filed pending expected 2, got %', filed_pending; END IF;

  SELECT count(*) INTO filed_self
  FROM td_log
  WHERE event_type = 'DELETION_REQUEST_FILED'
    AND entity_id = '77777777-7777-4777-8777-777777777777';
  -- self: admin only (no extra target because kind is not designer_*)
  IF filed_self <> 1 THEN RAISE EXCEPTION 'seed filed self expected 1 admin, got %', filed_self; END IF;

  SELECT count(*) INTO resolved_approved
  FROM td_log
  WHERE event_type = 'DELETION_REQUEST_RESOLVED_APPROVED'
    AND entity_id = '44444444-4444-4444-8444-444444444444';
  -- admin + target + requester
  IF resolved_approved <> 3 THEN RAISE EXCEPTION 'seed resolved approved expected 3, got %', resolved_approved; END IF;

  SELECT count(*) INTO resolved_rejected
  FROM td_log
  WHERE event_type = 'DELETION_REQUEST_RESOLVED_REJECTED'
    AND entity_id = '77777777-7777-4777-8777-777777777777';
  -- admin + user_id/requester (same uuid) = 2
  IF resolved_rejected <> 2 THEN RAISE EXCEPTION 'seed resolved rejected expected 2, got %', resolved_rejected; END IF;
END $$;

-- Re-seed is idempotent
INSERT INTO td_log (event_type, entity_id, recipient_user_id, status)
SELECT 'DELETION_REQUEST_FILED', '11111111-1111-4111-8111-111111111111'::uuid,
       '00000000-0000-0000-0000-000000000001'::uuid, 'sent'
ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING;

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM td_log;
  IF n <> 10 THEN RAISE EXCEPTION 'seed total expected 10 unique rows, got %', n; END IF;
END $$;

-- Public tables unchanged
DO $$
DECLARE
  public_req bigint;
  public_log bigint;
BEGIN
  SELECT count(*) INTO public_req FROM public.deletion_requests;
  SELECT count(*) INTO public_log FROM public.telegram_dispatch_log;
  IF public_req <> current_setting('vizium.wave4b1_req_before')::bigint THEN
    RAISE EXCEPTION 'public deletion_requests mutated during selftest';
  END IF;
  IF public_log <> current_setting('vizium.wave4b1_log_before')::bigint THEN
    RAISE EXCEPTION 'public telegram_dispatch_log mutated during selftest';
  END IF;
END $$;

ROLLBACK;

SELECT 'WAVE4B1_DELETION_REQUEST_NOTIFY_SELFTEST_OK' AS result;
