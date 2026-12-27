-- MAX bot bindings and idempotent outbound delivery.
-- Outbound delivery remains disabled unless MAX_OUTBOUND is exactly "on".

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS max_user_id text,
  ADD COLUMN IF NOT EXISTS max_chat_id text,
  ADD COLUMN IF NOT EXISTS max_linked_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_max_user_id_uidx
  ON public.profiles (max_user_id)
  WHERE max_user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.protect_profile_max_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.max_user_id := NULL;
      NEW.max_chat_id := NULL;
      NEW.max_linked_at := NULL;
    ELSE
      NEW.max_user_id := OLD.max_user_id;
      NEW.max_chat_id := OLD.max_chat_id;
      NEW.max_linked_at := OLD.max_linked_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_protect_max_fields ON public.profiles;
CREATE TRIGGER profiles_protect_max_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_max_fields();

REVOKE ALL ON FUNCTION public.protect_profile_max_fields() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.max_link_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS max_link_tokens_user_idx ON public.max_link_tokens (user_id);
CREATE INDEX IF NOT EXISTS max_link_tokens_expiry_idx ON public.max_link_tokens (expires_at);
ALTER TABLE public.max_link_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.max_link_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.max_link_tokens TO service_role;

CREATE OR REPLACE FUNCTION public.consume_max_link_token(p_token_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  linked_user_id uuid;
BEGIN
  UPDATE public.max_link_tokens
  SET used_at = now()
  WHERE token_hash = p_token_hash
    AND used_at IS NULL
    AND expires_at > now()
  RETURNING user_id INTO linked_user_id;
  RETURN linked_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_max_link_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_max_link_token(text) TO service_role;

CREATE TABLE IF NOT EXISTS public.max_dispatch_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  entity_key text NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempt_count integer NOT NULL DEFAULT 1,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT max_dispatch_log_event_unique UNIQUE (event_type, entity_key, recipient_user_id)
);

CREATE INDEX IF NOT EXISTS max_dispatch_log_status_updated_idx
  ON public.max_dispatch_log (status, updated_at);
ALTER TABLE public.max_dispatch_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.max_dispatch_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.max_dispatch_log TO service_role;

CREATE OR REPLACE FUNCTION public.claim_max_dispatch(
  p_event_type text,
  p_entity_key text,
  p_recipient_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec public.max_dispatch_log%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RETURN 'forbidden'; END IF;
  IF nullif(trim(p_event_type), '') IS NULL
     OR nullif(trim(p_entity_key), '') IS NULL
     OR p_recipient_user_id IS NULL THEN
    RETURN 'invalid';
  END IF;

  INSERT INTO public.max_dispatch_log (event_type, entity_key, recipient_user_id)
  VALUES (left(p_event_type, 120), left(p_entity_key, 500), p_recipient_user_id)
  ON CONFLICT (event_type, entity_key, recipient_user_id) DO NOTHING
  RETURNING * INTO rec;
  IF FOUND THEN RETURN 'claimed'; END IF;

  SELECT * INTO rec
  FROM public.max_dispatch_log
  WHERE event_type = left(p_event_type, 120)
    AND entity_key = left(p_entity_key, 500)
    AND recipient_user_id = p_recipient_user_id
  FOR UPDATE;

  IF NOT FOUND THEN RETURN 'invalid'; END IF;
  IF rec.status = 'sent' THEN RETURN 'already_sent'; END IF;
  IF rec.status = 'failed'
     OR (rec.status = 'pending' AND rec.updated_at < now() - interval '30 seconds') THEN
    UPDATE public.max_dispatch_log
    SET status = 'pending', last_error = NULL,
        attempt_count = attempt_count + 1, updated_at = now()
    WHERE id = rec.id;
    RETURN 'claimed';
  END IF;
  RETURN 'in_flight';
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_max_dispatch(
  p_event_type text,
  p_entity_key text,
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
  IF coalesce(auth.role(), '') <> 'service_role' THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF p_status NOT IN ('sent', 'failed') THEN RAISE EXCEPTION 'invalid_dispatch_status'; END IF;
  UPDATE public.max_dispatch_log
  SET status = p_status,
      last_error = CASE WHEN p_status = 'failed' THEN left(coalesce(p_last_error, ''), 200) ELSE NULL END,
      updated_at = now()
  WHERE event_type = left(p_event_type, 120)
    AND entity_key = left(p_entity_key, 500)
    AND recipient_user_id = p_recipient_user_id
    AND status = 'pending';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_max_dispatch(text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_max_dispatch(text, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_max_dispatch(text, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_max_dispatch(text, text, uuid, text, text) TO service_role;

COMMENT ON COLUMN public.profiles.max_user_id IS 'MAX user identifier set only by the verified bot webhook.';
COMMENT ON TABLE public.max_dispatch_log IS 'Server-only idempotency and retry state for MAX notifications.';
