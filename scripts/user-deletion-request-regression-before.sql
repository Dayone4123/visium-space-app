-- Pre-migration state: reproduce the production failure and leave both stuck archives.
DO $$ BEGIN
  IF current_database() <> 'vizium_del_broken' THEN
    RAISE EXCEPTION 'before-script is only for vizium_del_broken';
  END IF;
END $$;

INSERT INTO public.regression_meta (key, value)
SELECT 'fk_before', pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conname = 'deletion_archives_request_id_fkey';

DO $$
#variable_conflict use_variable
DECLARE
  err text;
  ctx text;
  client_id uuid := '77777777-7777-4777-8777-777777777777';
  request_id uuid := '77777777-7777-4777-8777-777777777771';
  archive_id uuid := '77777777-7777-4777-8777-777777777772';
BEGIN
  IF (SELECT value FROM public.regression_meta WHERE key = 'fk_before') NOT LIKE '%ON DELETE SET NULL%' THEN
    RAISE EXCEPTION 'expected archive request FK ON DELETE SET NULL';
  END IF;

  INSERT INTO auth.users (id) VALUES (client_id);
  INSERT INTO public.profiles (id, role, name) VALUES (client_id, 'CLIENT', 'synthetic-client');
  INSERT INTO public.files (id, uploader_id) VALUES ('77777777-7777-4777-8777-777777777773', client_id);
  INSERT INTO public.messages (id, sender_id) VALUES ('77777777-7777-4777-8777-777777777774', client_id);
  INSERT INTO public.support_messages (id, user_id) VALUES ('77777777-7777-4777-8777-777777777775', client_id);
  INSERT INTO public.deletion_requests (id, user_id, requester_id, request_kind, status, reason)
  VALUES (request_id, client_id, '22222222-2222-4222-8222-222222222222', 'designer_client', 'pending', 'synthetic designer client request');
  INSERT INTO public.deletion_archives (
    id, request_id, kind, target_user_id, entity_type, entity_id, status, operation_key, snapshot
  ) VALUES (
    archive_id, request_id, 'designer_client', client_id, 'CLIENT', client_id::text,
    'ARCHIVED', 'request:root-cause', '{"marker":"root"}'::jsonb
  );

  BEGIN
    PERFORM public.delete_user_internal(client_id);
    RAISE EXCEPTION 'root cause did not fire';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT, ctx = PG_EXCEPTION_CONTEXT;
    IF err IS DISTINCT FROM 'Only the initial deletion status transition is allowed' THEN
      RAISE EXCEPTION 'unexpected root error: %', err;
    END IF;
    IF ctx NOT LIKE '%protect_deletion_archive_history%' THEN
      RAISE EXCEPTION 'history trigger did not reject the FK update';
    END IF;
  END;

  IF (SELECT count(*) FROM public.profiles WHERE id = client_id) <> 1 THEN
    RAISE EXCEPTION 'rolled-back delete removed the profile';
  END IF;
  IF (SELECT count(*) FROM auth.users WHERE id = client_id) <> 1 THEN
    RAISE EXCEPTION 'rolled-back delete removed the auth user';
  END IF;
  IF (SELECT count(*) FROM public.files WHERE uploader_id = client_id) <> 1
     OR (SELECT count(*) FROM public.messages WHERE sender_id = client_id) <> 1
     OR (SELECT count(*) FROM public.support_messages WHERE user_id = client_id) <> 1 THEN
    RAISE EXCEPTION 'rolled-back delete removed related rows';
  END IF;
  IF (SELECT status FROM public.deletion_requests WHERE id = request_id) IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'rolled-back delete changed the request';
  END IF;
  IF (SELECT request_id FROM public.deletion_archives WHERE id = archive_id) IS DISTINCT FROM request_id
     OR (SELECT status FROM public.deletion_archives WHERE id = archive_id) IS DISTINCT FROM 'ARCHIVED'
     OR (SELECT snapshot FROM public.deletion_archives WHERE id = archive_id) IS DISTINCT FROM '{"marker":"root"}'::jsonb THEN
    RAISE EXCEPTION 'rolled-back delete changed the archive';
  END IF;
END $$;

-- Old browser catch: after the RPC rolls back, a second statement marks the archive FAILED.
INSERT INTO auth.users (id) VALUES ('44444444-4444-4444-8444-444444444444');
INSERT INTO public.profiles (id, role, name) VALUES ('44444444-4444-4444-8444-444444444444', 'CLIENT', 'synthetic-failed');
INSERT INTO public.files (id, uploader_id) VALUES ('44444444-4444-4444-8444-444444444443', '44444444-4444-4444-8444-444444444444');
INSERT INTO public.deletion_requests (id, user_id, request_kind, status, reason)
VALUES (
  '44444444-4444-4444-8444-444444444441',
  '44444444-4444-4444-8444-444444444444',
  'designer_client',
  'pending',
  'synthetic failed attempt'
);
INSERT INTO public.deletion_archives (
  id, request_id, kind, target_user_id, entity_type, entity_id, status, operation_key, snapshot
) VALUES (
  '44444444-4444-4444-8444-444444444442',
  '44444444-4444-4444-8444-444444444441',
  'designer_client',
  '44444444-4444-4444-8444-444444444444',
  'CLIENT',
  '44444444-4444-4444-8444-444444444444',
  'ARCHIVED',
  'request:failed-attempt',
  '{"marker":"failed-attempt"}'::jsonb
);

DO $$
DECLARE
  err text;
BEGIN
  BEGIN
    PERFORM public.delete_user_internal('44444444-4444-4444-8444-444444444444');
    RAISE EXCEPTION 'failed-attempt fixture did not hit the history trigger';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'Only the initial deletion status transition is allowed' THEN
      RAISE;
    END IF;
  END;
END $$;

UPDATE public.deletion_archives
SET status = 'FAILED'
WHERE id = '44444444-4444-4444-8444-444444444442';

-- Same failure, but the follow-up FAILED mark did not land. Archive stays ARCHIVED.
INSERT INTO auth.users (id) VALUES ('33333333-3333-4333-8333-333333333333');
INSERT INTO public.profiles (id, role, name) VALUES ('33333333-3333-4333-8333-333333333333', 'CLIENT', 'synthetic-archived');
INSERT INTO public.files (id, uploader_id) VALUES ('33333333-3333-4333-8333-333333333334', '33333333-3333-4333-8333-333333333333');
INSERT INTO public.deletion_requests (id, user_id, request_kind, status, reason)
VALUES (
  '33333333-3333-4333-8333-333333333331',
  '33333333-3333-4333-8333-333333333333',
  'designer_client',
  'pending',
  'synthetic archived attempt'
);
INSERT INTO public.deletion_archives (
  id, request_id, kind, target_user_id, entity_type, entity_id, status, operation_key, snapshot
) VALUES (
  '33333333-3333-4333-8333-333333333332',
  '33333333-3333-4333-8333-333333333331',
  'designer_client',
  '33333333-3333-4333-8333-333333333333',
  'CLIENT',
  '33333333-3333-4333-8333-333333333333',
  'ARCHIVED',
  'request:archived-attempt',
  '{"marker":"archived-attempt"}'::jsonb
);

-- Direct user deletion must not be blocked by an archive that already points at the request.
INSERT INTO auth.users (id) VALUES ('55555555-5555-4555-8555-555555555555');
INSERT INTO public.profiles (id, role, name) VALUES ('55555555-5555-4555-8555-555555555555', 'CLIENT', 'synthetic-direct');
INSERT INTO public.files (id, uploader_id) VALUES ('55555555-5555-4555-8555-555555555556', '55555555-5555-4555-8555-555555555555');
INSERT INTO public.deletion_requests (id, user_id, request_kind, status, reason)
VALUES (
  '55555555-5555-4555-8555-555555555551',
  '55555555-5555-4555-8555-555555555555',
  'designer_client',
  'pending',
  'synthetic direct after request'
);
INSERT INTO public.deletion_archives (
  id, request_id, kind, target_user_id, entity_type, entity_id, status, operation_key, snapshot
) VALUES (
  '55555555-5555-4555-8555-555555555552',
  '55555555-5555-4555-8555-555555555551',
  'designer_client',
  '55555555-5555-4555-8555-555555555555',
  'CLIENT',
  '55555555-5555-4555-8555-555555555555',
  'ARCHIVED',
  'request:direct-after-failure',
  '{"marker":"direct"}'::jsonb
);
