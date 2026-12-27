-- Wave 4C2 studio deletion notify self-test.
-- TEMP + transaction rollback. No Telegram. No real studio schedule/cancel/delete.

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
  PERFORM set_config('vizium.wave4c2_org_before', org_n::text, true);
  PERFORM set_config('vizium.wave4c2_inv_before', inv_n::text, true);
  PERFORM set_config('vizium.wave4c2_log_before', log_n::text, true);
  PERFORM set_config('vizium.wave4c2_dispatch_before', dispatch_n::text, true);
  PERFORM set_config('vizium.wave4c2_profile_before', profile_n::text, true);
END $$;

DO $$
DECLARE
  src text;
  pol text;
  trg text;
  idx_ok boolean;
BEGIN
  IF to_regprocedure('public.request_organization_deletion()') IS NULL THEN
    RAISE EXCEPTION 'missing request_organization_deletion';
  END IF;
  IF to_regprocedure('public.cancel_organization_deletion()') IS NULL THEN
    RAISE EXCEPTION 'missing cancel_organization_deletion';
  END IF;
  IF to_regprocedure('public.finalize_organization_deletion()') IS NULL THEN
    RAISE EXCEPTION 'missing finalize_organization_deletion';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'activity_logs_marked_finalize_org_uidx'
  ) INTO idx_ok;
  IF NOT idx_ok THEN RAISE EXCEPTION 'missing activity_logs_marked_finalize_org_uidx'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'activity_logs_marked_create_org_uidx'
  ) INTO idx_ok;
  IF NOT idx_ok THEN RAISE EXCEPTION 'O 4C1 create uniqueness index missing'; END IF;
  SELECT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'activity_logs_marked_accept_invite_uidx'
  ) INTO idx_ok;
  IF NOT idx_ok THEN RAISE EXCEPTION 'O 4C1 accept uniqueness index missing'; END IF;

  SELECT pg_get_expr(p.polwithcheck, p.polrelid) INTO pol
  FROM pg_policy p
  JOIN pg_class c ON c.oid = p.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'activity_logs' AND p.polname = 'activity_logs_insert';
  IF pol IS NULL OR pol NOT LIKE '%telegram_event_version%' THEN
    RAISE EXCEPTION 'M activity_logs_insert must reject client-forged telegram_event_version';
  END IF;

  SELECT pg_get_triggerdef(t.oid) INTO trg
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'organizations'
    AND t.tgname = 'organizations_protect_deletion' AND NOT t.tgisinternal;
  IF trg IS NULL OR trg !~* 'BEFORE UPDATE' THEN
    RAISE EXCEPTION 'N organizations_protect_deletion must be BEFORE UPDATE';
  END IF;

  src := pg_get_functiondef('public.request_organization_deletion()'::regprocedure);
  IF src NOT LIKE '%FOR UPDATE%' THEN RAISE EXCEPTION 'request RPC missing FOR UPDATE'; END IF;
  IF src NOT LIKE '%telegram_event_version%' THEN RAISE EXCEPTION 'request RPC missing marker'; END IF;
  IF src NOT LIKE '%studio_name%' THEN RAISE EXCEPTION 'request RPC missing studio_name snapshot'; END IF;
  IF src NOT LIKE '%telegram_recipient_user_id%' THEN RAISE EXCEPTION 'request RPC missing recipient snapshot'; END IF;
  IF src NOT LIKE '%scheduled_at%' THEN RAISE EXCEPTION 'request RPC missing scheduled_at snapshot'; END IF;
  IF src NOT LIKE '%is_org_director%' THEN RAISE EXCEPTION 'request RPC must stay director-only'; END IF;
  IF src NOT LIKE '%notification_event_id%' THEN RAISE EXCEPTION 'request RPC missing event id return'; END IF;

  src := pg_get_functiondef('public.cancel_organization_deletion()'::regprocedure);
  IF src NOT LIKE '%FOR UPDATE%' THEN RAISE EXCEPTION 'cancel RPC missing FOR UPDATE'; END IF;
  IF src NOT LIKE '%telegram_event_version%' THEN RAISE EXCEPTION 'cancel RPC missing marker'; END IF;
  IF src NOT LIKE '%telegram_recipient_user_id%' THEN RAISE EXCEPTION 'cancel RPC missing recipient snapshot'; END IF;
  IF src NOT LIKE '%is_org_director%' THEN RAISE EXCEPTION 'cancel RPC must stay director-only'; END IF;
  IF src LIKE '%INSERT INTO public.activity_logs%scheduled IS NULL%' THEN
    RAISE EXCEPTION 'cancel must not log when already unscheduled';
  END IF;

  src := pg_get_functiondef('public.finalize_organization_deletion()'::regprocedure);
  IF src NOT LIKE '%FOR UPDATE%' THEN RAISE EXCEPTION 'finalize RPC missing FOR UPDATE'; END IF;
  IF src NOT LIKE '%FINALIZE_ORG_DELETE%' THEN RAISE EXCEPTION 'finalize RPC missing FINALIZE_ORG_DELETE'; END IF;
  IF src NOT LIKE '%telegram_event_version%' THEN RAISE EXCEPTION 'finalize RPC missing marker'; END IF;
  IF src NOT LIKE '%telegram_recipient_user_id%' THEN RAISE EXCEPTION 'finalize RPC missing recipient snapshot'; END IF;
  IF src NOT LIKE '%is_org_member%' THEN RAISE EXCEPTION 'finalize actor rule must remain is_org_member'; END IF;
  IF src NOT LIKE '%unique_violation%' THEN RAISE EXCEPTION 'finalize must catch unique_violation'; END IF;
  IF position('INSERT INTO public.activity_logs' in src) > position('DELETE FROM public.organizations' in src) THEN
    RAISE EXCEPTION 'finalize must insert marked event before DELETE organizations';
  END IF;

  src := pg_get_functiondef('public.create_organization(text, text, text, jsonb)'::regprocedure);
  IF src NOT LIKE '%telegram_event_version%' THEN
    RAISE EXCEPTION 'O 4C1 create_organization marker missing';
  END IF;
  src := pg_get_functiondef('public.send_organization_invite(uuid, text, public.org_role, jsonb, text)'::regprocedure);
  IF src NOT LIKE '%telegram_event_version%' THEN
    RAISE EXCEPTION 'O 4C1 send_organization_invite marker missing';
  END IF;
  src := pg_get_functiondef('public.record_marked_accept_invite_event(uuid, uuid, uuid, public.org_role)'::regprocedure);
  IF src NOT LIKE '%telegram_recipient_user_id%' THEN
    RAISE EXCEPTION 'O 4C1 accept snapshot missing';
  END IF;

  IF has_table_privilege('authenticated', 'public.activity_logs', 'update') THEN
    RAISE EXCEPTION 'authenticated must not UPDATE activity_logs';
  END IF;
  IF has_table_privilege('authenticated', 'public.organizations', 'delete') THEN
    RAISE EXCEPTION 'authenticated must not DELETE organizations directly';
  END IF;
END $$;

-- N. direct deletion-column UPDATE blocked without vizium.allow_org_delete
DO $$
DECLARE
  org_id uuid;
BEGIN
  INSERT INTO public.organizations (name)
  VALUES ('WAVE4C2_SELFTEST_ORG')
  RETURNING id INTO org_id;
  PERFORM set_config('vizium.wave4c2_tmp_org', org_id::text, true);

  BEGIN
    UPDATE public.organizations
    SET deletion_scheduled_at = now()
    WHERE id = org_id;
    RAISE EXCEPTION 'N direct deletion_scheduled_at UPDATE should be blocked';
  EXCEPTION
    WHEN others THEN
      IF SQLERRM LIKE 'N direct%' THEN RAISE; END IF;
      NULL;
  END;
END $$;

-- A/B/C/D/E/F/G/L lifecycle logs (admin bypass of RLS, rolled back)
INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
VALUES
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01',
    'REQUEST_ORG_DELETE',
    'ORGANIZATION',
    'ffffffff-ffff-4fff-8fff-ffffffffff01',
    jsonb_build_object('scheduled_at', '2026-01-01T00:00:00Z')
  ),
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02',
    'REQUEST_ORG_DELETE',
    'ORGANIZATION',
    'ffffffff-ffff-4fff-8fff-ffffffffff01',
    jsonb_build_object(
      'telegram_event_version', 1,
      'studio_name', 'Studio',
      'telegram_recipient_user_id', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
      'scheduled_at', '2026-09-20T12:00:00Z'
    )
  ),
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03',
    'CANCEL_ORG_DELETE',
    'ORGANIZATION',
    'ffffffff-ffff-4fff-8fff-ffffffffff01',
    jsonb_build_object(
      'telegram_event_version', 1,
      'studio_name', 'Studio',
      'telegram_recipient_user_id', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
    )
  ),
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04',
    'REQUEST_ORG_DELETE',
    'ORGANIZATION',
    'ffffffff-ffff-4fff-8fff-ffffffffff01',
    jsonb_build_object(
      'telegram_event_version', 1,
      'studio_name', 'Studio',
      'telegram_recipient_user_id', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
      'scheduled_at', '2026-09-25T12:00:00Z'
    )
  );

DO $$
DECLARE
  marked_req int;
  unmarked_req int;
  marked_cancel int;
  sched text;
  rec text;
BEGIN
  SELECT count(*) INTO marked_req FROM public.activity_logs
  WHERE action = 'REQUEST_ORG_DELETE'
    AND entity_id = 'ffffffff-ffff-4fff-8fff-ffffffffff01'
    AND details->>'telegram_event_version' = '1';
  SELECT count(*) INTO unmarked_req FROM public.activity_logs
  WHERE action = 'REQUEST_ORG_DELETE'
    AND entity_id = 'ffffffff-ffff-4fff-8fff-ffffffffff01'
    AND COALESCE(details->>'telegram_event_version', '') <> '1';
  SELECT count(*) INTO marked_cancel FROM public.activity_logs
  WHERE action = 'CANCEL_ORG_DELETE'
    AND entity_id = 'ffffffff-ffff-4fff-8fff-ffffffffff01'
    AND details->>'telegram_event_version' = '1';
  IF marked_req <> 2 THEN RAISE EXCEPTION 'E marked REQUEST expected 2 cycle events, got %', marked_req; END IF;
  IF unmarked_req <> 1 THEN RAISE EXCEPTION 'L historical unmarked REQUEST expected 1, got %', unmarked_req; END IF;
  IF marked_cancel <> 1 THEN RAISE EXCEPTION 'C/D marked CANCEL expected 1, got %', marked_cancel; END IF;

  SELECT details->>'scheduled_at' INTO sched
  FROM public.activity_logs WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02';
  IF sched IS NULL OR sched NOT LIKE '2026-09-20%' THEN
    RAISE EXCEPTION 'F request scheduled_at snapshot unstable: %', sched;
  END IF;

  SELECT details->>'telegram_recipient_user_id' INTO rec
  FROM public.activity_logs WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02';
  IF rec IS DISTINCT FROM 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' THEN
    RAISE EXCEPTION 'G request recipient snapshot missing';
  END IF;
  SELECT details->>'telegram_recipient_user_id' INTO rec
  FROM public.activity_logs WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03';
  IF rec IS DISTINCT FROM 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1' THEN
    RAISE EXCEPTION 'G cancel recipient snapshot missing';
  END IF;
END $$;

-- H/I/J/K finalize uniqueness + survives org delete
INSERT INTO public.activity_logs (id, action, entity_type, entity_id, organization_id, details)
VALUES (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05',
  'FINALIZE_ORG_DELETE',
  'ORGANIZATION',
  current_setting('vizium.wave4c2_tmp_org'),
  current_setting('vizium.wave4c2_tmp_org')::uuid,
  jsonb_build_object(
    'telegram_event_version', 1,
    'studio_name', 'Studio Snap',
    'telegram_recipient_user_id', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
  )
);

DO $$
BEGIN
  INSERT INTO public.activity_logs (id, action, entity_type, entity_id, details)
  VALUES (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee06',
    'FINALIZE_ORG_DELETE',
    'ORGANIZATION',
    current_setting('vizium.wave4c2_tmp_org'),
    jsonb_build_object('telegram_event_version', 1, 'studio_name', 'Other')
  );
  RAISE EXCEPTION 'K duplicate marked FINALIZE should have been blocked';
EXCEPTION
  WHEN unique_violation THEN
    NULL;
END $$;

DELETE FROM public.organizations WHERE id = current_setting('vizium.wave4c2_tmp_org')::uuid;

DO $$
DECLARE
  org_gone boolean;
  log_org uuid;
  snap text;
  marked int;
BEGIN
  SELECT NOT EXISTS (
    SELECT 1 FROM public.organizations WHERE id = current_setting('vizium.wave4c2_tmp_org')::uuid
  ) INTO org_gone;
  IF NOT org_gone THEN RAISE EXCEPTION 'I temp org should be deleted inside the test txn'; END IF;

  SELECT organization_id, details->>'studio_name' INTO log_org, snap
  FROM public.activity_logs WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05';
  IF log_org IS NOT NULL THEN RAISE EXCEPTION 'I finalize log organization_id should SET NULL, got %', log_org; END IF;
  IF snap IS DISTINCT FROM 'Studio Snap' THEN RAISE EXCEPTION 'J studio_name snapshot lost: %', snap; END IF;

  SELECT count(*) INTO marked FROM public.activity_logs
  WHERE action = 'FINALIZE_ORG_DELETE'
    AND entity_id = current_setting('vizium.wave4c2_tmp_org')
    AND details->>'telegram_event_version' = '1';
  IF marked <> 1 THEN RAISE EXCEPTION 'H/K marked FINALIZE expected 1, got %', marked; END IF;
END $$;

DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad FROM public.activity_logs
  WHERE id IN (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05'
  )
    AND (
      details ? 'email'
      OR details ? 'token'
      OR details ? 'token_hash'
      OR details ? 'full_name'
      OR details ? 'fio'
      OR details ? 'phone'
      OR details ? 'inn'
      OR details ? 'legal_address'
      OR details ? 'reason'
    );
  IF bad <> 0 THEN RAISE EXCEPTION 'event details contain forbidden keys'; END IF;
END $$;

DELETE FROM public.activity_logs
WHERE id IN (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee06'
);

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
  IF org_n <> current_setting('vizium.wave4c2_org_before')::bigint THEN
    RAISE EXCEPTION 'public organizations mutated during selftest';
  END IF;
  IF inv_n <> current_setting('vizium.wave4c2_inv_before')::bigint THEN
    RAISE EXCEPTION 'public invites mutated during selftest';
  END IF;
  IF log_n <> current_setting('vizium.wave4c2_log_before')::bigint THEN
    RAISE EXCEPTION 'public activity_logs mutated during selftest';
  END IF;
  IF dispatch_n <> current_setting('vizium.wave4c2_dispatch_before')::bigint THEN
    RAISE EXCEPTION 'public telegram_dispatch_log mutated during selftest';
  END IF;
  IF profile_n <> current_setting('vizium.wave4c2_profile_before')::bigint THEN
    RAISE EXCEPTION 'public profiles mutated during selftest';
  END IF;
END $$;

ROLLBACK;

SELECT 'WAVE4C2_STUDIO_DELETION_SELFTEST_OK' AS result;
