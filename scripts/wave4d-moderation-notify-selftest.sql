-- Wave 4D moderation notify self-test.
-- TEMP + transaction rollback. No Telegram. No real chat/support rows. No abusive text.

BEGIN;

DO $$
DECLARE
  msg_n bigint;
  support_n bigint;
  alert_n bigint;
  dispatch_n bigint;
  needle_n bigint;
BEGIN
  SELECT count(*) INTO msg_n FROM public.messages;
  SELECT count(*) INTO support_n FROM public.support_messages;
  SELECT count(*) INTO alert_n FROM public.moderation_alerts;
  SELECT count(*) INTO dispatch_n FROM public.telegram_dispatch_log;
  SELECT count(*) INTO needle_n FROM public.chat_moderation_needles;
  PERFORM set_config('vizium.wave4d_messages_before', msg_n::text, true);
  PERFORM set_config('vizium.wave4d_support_before', support_n::text, true);
  PERFORM set_config('vizium.wave4d_alerts_before', alert_n::text, true);
  PERFORM set_config('vizium.wave4d_dispatch_before', dispatch_n::text, true);
  PERFORM set_config('vizium.wave4d_needles_before', needle_n::text, true);
END $$;

DO $$
DECLARE
  col_default text;
  col_notnull boolean;
  after_src text;
  flag_src text;
  scan_src text;
  idx_ok boolean;
  uniq_message boolean;
BEGIN
  -- A/B column exists, historical default 0
  SELECT pg_get_expr(d.adbin, d.adrelid), a.attnotnull
    INTO col_default, col_notnull
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE n.nspname = 'public'
    AND c.relname = 'moderation_alerts'
    AND a.attname = 'telegram_event_version'
    AND a.attnum > 0
    AND NOT a.attisdropped;
  IF col_default IS NULL THEN
    RAISE EXCEPTION 'A missing moderation_alerts.telegram_event_version';
  END IF;
  IF NOT col_notnull THEN
    RAISE EXCEPTION 'A telegram_event_version must be NOT NULL';
  END IF;
  IF col_default !~ '(^|::)0' AND col_default <> '0' THEN
    RAISE EXCEPTION 'B telegram_event_version default must be 0, got %', col_default;
  END IF;

  -- D queue transport gone
  IF to_regprocedure('public.queue_moderation_telegram(text, text[], text, uuid, uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'D queue_moderation_telegram must be dropped';
  END IF;

  after_src := pg_get_functiondef('public.after_chat_moderation_notify()'::regprocedure);
  IF after_src IS NULL THEN RAISE EXCEPTION 'missing after_chat_moderation_notify'; END IF;

  -- C new alerts write version 1; no network
  IF after_src NOT LIKE '%telegram_event_version%' THEN
    RAISE EXCEPTION 'C after trigger must write telegram_event_version';
  END IF;
  IF after_src NOT LIKE '%false, 1%' AND after_src NOT LIKE '%telegram_event_version%1%' THEN
    RAISE EXCEPTION 'C after trigger must insert telegram_event_version = 1';
  END IF;
  IF after_src ~* 'net\.http_post|pg_net|http_post' THEN
    RAISE EXCEPTION 'D after_chat_moderation_notify still contains HTTP';
  END IF;
  IF after_src ~* 'SEND_NOTIFICATION' THEN
    RAISE EXCEPTION 'D after_chat_moderation_notify still contains SEND_NOTIFICATION';
  END IF;
  IF after_src ~* 'queue_moderation_telegram' THEN
    RAISE EXCEPTION 'D after_chat_moderation_notify still calls queue_moderation_telegram';
  END IF;
  IF after_src ~ 'eyJ' OR after_src ~* 'authorization' OR after_src ~* 'bearer ' THEN
    RAISE EXCEPTION 'D after_chat_moderation_notify still contains JWT/Authorization transport';
  END IF;

  -- L detection unchanged
  scan_src := pg_get_functiondef('public.scan_chat_text(text)'::regprocedure);
  IF scan_src NOT LIKE '%chat_moderation_needles%' THEN
    RAISE EXCEPTION 'L scan_chat_text must keep chat_moderation_needles';
  END IF;
  IF scan_src NOT LIKE '%length(public.chat_normalize_text(n.needle)) >= 4%' THEN
    RAISE EXCEPTION 'L scan_chat_text needle length rule changed';
  END IF;
  flag_src := pg_get_functiondef('public.before_chat_moderation_flag()'::regprocedure);
  IF flag_src NOT LIKE '%scan_chat_text%' THEN
    RAISE EXCEPTION 'L before_chat_moderation_flag must keep scan_chat_text';
  END IF;
  IF flag_src NOT LIKE '%flagged_categories%' THEN
    RAISE EXCEPTION 'L before_chat_moderation_flag must still set flagged_categories';
  END IF;

  -- F one message may have many alerts (no unique on message_id)
  SELECT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'moderation_alerts'
      AND i.indisunique
      AND i.indnatts = 1
      AND pg_get_indexdef(i.indexrelid) ILIKE '%message_id%'
      AND pg_get_indexdef(i.indexrelid) NOT ILIKE '%telegram_event_version%'
  ) INTO uniq_message;
  IF uniq_message THEN
    RAISE EXCEPTION 'F moderation_alerts must not unique-collapse by message_id';
  END IF;
  IF after_src LIKE '%DELETE FROM public.moderation_alerts%' THEN
    RAISE EXCEPTION 'F after trigger must not delete prior alerts';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'moderation_alerts_message_version_idx'
  ) INTO idx_ok;
  IF NOT idx_ok THEN RAISE EXCEPTION 'missing moderation_alerts_message_version_idx'; END IF;

  -- H clients cannot forge version=1
  IF has_table_privilege('anon', 'public.moderation_alerts', 'insert')
     OR has_table_privilege('authenticated', 'public.moderation_alerts', 'insert') THEN
    RAISE EXCEPTION 'H anon/authenticated must not INSERT moderation_alerts';
  END IF;
  IF has_table_privilege('anon', 'public.moderation_alerts', 'update')
     OR has_table_privilege('authenticated', 'public.moderation_alerts', 'update') THEN
    RAISE EXCEPTION 'H anon/authenticated must not UPDATE moderation_alerts';
  END IF;
  IF has_table_privilege('anon', 'public.moderation_alerts', 'delete')
     OR has_table_privilege('authenticated', 'public.moderation_alerts', 'delete') THEN
    RAISE EXCEPTION 'H anon/authenticated must not DELETE moderation_alerts';
  END IF;
END $$;

-- E historical version 0 is non-notifiable by schema default (no backfill)
DO $$
DECLARE
  v integer;
BEGIN
  CREATE TEMP TABLE wave4d_version_probe (
    LIKE public.moderation_alerts INCLUDING DEFAULTS
  ) ON COMMIT DROP;
  INSERT INTO wave4d_version_probe (
    channel, message_id, categories, hits, excerpt
  ) VALUES (
    'project', '00000000-0000-4000-8000-000000000001', '{}', '{}', 'probe'
  );
  SELECT telegram_event_version INTO v FROM wave4d_version_probe LIMIT 1;
  IF v IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'E historical/default telegram_event_version must be 0, got %', v;
  END IF;
END $$;

DO $$
DECLARE
  msg_n bigint;
  support_n bigint;
  alert_n bigint;
  dispatch_n bigint;
  needle_n bigint;
BEGIN
  SELECT count(*) INTO msg_n FROM public.messages;
  SELECT count(*) INTO support_n FROM public.support_messages;
  SELECT count(*) INTO alert_n FROM public.moderation_alerts;
  SELECT count(*) INTO dispatch_n FROM public.telegram_dispatch_log;
  SELECT count(*) INTO needle_n FROM public.chat_moderation_needles;
  IF msg_n <> current_setting('vizium.wave4d_messages_before')::bigint THEN
    RAISE EXCEPTION 'public messages mutated during selftest';
  END IF;
  IF support_n <> current_setting('vizium.wave4d_support_before')::bigint THEN
    RAISE EXCEPTION 'public support_messages mutated during selftest';
  END IF;
  IF alert_n <> current_setting('vizium.wave4d_alerts_before')::bigint THEN
    RAISE EXCEPTION 'public moderation_alerts mutated during selftest';
  END IF;
  IF dispatch_n <> current_setting('vizium.wave4d_dispatch_before')::bigint THEN
    RAISE EXCEPTION 'public telegram_dispatch_log mutated during selftest';
  END IF;
  IF needle_n <> current_setting('vizium.wave4d_needles_before')::bigint THEN
    RAISE EXCEPTION 'chat_moderation_needles mutated during selftest';
  END IF;
END $$;

ROLLBACK;

SELECT 'WAVE4D_MODERATION_NOTIFY_SELFTEST_OK' AS result;
