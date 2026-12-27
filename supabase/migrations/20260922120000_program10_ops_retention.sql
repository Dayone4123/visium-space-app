-- Program 10: hashed abuse-counter and captcha challenge retention.
-- No raw IP/email. Called from vizium-backup.sh after a successful backup.

CREATE OR REPLACE FUNCTION public.purge_ops_retention()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n integer := 0;
  x integer;
BEGIN
  DELETE FROM public.abuse_rate_buckets
  WHERE window_start < now() - interval '7 days';
  GET DIAGNOSTICS x = ROW_COUNT;
  n := n + x;

  DELETE FROM public.otp_captcha_challenges
  WHERE created_at < now() - interval '7 days';
  GET DIAGNOSTICS x = ROW_COUNT;
  n := n + x;

  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_ops_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_ops_retention() TO service_role;

COMMENT ON FUNCTION public.purge_ops_retention() IS
  'Deletes hashed abuse buckets and expired captcha rows older than 7 days. No PII.';
