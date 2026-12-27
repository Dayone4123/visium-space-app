-- Program 7: atomic shared abuse budgets. service_role / Edge only.
-- Keys are hashed; raw IP/email are not stored in abuse_rate_buckets.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.abuse_rate_buckets (
  bucket text NOT NULL,
  key_hash bytea NOT NULL,
  window_start timestamptz NOT NULL,
  n integer NOT NULL DEFAULT 0 CHECK (n >= 0),
  PRIMARY KEY (bucket, key_hash, window_start)
);

CREATE INDEX IF NOT EXISTS abuse_rate_buckets_window_idx
  ON public.abuse_rate_buckets (window_start);

ALTER TABLE public.abuse_rate_buckets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.abuse_rate_buckets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.abuse_rate_buckets TO service_role;

ALTER TABLE public.otp_captcha_challenges
  ADD COLUMN IF NOT EXISTS ip_hash text;

CREATE INDEX IF NOT EXISTS otp_captcha_challenges_ip_hash_created_idx
  ON public.otp_captcha_challenges (ip_hash, created_at DESC);

CREATE OR REPLACE FUNCTION public.consume_abuse_budget(
  p_bucket text,
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  h bytea;
  w timestamptz;
  new_n integer;
  epoch_sec double precision;
BEGIN
  IF p_bucket IS NULL OR length(p_bucket) < 2 OR length(p_bucket) > 64 THEN
    RETURN false;
  END IF;
  IF p_key IS NULL OR length(p_key) < 1 OR length(p_key) > 256 THEN
    RETURN false;
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 10000 THEN
    RETURN false;
  END IF;
  IF p_window_seconds IS NULL OR p_window_seconds < 10 OR p_window_seconds > 86400 THEN
    RETURN false;
  END IF;

  h := digest(convert_to(p_bucket || chr(31) || lower(p_key), 'UTF8'), 'sha256'::text);
  epoch_sec := extract(epoch FROM clock_timestamp());
  w := to_timestamp(floor(epoch_sec / p_window_seconds) * p_window_seconds);

  INSERT INTO public.abuse_rate_buckets (bucket, key_hash, window_start, n)
  VALUES (p_bucket, h, w, 1)
  ON CONFLICT (bucket, key_hash, window_start)
  DO UPDATE SET n = public.abuse_rate_buckets.n + 1
  RETURNING n INTO new_n;

  DELETE FROM public.abuse_rate_buckets
  WHERE ctid IN (
    SELECT ctid
    FROM public.abuse_rate_buckets
    WHERE window_start < now() - interval '2 days'
    LIMIT 25
  );

  RETURN new_n <= p_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_otp_captcha(
  p_id uuid,
  p_answer integer,
  p_ip_hash text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  rec public.otp_captcha_challenges%ROWTYPE;
  n integer;
BEGIN
  IF p_id IS NULL OR p_answer IS NULL OR p_ip_hash IS NULL OR length(p_ip_hash) < 8 THEN
    RETURN 'invalid';
  END IF;

  SELECT * INTO rec
  FROM public.otp_captcha_challenges
  WHERE id = p_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'missing';
  END IF;
  IF rec.consumed_at IS NOT NULL THEN
    RETURN 'used';
  END IF;
  IF rec.expires_at <= now() THEN
    RETURN 'expired';
  END IF;
  IF rec.ip_hash IS NOT NULL AND rec.ip_hash IS DISTINCT FROM p_ip_hash THEN
    RETURN 'ip_mismatch';
  END IF;
  IF rec.answer <> p_answer THEN
    RETURN 'wrong';
  END IF;

  UPDATE public.otp_captcha_challenges
  SET consumed_at = now()
  WHERE id = p_id
    AND consumed_at IS NULL
  RETURNING 1 INTO n;

  IF n IS NULL THEN
    RETURN 'used';
  END IF;
  RETURN 'ok';
END;
$$;

-- Keep the historical name as a global hourly wrapper.
CREATE OR REPLACE FUNCTION public.otp_captcha_budget_ok(p_limit integer DEFAULT 80)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.consume_abuse_budget('otp_global', 'all', COALESCE(p_limit, 80), 3600);
$$;

REVOKE ALL ON FUNCTION public.consume_abuse_budget(text, text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_otp_captcha(uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.otp_captcha_budget_ok(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_abuse_budget(text, text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_otp_captcha(uuid, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.otp_captcha_budget_ok(integer) TO service_role;

COMMENT ON TABLE public.abuse_rate_buckets IS
  'Hashed fixed-window counters for OTP/guest/notify/invite. No raw IP or email.';
COMMENT ON FUNCTION public.consume_abuse_budget(text, text, integer, integer) IS
  'Atomic fixed-window consume. Returns true when the new count is within p_limit.';
