-- Капча и общий бюджет OTP. Таблицы только для service_role (Edge Function).
-- Браузер и anon/authenticated не читают ответы.

CREATE TABLE IF NOT EXISTS public.otp_captcha_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  answer smallint NOT NULL,
  ip inet,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);

CREATE INDEX IF NOT EXISTS otp_captcha_challenges_ip_created_idx
  ON public.otp_captcha_challenges (ip, created_at DESC);

CREATE TABLE IF NOT EXISTS public.otp_send_log (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS otp_send_log_created_idx
  ON public.otp_send_log (created_at DESC);

ALTER TABLE public.otp_captcha_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_send_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.otp_captcha_challenges FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.otp_send_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.otp_captcha_challenges TO service_role;
GRANT ALL ON public.otp_send_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.otp_send_log_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.otp_captcha_budget_ok(p_limit int DEFAULT 80)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n int;
BEGIN
  DELETE FROM public.otp_send_log WHERE created_at < now() - interval '1 hour';
  SELECT count(*)::int INTO n FROM public.otp_send_log;
  IF n >= p_limit THEN
    RETURN false;
  END IF;
  INSERT INTO public.otp_send_log DEFAULT VALUES;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.otp_captcha_budget_ok(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.otp_captcha_budget_ok(int) TO service_role;
