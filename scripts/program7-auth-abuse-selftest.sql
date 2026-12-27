-- Program 7 abuse-budget self-test. No PII. Rolls back.
BEGIN;

DO $$
DECLARE
  ok1 boolean;
  ok2 boolean;
  ok3 boolean;
  other boolean;
  denied boolean;
  grant_ok boolean;
  captcha_id uuid;
  verdict text;
BEGIN
  IF to_regclass('public.abuse_rate_buckets') IS NULL THEN
    RAISE EXCEPTION 'P7 abuse_rate_buckets missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace nsp ON nsp.oid = p.pronamespace
    WHERE nsp.nspname = 'public' AND p.proname = 'consume_abuse_budget'
  ) THEN
    RAISE EXCEPTION 'P7 consume_abuse_budget missing';
  END IF;

  SELECT public.consume_abuse_budget('p7_selftest', 'alpha', 3, 3600) INTO ok1;
  SELECT public.consume_abuse_budget('p7_selftest', 'alpha', 3, 3600) INTO ok2;
  SELECT public.consume_abuse_budget('p7_selftest', 'alpha', 3, 3600) INTO ok3;
  SELECT public.consume_abuse_budget('p7_selftest', 'beta', 3, 3600) INTO other;
  SELECT public.consume_abuse_budget('p7_selftest', 'alpha', 3, 3600) INTO denied;

  IF ok1 IS NOT TRUE OR ok2 IS NOT TRUE OR ok3 IS NOT TRUE THEN
    RAISE EXCEPTION 'P7 first three alpha consumes must succeed';
  END IF;
  IF other IS NOT TRUE THEN
    RAISE EXCEPTION 'P7 beta key must be isolated from alpha';
  END IF;
  IF denied IS NOT FALSE THEN
    RAISE EXCEPTION 'P7 fourth alpha consume must deny';
  END IF;

  IF has_function_privilege('anon', 'public.consume_abuse_budget(text, text, integer, integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.consume_abuse_budget(text, text, integer, integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.consume_otp_captcha(uuid, integer, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.consume_otp_captcha(uuid, integer, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P7 abuse RPCs executable by API roles';
  END IF;

  IF has_table_privilege('anon', 'public.abuse_rate_buckets', 'SELECT')
     OR has_table_privilege('authenticated', 'public.abuse_rate_buckets', 'SELECT') THEN
    RAISE EXCEPTION 'P7 abuse_rate_buckets readable by API roles';
  END IF;

  INSERT INTO public.otp_captcha_challenges (answer, ip_hash, expires_at)
  VALUES (9, 'hash-alpha', now() + interval '10 minutes')
  RETURNING id INTO captcha_id;

  SELECT public.consume_otp_captcha(captcha_id, 8, 'hash-alpha') INTO verdict;
  IF verdict <> 'wrong' THEN
    RAISE EXCEPTION 'P7 captcha wrong answer expected, got %', verdict;
  END IF;
  SELECT public.consume_otp_captcha(captcha_id, 9, 'hash-bravo') INTO verdict;
  IF verdict <> 'ip_mismatch' THEN
    RAISE EXCEPTION 'P7 captcha ip bind expected, got %', verdict;
  END IF;
  SELECT public.consume_otp_captcha(captcha_id, 9, 'hash-alpha') INTO verdict;
  IF verdict <> 'ok' THEN
    RAISE EXCEPTION 'P7 captcha consume expected ok, got %', verdict;
  END IF;
  SELECT public.consume_otp_captcha(captcha_id, 9, 'hash-alpha') INTO verdict;
  IF verdict <> 'used' THEN
    RAISE EXCEPTION 'P7 captcha replay expected used, got %', verdict;
  END IF;

  SELECT has_function_privilege('service_role', 'public.consume_abuse_budget(text, text, integer, integer)', 'EXECUTE')
    INTO grant_ok;
  IF grant_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'P7 service_role lost consume_abuse_budget';
  END IF;

  RAISE NOTICE 'P7 abuse selftest OK';
END $$;

ROLLBACK;
