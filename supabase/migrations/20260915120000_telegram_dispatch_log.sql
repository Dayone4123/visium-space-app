-- Wave 1: idempotent Telegram dispatch log for server-side chat notifications.
-- Browser never writes this table. Edge notify-chat-message uses service_role.
-- Idempotent: deploy-ui.yml may re-run this file.

CREATE TABLE IF NOT EXISTS public.telegram_dispatch_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  entity_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed')),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS telegram_dispatch_log_event_entity_recipient_uidx
  ON public.telegram_dispatch_log (event_type, entity_id, recipient_user_id);

CREATE INDEX IF NOT EXISTS telegram_dispatch_log_status_updated_idx
  ON public.telegram_dispatch_log (status, updated_at);

ALTER TABLE public.telegram_dispatch_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.telegram_dispatch_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.telegram_dispatch_log TO service_role;

DROP POLICY IF EXISTS telegram_dispatch_log_no_client ON public.telegram_dispatch_log;

COMMENT ON TABLE public.telegram_dispatch_log IS
  'Server-side Telegram send claims. Unique (event_type, entity_id, recipient_user_id). pending/sent/failed so a transient send failure can retry.';

CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch(
  p_event_type text,
  p_entity_id uuid,
  p_recipient_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec public.telegram_dispatch_log%ROWTYPE;
BEGIN
  IF p_event_type IS NULL OR p_event_type = '' OR p_entity_id IS NULL OR p_recipient_user_id IS NULL THEN
    RETURN 'invalid';
  END IF;

  INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status)
  VALUES (p_event_type, p_entity_id, p_recipient_user_id, 'pending')
  ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING
  RETURNING * INTO rec;

  IF FOUND THEN
    RETURN 'claimed';
  END IF;

  SELECT * INTO rec
  FROM public.telegram_dispatch_log
  WHERE event_type = p_event_type
    AND entity_id = p_entity_id
    AND recipient_user_id = p_recipient_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'invalid';
  END IF;

  IF rec.status = 'sent' THEN
    RETURN 'already_sent';
  END IF;

  IF rec.status = 'failed'
     OR (rec.status = 'pending' AND rec.updated_at < now() - interval '30 seconds') THEN
    UPDATE public.telegram_dispatch_log
    SET status = 'pending',
        last_error = NULL,
        updated_at = now()
    WHERE id = rec.id;
    RETURN 'claimed';
  END IF;

  RETURN 'in_flight';
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_telegram_dispatch(
  p_event_type text,
  p_entity_id uuid,
  p_recipient_user_id uuid,
  p_status text,
  p_last_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_status NOT IN ('sent', 'failed') THEN
    RAISE EXCEPTION 'invalid_dispatch_status';
  END IF;

  UPDATE public.telegram_dispatch_log
  SET status = p_status,
      last_error = CASE
        WHEN p_status = 'failed' THEN left(coalesce(p_last_error, ''), 200)
        ELSE NULL
      END,
      updated_at = now()
  WHERE event_type = p_event_type
    AND entity_id = p_entity_id
    AND recipient_user_id = p_recipient_user_id
    AND status = 'pending';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_telegram_dispatch(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_telegram_dispatch(text, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch(text, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_telegram_dispatch(text, uuid, uuid, text, text) TO service_role;
