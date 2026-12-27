CREATE TABLE IF NOT EXISTS public.telegram_link_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.telegram_link_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telegram_link_tokens FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS telegram_link_tokens_expiry_idx
  ON public.telegram_link_tokens (expires_at);

CREATE OR REPLACE FUNCTION public.consume_telegram_link_token(p_token_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  linked_user_id uuid;
BEGIN
  UPDATE public.telegram_link_tokens
  SET used_at = now()
  WHERE token_hash = p_token_hash
    AND used_at IS NULL
    AND expires_at > now()
  RETURNING user_id INTO linked_user_id;
  RETURN linked_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_telegram_link_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_telegram_link_token(text) TO service_role;
