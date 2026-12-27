-- Wave 3A: files.approval_status_version + atomic telegram batch claim.
-- Idempotent: deploy-ui.yml may re-run this file.

ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS approval_status_version bigint NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.files.approval_status_version IS
  'Server-maintained. Increments only when approval_status changes. Used as Telegram decision idempotency version.';

CREATE OR REPLACE FUNCTION public.files_sync_approval_status_version()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.approval_status_version := 0;
    RETURN NEW;
  END IF;

  IF OLD.approval_status IS DISTINCT FROM NEW.approval_status THEN
    NEW.approval_status_version := COALESCE(OLD.approval_status_version, 0) + 1;
  ELSE
    NEW.approval_status_version := COALESCE(OLD.approval_status_version, 0);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS files_sync_approval_status_version ON public.files;
CREATE TRIGGER files_sync_approval_status_version
  BEFORE INSERT OR UPDATE ON public.files
  FOR EACH ROW
  EXECUTE FUNCTION public.files_sync_approval_status_version();

CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch_batch(
  p_event_type text,
  p_entity_ids uuid[],
  p_recipient_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids uuid[];
  n int;
  rec public.telegram_dispatch_log%ROWTYPE;
  existing_count int := 0;
  sent_count int := 0;
  has_fresh_pending boolean := false;
BEGIN
  IF p_event_type IS NULL OR p_event_type = '' OR p_recipient_user_id IS NULL THEN
    RETURN 'invalid';
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT x
    FROM unnest(COALESCE(p_entity_ids, ARRAY[]::uuid[])) AS x
    WHERE x IS NOT NULL
    ORDER BY x
  ) INTO ids;

  n := COALESCE(array_length(ids, 1), 0);
  IF n < 1 OR n > 40 THEN
    RETURN 'invalid';
  END IF;

  -- Serialize concurrent retries of the same canonical batch so one claim
  -- cannot split into two Telegram sends.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      p_event_type || chr(31) || p_recipient_user_id::text || chr(31) || array_to_string(ids, ','),
      0
    )
  );

  FOR rec IN
    SELECT *
    FROM public.telegram_dispatch_log
    WHERE event_type = p_event_type
      AND recipient_user_id = p_recipient_user_id
      AND entity_id = ANY (ids)
    ORDER BY entity_id
    FOR UPDATE
  LOOP
    existing_count := existing_count + 1;
    IF rec.status = 'sent' THEN
      sent_count := sent_count + 1;
    ELSIF rec.status = 'pending' AND rec.updated_at >= now() - interval '30 seconds' THEN
      has_fresh_pending := true;
    END IF;
  END LOOP;

  IF has_fresh_pending THEN
    RETURN 'in_flight';
  END IF;

  IF existing_count = n AND sent_count = n THEN
    RETURN 'already_sent';
  END IF;

  IF sent_count > 0 THEN
    RETURN 'in_flight';
  END IF;

  INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status, last_error, updated_at)
  SELECT p_event_type, x, p_recipient_user_id, 'pending', NULL, now()
  FROM unnest(ids) AS x
  ON CONFLICT (event_type, entity_id, recipient_user_id)
  DO UPDATE SET
    status = 'pending',
    last_error = NULL,
    updated_at = now();

  RETURN 'claimed';
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_telegram_dispatch_batch(
  p_event_type text,
  p_entity_ids uuid[],
  p_recipient_user_id uuid,
  p_status text,
  p_last_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids uuid[];
BEGIN
  IF p_status NOT IN ('sent', 'failed') THEN
    RAISE EXCEPTION 'invalid_dispatch_status';
  END IF;
  IF p_event_type IS NULL OR p_event_type = '' OR p_recipient_user_id IS NULL THEN
    RETURN;
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT x
    FROM unnest(COALESCE(p_entity_ids, ARRAY[]::uuid[])) AS x
    WHERE x IS NOT NULL
    ORDER BY x
  ) INTO ids;

  IF COALESCE(array_length(ids, 1), 0) = 0 THEN
    RETURN;
  END IF;

  UPDATE public.telegram_dispatch_log
  SET status = p_status,
      last_error = CASE
        WHEN p_status = 'failed' THEN left(coalesce(p_last_error, ''), 200)
        ELSE NULL
      END,
      updated_at = now()
  WHERE event_type = p_event_type
    AND recipient_user_id = p_recipient_user_id
    AND entity_id = ANY (ids)
    AND status = 'pending';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_telegram_dispatch_batch(text, uuid[], uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_telegram_dispatch_batch(text, uuid[], uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch_batch(text, uuid[], uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_telegram_dispatch_batch(text, uuid[], uuid, text, text) TO service_role;
