-- FINAL GENERIC CLEANUP self-test.
-- TEMP + transaction rollback. No Telegram. No well-formed service_role SEND_NOTIFICATION.

-- Session-level counts (autocommit) so they survive the later ROLLBACK.
DO $$
DECLARE
  support_n bigint;
  dispatch_n bigint;
  alert_n bigint;
  session_n bigint;
  v1_n bigint;
BEGIN
  SELECT count(*) INTO support_n FROM public.support_messages;
  SELECT count(*) INTO dispatch_n FROM public.telegram_dispatch_log;
  SELECT count(*) INTO alert_n FROM public.moderation_alerts;
  SELECT count(*) INTO session_n FROM public.guest_support_sessions;
  SELECT count(*) INTO v1_n FROM public.support_messages WHERE guest_notice_version = 1;
  PERFORM set_config('vizium.fgc_support_before', support_n::text, false);
  PERFORM set_config('vizium.fgc_dispatch_before', dispatch_n::text, false);
  PERFORM set_config('vizium.fgc_alerts_before', alert_n::text, false);
  PERFORM set_config('vizium.fgc_session_before', session_n::text, false);
  PERFORM set_config('vizium.fgc_v1_before', v1_n::text, false);
END $$;

BEGIN;

DO $$
DECLARE
  col_default text;
  col_notnull boolean;
  chk_ok boolean;
  trg_ok boolean;
  src text;
  after_src text;
BEGIN
  -- A/B column exists, NOT NULL, default 0
  SELECT pg_get_expr(d.adbin, d.adrelid), a.attnotnull
    INTO col_default, col_notnull
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE n.nspname = 'public'
    AND c.relname = 'support_messages'
    AND a.attname = 'guest_notice_version'
    AND a.attnum > 0
    AND NOT a.attisdropped;
  IF col_default IS NULL THEN
    RAISE EXCEPTION 'A missing support_messages.guest_notice_version';
  END IF;
  IF NOT col_notnull THEN
    RAISE EXCEPTION 'A guest_notice_version must be NOT NULL';
  END IF;
  IF col_default !~ '(^|::)0' AND col_default <> '0' THEN
    RAISE EXCEPTION 'B guest_notice_version default must be 0, got %', col_default;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'support_messages_guest_notice_version_chk'
  ) INTO chk_ok;
  IF NOT chk_ok THEN
    RAISE EXCEPTION 'A missing guest_notice_version CHECK';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'support_messages'
      AND t.tgname = 'support_messages_guest_notice_version'
      AND NOT t.tgisinternal
  ) INTO trg_ok;
  IF NOT trg_ok THEN
    RAISE EXCEPTION 'E missing support_messages_guest_notice_version trigger';
  END IF;

  src := pg_get_functiondef('public.protect_support_guest_notice_version()'::regprocedure);
  IF src IS NULL THEN
    RAISE EXCEPTION 'E missing protect_support_guest_notice_version';
  END IF;
  IF src NOT LIKE '%authenticated%' THEN
    RAISE EXCEPTION 'E trigger must block authenticated forge';
  END IF;
  IF src NOT LIKE '%OLD.guest_notice_version%' THEN
    RAISE EXCEPTION 'E UPDATE must freeze guest_notice_version';
  END IF;
  IF src ~* 'net\.http_post|pg_net|http_post|SEND_NOTIFICATION|eyJ|bearer ' THEN
    RAISE EXCEPTION 'protect_support_guest_notice_version must not send Telegram/HTTP';
  END IF;

  -- F no historical backfill in the protector (eligibility only; never UPDATE SET version)
  IF src LIKE '%UPDATE public.support_messages SET guest_notice_version%' THEN
    RAISE EXCEPTION 'F protector must not backfill guest_notice_version';
  END IF;

  -- G dispatch identity is documented on the protector; Edge uses GUEST_SUPPORT_MESSAGE / support_messages.id / admin sentinel
  IF src NOT LIKE '%guest_id IS NOT NULL%' OR src NOT LIKE '%sender_type%' THEN
    RAISE EXCEPTION 'G guest origin gate missing';
  END IF;

  -- H moderation event type remains separate
  after_src := pg_get_functiondef('public.after_chat_moderation_notify()'::regprocedure);
  IF after_src LIKE '%GUEST_SUPPORT_MESSAGE%' THEN
    RAISE EXCEPTION 'H after_chat_moderation_notify must not merge guest notice';
  END IF;
  IF after_src NOT LIKE '%telegram_event_version%' THEN
    RAISE EXCEPTION 'H moderation version gate missing';
  END IF;

  -- J Wave 2 support notify RPC/claim type is not this column
  IF to_regprocedure('public.claim_telegram_dispatch(text, uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'J claim_telegram_dispatch missing';
  END IF;
END $$;

-- C historical-shaped row / omitted column remains 0
DO $$
DECLARE
  v integer;
BEGIN
  CREATE TEMP TABLE wave_fgc_version_probe (
    LIKE public.support_messages INCLUDING DEFAULTS
  ) ON COMMIT DROP;
  INSERT INTO wave_fgc_version_probe (payload, sender_type)
  VALUES ('cleanup-selftest-default', 'user');
  SELECT guest_notice_version INTO v FROM wave_fgc_version_probe LIMIT 1;
  IF v IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'C historical/default guest_notice_version must be 0, got %', v;
  END IF;
END $$;

-- D trusted guest-origin INSERT may store 1
-- E authenticated/client-shaped cannot forge 1; UPDATE freezes
DO $$
DECLARE
  gid uuid := gen_random_uuid();
  uid uuid;
  inserted uuid;
  v integer;
  auth_insert_ok boolean := false;
  auth_version integer;
BEGIN
  INSERT INTO public.guest_support_sessions (id, secret_hash)
  VALUES (gid, 'wave-final-generic-cleanup-selftest');

  INSERT INTO public.support_messages (
    user_id, guest_id, payload, sender_type, guest_notice_version
  ) VALUES (
    NULL, gid, 'wave-final-generic-cleanup-selftest-guest', 'user', 1
  ) RETURNING id, guest_notice_version INTO inserted, v;
  IF v IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'D trusted guest insert must store version 1, got %', v;
  END IF;

  SELECT id INTO uid FROM public.profiles LIMIT 1;
  IF uid IS NOT NULL THEN
    INSERT INTO public.support_messages (
      user_id, guest_id, payload, sender_type, guest_notice_version
    ) VALUES (
      uid, NULL, 'wave-final-generic-cleanup-selftest-cabinet', 'user', 1
    ) RETURNING id, guest_notice_version INTO inserted, v;
    IF v IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'E non-guest insert must store version 0, got %', v;
    END IF;
    UPDATE public.support_messages
      SET guest_notice_version = 1
      WHERE id = inserted;
    SELECT guest_notice_version INTO v FROM public.support_messages WHERE id = inserted;
    IF v IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'E UPDATE must not forge version 1, got %', v;
    END IF;
  END IF;

  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    INSERT INTO public.support_messages (
      user_id, guest_id, payload, sender_type, guest_notice_version
    ) VALUES (
      uid, NULL, 'wave-final-generic-cleanup-selftest-auth', 'user', 1
    ) RETURNING guest_notice_version INTO auth_version;
    auth_insert_ok := true;
    EXECUTE 'RESET ROLE';
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    auth_insert_ok := false;
  END;
  IF auth_insert_ok AND auth_version IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'E authenticated INSERT must not store version 1, got %', auth_version;
  END IF;
END $$;

ROLLBACK;

DO $$
DECLARE
  support_n bigint;
  dispatch_n bigint;
  alert_n bigint;
  session_n bigint;
  v1_n bigint;
BEGIN
  SELECT count(*) INTO support_n FROM public.support_messages;
  SELECT count(*) INTO dispatch_n FROM public.telegram_dispatch_log;
  SELECT count(*) INTO alert_n FROM public.moderation_alerts;
  SELECT count(*) INTO session_n FROM public.guest_support_sessions;
  SELECT count(*) INTO v1_n FROM public.support_messages WHERE guest_notice_version = 1;
  IF support_n <> current_setting('vizium.fgc_support_before')::bigint THEN
    RAISE EXCEPTION 'I public support_messages mutated during selftest';
  END IF;
  IF dispatch_n <> current_setting('vizium.fgc_dispatch_before')::bigint THEN
    RAISE EXCEPTION 'I public telegram_dispatch_log mutated during selftest';
  END IF;
  IF alert_n <> current_setting('vizium.fgc_alerts_before')::bigint THEN
    RAISE EXCEPTION 'I public moderation_alerts mutated during selftest';
  END IF;
  IF session_n <> current_setting('vizium.fgc_session_before')::bigint THEN
    RAISE EXCEPTION 'I public guest_support_sessions mutated during selftest';
  END IF;
  IF v1_n <> current_setting('vizium.fgc_v1_before')::bigint THEN
    RAISE EXCEPTION 'F historical version=1 count changed during selftest';
  END IF;
END $$;

SELECT 'WAVE_FINAL_GENERIC_CLEANUP_SELFTEST_OK' AS result;
