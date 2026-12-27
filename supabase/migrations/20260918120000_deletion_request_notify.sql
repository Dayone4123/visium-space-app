-- Wave 4B1: deletion request FILED/RESOLVED Telegram (narrow Edge) + terminal status lock.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. Does not UPDATE existing deletion_requests rows.
-- Historical telegram_dispatch_log seed is INSERT ... ON CONFLICT DO NOTHING (status sent).

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.deletion_requests
    WHERE status IS NULL
       OR status NOT IN ('pending', 'approved', 'rejected')
  ) THEN
    RAISE NOTICE 'deletion_requests has non-canonical status values; skip status CHECK';
  ELSIF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'deletion_requests_status_check'
  ) THEN
    ALTER TABLE public.deletion_requests
      ADD CONSTRAINT deletion_requests_status_check
      CHECK (status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.deletion_requests_protect_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status IS NOT DISTINCT FROM 'pending'
     AND NEW.status IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'deletion_request_terminal_status'
    USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS deletion_requests_protect_status ON public.deletion_requests;
CREATE TRIGGER deletion_requests_protect_status
  BEFORE UPDATE ON public.deletion_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.deletion_requests_protect_status();

COMMENT ON FUNCTION public.deletion_requests_protect_status() IS
  'Wave 4B1: pending may become approved or rejected once. Same-status updates allowed. Terminal status cannot change.';

-- Historical seed: block replay of existing request ids on first narrow Edge call.
-- Admin sentinel matches notify-support-message / registration admin fan-out.
-- Target/requester rows use only stored UUIDs (no invented ids, no profile FK lookup).
INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status)
SELECT seed.event_type, seed.entity_id, seed.recipient_user_id, 'sent'
FROM (
  SELECT
    'DELETION_REQUEST_FILED'::text AS event_type,
    r.id AS entity_id,
    '00000000-0000-0000-0000-000000000001'::uuid AS recipient_user_id
  FROM public.deletion_requests r
  UNION
  SELECT
    'DELETION_REQUEST_FILED',
    r.id,
    r.user_id
  FROM public.deletion_requests r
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
  FROM public.deletion_requests r
  WHERE r.status IN ('approved', 'rejected')
  UNION
  SELECT
    CASE r.status
      WHEN 'approved' THEN 'DELETION_REQUEST_RESOLVED_APPROVED'
      WHEN 'rejected' THEN 'DELETION_REQUEST_RESOLVED_REJECTED'
    END,
    r.id,
    r.user_id
  FROM public.deletion_requests r
  WHERE r.status IN ('approved', 'rejected')
    AND r.user_id IS NOT NULL
  UNION
  SELECT
    CASE r.status
      WHEN 'approved' THEN 'DELETION_REQUEST_RESOLVED_APPROVED'
      WHEN 'rejected' THEN 'DELETION_REQUEST_RESOLVED_REJECTED'
    END,
    r.id,
    r.requester_id
  FROM public.deletion_requests r
  WHERE r.status IN ('approved', 'rejected')
    AND r.requester_id IS NOT NULL
) AS seed(event_type, entity_id, recipient_user_id)
WHERE seed.event_type IS NOT NULL
  AND seed.entity_id IS NOT NULL
  AND seed.recipient_user_id IS NOT NULL
ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING;
