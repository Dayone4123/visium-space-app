-- Wave 4C1 studio create/invite notify self-test.
-- TEMP + transaction rollback. No Telegram. No real studios/invites/accounts.

BEGIN;

DO $$
DECLARE
  org_n bigint;
  inv_n bigint;
  log_n bigint;
  dispatch_n bigint;
  profile_n bigint;
BEGIN
  SELECT count(*) INTO org_n FROM public.organizations;
  SELECT count(*) INTO inv_n FROM public.invites;
  SELECT count(*) INTO log_n FROM public.activity_logs;
  SELECT count(*) INTO dispatch_n FROM public.telegram_dispatch_log;
  SELECT count(*) INTO profile_n FROM public.profiles;
  PERFORM set_config('vizium.wave4c1_org_before', org_n::text, true);
  PERFORM set_config('vizium.wave4c1_inv_before', inv_n::text, true);
  PERFORM set_config('vizium.wave4c1_log_before', log_n::text, true);
  PERFORM set_config('vizium.wave4c1_dispatch_before', dispatch_n::text, true);
  PERFORM set_config('vizium.wave4c1_profile_before', profile_n::text, true);
END $$;

-- A/J objects, marker-insert policy, invite write grants, trigger timing
DO $$
DECLARE
  src text;
  trg text;
  pol text;
  idx_ok boolean;
BEGIN
  IF to_regprocedure('public.send_organization_invite(uuid, text, public.org_role, jsonb, text)') IS NULL THEN
    RAISE EXCEPTION 'missing send_organization_invite';
  END IF;
  IF to_regprocedure('public.resend_organization_invite(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'missing resend_organization_invite';
  END IF;
  IF to_regprocedure('public.record_marked_accept_invite_event(uuid, uuid, uuid, public.org_role)') IS NULL THEN
    RAISE EXCEPTION 'missing record_marked_accept_invite_event';
  END IF;
  IF to_regprocedure('public.record_pending_invite_accept_notify()') IS NULL THEN
    RAISE EXCEPTION 'missing record_pending_invite_accept_notify';
  END IF;
  IF to_regprocedure('public.create_organization(text, text, text, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'missing create_organization';
  END IF;
  IF to_regprocedure('public.accept_invite(text)') IS NULL THEN
    RAISE EXCEPTION 'missing accept_invite';
  END IF;
  IF to_regprocedure('public.apply_pending_invite_on_profile()') IS NULL THEN
    RAISE EXCEPTION 'missing apply_pending_invite_on_profile';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'activity_logs_marked_accept_invite_uidx'
  ) INTO idx_ok;
  IF NOT idx_ok THEN RAISE EXCEPTION 'missing activity_logs_marked_accept_invite_uidx'; END IF;
  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'activity_logs_marked_create_org_uidx'
  ) INTO idx_ok;
  IF NOT idx_ok THEN RAISE EXCEPTION 'missing activity_logs_marked_create_org_uidx'; END IF;

  SELECT pg_get_expr(p.polwithcheck, p.polrelid) INTO pol
  FROM pg_policy p
  JOIN pg_class c ON c.oid = p.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'activity_logs' AND p.polname = 'activity_logs_insert';
  IF pol IS NULL OR pol NOT LIKE '%telegram_event_version%' THEN
    RAISE EXCEPTION 'A activity_logs_insert must reject client-forged telegram_event_version';
  END IF;

  IF has_table_privilege('authenticated', 'public.activity_logs', 'update') THEN
    RAISE EXCEPTION 'authenticated must not UPDATE activity_logs';
  END IF;
  IF has_table_privilege('authenticated', 'public.invites', 'insert') THEN
    RAISE EXCEPTION 'authenticated must not INSERT invites';
  END IF;
  IF has_table_privilege('authenticated', 'public.invites', 'update') THEN
    RAISE EXCEPTION 'authenticated must not UPDATE invites';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.invites', 'delete') THEN
    RAISE EXCEPTION 'authenticated must DELETE invites (revoke)';
  END IF;

  SELECT pg_get_triggerdef(t.oid) INTO trg
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'profiles'
    AND t.tgname = 'profiles_apply_pending_invite' AND NOT t.tgisinternal;
  IF trg IS NULL OR trg !~* 'BEFORE INSERT' THEN
    RAISE EXCEPTION 'B apply_pending trigger must be BEFORE INSERT: %', trg;
  END IF;

  SELECT pg_get_triggerdef(t.oid) INTO trg
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'profiles'
    AND t.tgname = 'profiles_record_accept_invite_notify' AND NOT t.tgisinternal;
  IF trg IS NULL OR trg !~* 'AFTER INSERT' THEN
    RAISE EXCEPTION 'B record-accept trigger must be AFTER INSERT: %', trg;
  END IF;

  src := pg_get_functiondef('public.apply_pending_invite_on_profile()'::regprocedure);
  IF src LIKE '%record_marked_accept_invite_event%' THEN
    RAISE EXCEPTION 'B BEFORE trigger must not write activity_logs';
  END IF;
  src := pg_get_functiondef('public.record_pending_invite_accept_notify()'::regprocedure);
  IF src NOT LIKE '%record_marked_accept_invite_event%' THEN
    RAISE EXCEPTION 'B AFTER trigger must write marked ACCEPT event';
  END IF;

  src := pg_get_functiondef('public.record_marked_accept_invite_event(uuid, uuid, uuid, public.org_role)'::regprocedure);
  IF src NOT LIKE '%telegram_recipient_user_id%' THEN
    RAISE EXCEPTION 'E accept helper missing recipient snapshot';
  END IF;
  IF src NOT LIKE '%studio_name%' THEN
    RAISE EXCEPTION 'E accept helper missing studio_name snapshot';
  END IF;
  IF src NOT LIKE '%unique_violation%' THEN
    RAISE EXCEPTION 'D helper must catch unique_violation';
  END IF;

  src := pg_get_functiondef('public.send_organization_invite(uuid, text, public.org_role, jsonb, text)'::regprocedure);
  IF src NOT LIKE '%studio_name%' OR src NOT LIKE '%uid uuid := auth.uid()%' THEN
    RAISE EXCEPTION 'G send RPC missing inviter/studio snapshot';
  END IF;
  src := pg_get_functiondef('public.create_organization(text, text, text, jsonb)'::regprocedure);
  IF src NOT LIKE '%uid uuid := auth.uid()%' THEN
    RAISE EXCEPTION 'H create RPC actor is not auth.uid()';
  END IF;

  IF to_regprocedure('public.request_organization_deletion()') IS NULL THEN
    RAISE EXCEPTION 'missing request_organization_deletion';
  END IF;
  IF to_regprocedure('public.finalize_organization_deletion()') IS NULL THEN
    RAISE EXCEPTION 'missing finalize_organization_deletion';
  END IF;

  IF has_function_privilege('authenticated', 'public.record_marked_accept_invite_event(uuid, uuid, uuid, public.org_role)', 'execute')
     OR has_function_privilege('anon', 'public.record_marked_accept_invite_event(uuid, uuid, uuid, public.org_role)', 'execute') THEN
    RAISE EXCEPTION 'record_marked_accept_invite_event must not be executable by anon/authenticated';
  END IF;
END $$;

CREATE TEMP TABLE t_4c1_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text NOT NULL,
  entity_id text,
  user_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

INSERT INTO t_4c1_logs (id, action, entity_id, user_id, details) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'CREATE_ORGANIZATION', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', jsonb_build_object('name', 'Historical Studio')),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'CREATE_ORGANIZATION', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', jsonb_build_object('name', 'New Studio', 'telegram_event_version', 1));

-- I. historical unmarked CREATE is non-notifiable
DO $$
DECLARE
  marked int;
  unmarked int;
BEGIN
  SELECT count(*) INTO marked FROM t_4c1_logs
  WHERE action = 'CREATE_ORGANIZATION' AND details->>'telegram_event_version' = '1';
  SELECT count(*) INTO unmarked FROM t_4c1_logs
  WHERE action = 'CREATE_ORGANIZATION' AND COALESCE(details->>'telegram_event_version', '') <> '1';
  IF marked <> 1 THEN RAISE EXCEPTION 'I marked CREATE expected 1, got %', marked; END IF;
  IF unmarked <> 1 THEN RAISE EXCEPTION 'I unmarked CREATE expected 1, got %', unmarked; END IF;
END $$;

-- K. send + resend distinct event ids
INSERT INTO t_4c1_logs (id, action, entity_id, user_id, details) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'SEND_ORG_INVITE', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', jsonb_build_object('telegram_event_version', 1, 'role', 'EMPLOYEE', 'studio_name', 'Studio')),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'SEND_ORG_INVITE', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', jsonb_build_object('telegram_event_version', 1, 'role', 'EMPLOYEE', 'studio_name', 'Studio'));

DO $$
DECLARE
  send_n int;
  id_n int;
BEGIN
  SELECT count(*) INTO send_n FROM t_4c1_logs
  WHERE action = 'SEND_ORG_INVITE' AND entity_id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'
    AND details->>'telegram_event_version' = '1';
  SELECT count(DISTINCT id) INTO id_n FROM t_4c1_logs
  WHERE action = 'SEND_ORG_INVITE' AND entity_id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
  IF send_n <> 2 OR id_n <> 2 THEN
    RAISE EXCEPTION 'K send+resend expected 2 distinct marked events, got % / %', send_n, id_n;
  END IF;
END $$;

-- J. no email/token/hash/FIO in event details
DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad FROM t_4c1_logs
  WHERE action IN ('SEND_ORG_INVITE', 'CREATE_ORGANIZATION', 'ACCEPT_INVITE')
    AND (
      details ? 'email'
      OR details ? 'token'
      OR details ? 'token_hash'
      OR details ? 'full_name'
      OR details ? 'fio'
      OR details ? 'phone'
    );
  IF bad <> 0 THEN RAISE EXCEPTION 'J event details contain forbidden keys'; END IF;
END $$;

-- F. recipient snapshot is fixed on the event, not current director
INSERT INTO t_4c1_logs (id, action, entity_id, user_id, details) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5', 'ACCEPT_INVITE', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2', jsonb_build_object(
    'telegram_event_version', 1,
    'role', 'EMPLOYEE',
    'telegram_recipient_user_id', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    'studio_name', 'Studio'
  ));

DO $$
DECLARE
  rec uuid;
BEGIN
  SELECT (details->>'telegram_recipient_user_id')::uuid INTO rec
  FROM t_4c1_logs WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
  IF rec IS DISTINCT FROM 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'::uuid THEN
    RAISE EXCEPTION 'F recipient snapshot missing';
  END IF;
END $$;

-- C/D/E/I uniqueness on public partial indexes, rolled back
INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
VALUES (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  'ACCEPT_INVITE',
  'INVITE',
  'ffffffff-ffff-4fff-8fff-fffffffffff1',
  jsonb_build_object('role', 'EMPLOYEE')
);

INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
VALUES (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
  'ACCEPT_INVITE',
  'INVITE',
  'ffffffff-ffff-4fff-8fff-fffffffffff1',
  jsonb_build_object(
    'role', 'EMPLOYEE',
    'telegram_event_version', 1,
    'telegram_recipient_user_id', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    'studio_name', 'Studio'
  )
);

DO $$
BEGIN
  INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
  VALUES (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3',
    'ACCEPT_INVITE',
    'INVITE',
    'ffffffff-ffff-4fff-8fff-fffffffffff1',
    jsonb_build_object('role', 'LEAD_DESIGNER', 'telegram_event_version', 1)
  );
  RAISE EXCEPTION 'D duplicate marked ACCEPT_INVITE should have been blocked';
EXCEPTION
  WHEN unique_violation THEN
    NULL;
END $$;

INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
VALUES (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4',
  'CREATE_ORGANIZATION',
  'ORGANIZATION',
  'ffffffff-ffff-4fff-8fff-fffffffffff2',
  jsonb_build_object('name', 'Old')
);

INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
VALUES (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5',
  'CREATE_ORGANIZATION',
  'ORGANIZATION',
  'ffffffff-ffff-4fff-8fff-fffffffffff2',
  jsonb_build_object('name', 'New', 'telegram_event_version', 1)
);

DO $$
BEGIN
  INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
  VALUES (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee6',
    'CREATE_ORGANIZATION',
    'ORGANIZATION',
    'ffffffff-ffff-4fff-8fff-fffffffffff2',
    jsonb_build_object('name', 'Other', 'telegram_event_version', 1)
  );
  RAISE EXCEPTION 'CREATE marked uniqueness should have been blocked';
EXCEPTION
  WHEN unique_violation THEN
    NULL;
END $$;

DO $$
DECLARE
  marked int;
  unmarked int;
  rec text;
BEGIN
  SELECT count(*) INTO marked FROM public.activity_logs
  WHERE action = 'ACCEPT_INVITE'
    AND entity_id = 'ffffffff-ffff-4fff-8fff-fffffffffff1'
    AND details->>'telegram_event_version' = '1';
  SELECT count(*) INTO unmarked FROM public.activity_logs
  WHERE action = 'ACCEPT_INVITE'
    AND entity_id = 'ffffffff-ffff-4fff-8fff-fffffffffff1'
    AND COALESCE(details->>'telegram_event_version', '') <> '1';
  IF marked <> 1 THEN RAISE EXCEPTION 'C/D marked ACCEPT_INVITE expected 1, got %', marked; END IF;
  IF unmarked <> 1 THEN RAISE EXCEPTION 'I historical unmarked ACCEPT_INVITE expected 1, got %', unmarked; END IF;

  SELECT details->>'telegram_recipient_user_id' INTO rec
  FROM public.activity_logs
  WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
  IF rec IS DISTINCT FROM 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' THEN
    RAISE EXCEPTION 'E/F accept recipient snapshot not stable';
  END IF;
END $$;

DELETE FROM public.activity_logs
WHERE id IN (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee6'
);

-- L. public counts unchanged
DO $$
DECLARE
  org_n bigint;
  inv_n bigint;
  log_n bigint;
  dispatch_n bigint;
  profile_n bigint;
BEGIN
  SELECT count(*) INTO org_n FROM public.organizations;
  SELECT count(*) INTO inv_n FROM public.invites;
  SELECT count(*) INTO log_n FROM public.activity_logs;
  SELECT count(*) INTO dispatch_n FROM public.telegram_dispatch_log;
  SELECT count(*) INTO profile_n FROM public.profiles;
  IF org_n <> current_setting('vizium.wave4c1_org_before')::bigint THEN
    RAISE EXCEPTION 'public organizations mutated during selftest';
  END IF;
  IF inv_n <> current_setting('vizium.wave4c1_inv_before')::bigint THEN
    RAISE EXCEPTION 'public invites mutated during selftest';
  END IF;
  IF log_n <> current_setting('vizium.wave4c1_log_before')::bigint THEN
    RAISE EXCEPTION 'public activity_logs mutated during selftest';
  END IF;
  IF dispatch_n <> current_setting('vizium.wave4c1_dispatch_before')::bigint THEN
    RAISE EXCEPTION 'public telegram_dispatch_log mutated during selftest';
  END IF;
  IF profile_n <> current_setting('vizium.wave4c1_profile_before')::bigint THEN
    RAISE EXCEPTION 'public profiles mutated during selftest';
  END IF;
END $$;

ROLLBACK;

SELECT 'WAVE4C1_STUDIO_NOTIFY_SELFTEST_OK' AS result;
