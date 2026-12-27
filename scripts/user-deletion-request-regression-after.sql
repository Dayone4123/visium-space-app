-- Post-migration checks. phase is clean or broken.
\if :{?phase}
\else
\echo 'phase is required'
\quit 1
\endif

DO $$ BEGIN
  IF current_database() NOT IN ('vizium_del_clean', 'vizium_del_broken') THEN
    RAISE EXCEPTION 'refusing regression outside local databases';
  END IF;
END $$;

DO $$
DECLARE
  fk text;
  history text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO fk
  FROM pg_constraint
  WHERE conname = 'deletion_archives_request_id_fkey';
  IF fk NOT LIKE '%ON DELETE RESTRICT%' THEN
    RAISE EXCEPTION 'archive request FK was not switched to RESTRICT';
  END IF;
  IF fk LIKE '%ON DELETE SET NULL%' THEN
    RAISE EXCEPTION 'archive request FK still nulls request_id';
  END IF;

  history := pg_get_functiondef('public.protect_deletion_archive_history()'::regprocedure);
  IF history NOT LIKE '%Only the initial deletion status transition is allowed%'
     OR history NOT LIKE '%Deletion history is append-only%' THEN
    RAISE EXCEPTION 'archive history trigger was rewritten';
  END IF;
  IF to_regprocedure('public.commit_project_deletion(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'isolated regression unexpectedly defined project deletion';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.regression_meta WHERE key = 'history_md5'
  ) AND (
    SELECT value FROM public.regression_meta WHERE key = 'history_md5'
  ) IS DISTINCT FROM md5(history) THEN
    RAISE EXCEPTION 'archive history function changed across the migration';
  END IF;
END $$;

-- Applying the migration again must be a no-op success.
\ir ../supabase/migrations/20260926190000_keep_linked_deletion_requests.sql

DO $$
DECLARE
  history text;
  config text[];
BEGIN
  IF NOT has_function_privilege('service_role', 'public.delete_user_internal(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role lost EXECUTE on delete_user_internal';
  END IF;
  IF has_function_privilege('anon', 'public.delete_user_internal(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.delete_user_internal(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'API role can EXECUTE delete_user_internal';
  END IF;
  SELECT proconfig INTO config
  FROM pg_proc
  WHERE oid = 'public.delete_user_internal(uuid)'::regprocedure;
  IF NOT (config @> ARRAY['search_path=public, auth'] OR config @> ARRAY['search_path=public,auth']) THEN
    RAISE EXCEPTION 'delete_user_internal search_path changed';
  END IF;
  IF NOT (
    SELECT prosecdef FROM pg_proc WHERE oid = 'public.delete_user_internal(uuid)'::regprocedure
  ) THEN
    RAISE EXCEPTION 'delete_user_internal is not security definer';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'reject_duplicate_deletion_archive_request'
      AND tgrelid = 'public.deletion_archives'::regclass
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'duplicate archive request trigger is missing';
  END IF;
  history := pg_get_functiondef('public.protect_deletion_archive_history()'::regprocedure);
  IF EXISTS (SELECT 1 FROM public.regression_meta WHERE key = 'history_md5')
     AND (SELECT value FROM public.regression_meta WHERE key = 'history_md5') IS DISTINCT FROM md5(history) THEN
    RAISE EXCEPTION 'archive history function changed after reapplying the migration';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.regression_expect(label text, ok boolean)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT ok THEN
    RAISE EXCEPTION 'regression failed: %', label;
  END IF;
END;
$$;

-- New designer-client request: one archive, deletion completes, repeat is a no-op.
DO $$
#variable_conflict use_variable
DECLARE
  client_id uuid := '11111111-1111-4111-8111-111111111111';
  request_id uuid := '11111111-1111-4111-8111-111111111112';
  archive_id uuid := '11111111-1111-4111-8111-111111111113';
  err text;
  returned_state text;
BEGIN
  IF current_database() <> 'vizium_del_clean' THEN
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.deletion_archives) <> 0
     OR (SELECT count(*) FROM public.deletion_requests) <> 0 THEN
    RAISE EXCEPTION 'clean database was not empty before the new request';
  END IF;

  INSERT INTO auth.users (id) VALUES (client_id);
  INSERT INTO public.profiles (id, role, name) VALUES (client_id, 'CLIENT', 'synthetic-new');
  INSERT INTO public.files (id, uploader_id) VALUES ('11111111-1111-4111-8111-111111111114', client_id);
  INSERT INTO public.messages (id, sender_id) VALUES ('11111111-1111-4111-8111-111111111115', client_id);
  INSERT INTO public.support_messages (id, user_id) VALUES ('11111111-1111-4111-8111-111111111116', client_id);
  INSERT INTO public.deletion_requests (id, user_id, requester_id, request_kind, status, reason)
  VALUES (request_id, client_id, '22222222-2222-4222-8222-222222222222', 'designer_client', 'pending', 'synthetic new request');

  INSERT INTO public.deletion_archives (
    id, request_id, kind, target_user_id, entity_type, entity_id, status, operation_key, snapshot, reason
  ) VALUES (
    archive_id, request_id, 'designer_client', client_id, 'CLIENT', client_id::text,
    'ARCHIVED', 'request:new', '{"marker":"new"}'::jsonb, 'synthetic new request'
  );
  PERFORM public.delete_user_internal(client_id);
  UPDATE public.deletion_archives SET status = 'COMPLETED' WHERE id = archive_id AND status = 'ARCHIVED';
  UPDATE public.deletion_requests SET status = 'approved' WHERE id = request_id AND status = 'pending';

  PERFORM public.regression_expect('new archive count', (SELECT count(*) FROM public.deletion_archives) = 1);
  PERFORM public.regression_expect('new archive completed',
    (SELECT status = 'COMPLETED'
        AND deletion_archives.request_id = request_id
        AND snapshot = '{"marker":"new"}'::jsonb
     FROM public.deletion_archives WHERE id = archive_id));
  PERFORM public.regression_expect('new request kept without user',
    (SELECT status = 'approved' AND user_id IS NULL AND reason = 'synthetic new request'
     FROM public.deletion_requests WHERE id = request_id));
  PERFORM public.regression_expect('new user removed',
    (SELECT count(*) FROM public.profiles WHERE id = client_id) = 0
    AND (SELECT count(*) FROM auth.users WHERE id = client_id) = 0
    AND (SELECT count(*) FROM public.files WHERE uploader_id = client_id) = 0
    AND (SELECT count(*) FROM public.messages WHERE sender_id = client_id) = 0
    AND (SELECT count(*) FROM public.support_messages WHERE user_id = client_id) = 0);

  PERFORM public.delete_user_internal(client_id);
  PERFORM public.regression_expect('idempotent archive count', (SELECT count(*) FROM public.deletion_archives) = 1);
  PERFORM public.regression_expect('idempotent request',
    (SELECT status FROM public.deletion_requests WHERE id = request_id) = 'approved');

  BEGIN
    INSERT INTO public.deletion_archives (
      id, request_id, kind, target_user_id, status, operation_key, snapshot
    ) VALUES (
      '11111111-1111-4111-8111-111111111119', request_id, 'designer_client', client_id,
      'ARCHIVED', 'request:new-other', '{}'::jsonb
    );
    RAISE EXCEPTION 'second archive for the same request was accepted';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'deletion_archive_request_exists' THEN
      RAISE EXCEPTION 'second archive was blocked by a different constraint';
    END IF;
  END;

  BEGIN
    INSERT INTO public.deletion_archives (
      id, request_id, kind, target_user_id, status, operation_key, snapshot
    ) VALUES (
      '11111111-1111-4111-8111-11111111111a', NULL, 'admin_client', client_id,
      'ARCHIVED', 'admin:CLIENT:probe', '{}'::jsonb
    );
    RAISE EXCEPTION 'null request archive probe';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'null request archive probe' THEN
      RAISE;
    END IF;
  END;

  BEGIN
    UPDATE public.deletion_requests SET status = 'rejected' WHERE id = request_id;
    RAISE EXCEPTION 'terminal request status was rewritten';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'deletion_request_terminal_status' THEN
      RAISE;
    END IF;
  END;

  BEGIN
    DELETE FROM public.deletion_requests WHERE id = request_id;
    RAISE EXCEPTION 'archived request was deleted';
  EXCEPTION WHEN foreign_key_violation THEN
    GET STACKED DIAGNOSTICS returned_state = RETURNED_SQLSTATE;
    IF returned_state IS DISTINCT FROM '23503' THEN
      RAISE EXCEPTION 'archived request delete used an unexpected sqlstate';
    END IF;
  END;

  BEGIN
    UPDATE public.deletion_archives SET snapshot = '{"marker":"tamper"}'::jsonb WHERE id = archive_id;
    RAISE EXCEPTION 'archive snapshot rewrite was accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'Only the initial deletion status transition is allowed' THEN
      RAISE;
    END IF;
  END;

  BEGIN
    DELETE FROM public.deletion_archives WHERE id = archive_id;
    RAISE EXCEPTION 'archive delete was accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'Deletion history is append-only' THEN
      RAISE;
    END IF;
  END;
END $$;

-- Stuck ARCHIVED archive is completed in place. Stuck FAILED archive is not rewritten and not duplicated.
DO $$
DECLARE
  err text;
  failed_client uuid := '44444444-4444-4444-8444-444444444444';
  failed_request uuid := '44444444-4444-4444-8444-444444444441';
  failed_archive uuid := '44444444-4444-4444-8444-444444444442';
  archived_client uuid := '33333333-3333-4333-8333-333333333333';
  archived_request uuid := '33333333-3333-4333-8333-333333333331';
  archived_archive uuid := '33333333-3333-4333-8333-333333333332';
  direct_client uuid := '55555555-5555-4555-8555-555555555555';
  direct_request uuid := '55555555-5555-4555-8555-555555555551';
  direct_archive uuid := '55555555-5555-4555-8555-555555555552';
BEGIN
  IF current_database() <> 'vizium_del_broken' THEN
    RETURN;
  END IF;

  BEGIN
    UPDATE public.deletion_archives SET status = 'COMPLETED' WHERE id = failed_archive;
    RAISE EXCEPTION 'FAILED archive was completed';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'Only the initial deletion status transition is allowed' THEN
      RAISE;
    END IF;
  END;

  PERFORM public.delete_user_internal(failed_client);
  UPDATE public.deletion_requests SET status = 'approved' WHERE id = failed_request AND status = 'pending';
  PERFORM public.regression_expect('failed attempt same archive',
    (SELECT count(*) FROM public.deletion_archives WHERE operation_key = 'request:failed-attempt') = 1
    AND (SELECT status FROM public.deletion_archives WHERE id = failed_archive) = 'FAILED'
    AND (SELECT request_id FROM public.deletion_archives WHERE id = failed_archive) = failed_request
    AND (SELECT snapshot FROM public.deletion_archives WHERE id = failed_archive) = '{"marker":"failed-attempt"}'::jsonb);
  PERFORM public.regression_expect('failed attempt user removed request kept',
    (SELECT count(*) FROM public.profiles WHERE id = failed_client) = 0
    AND (SELECT count(*) FROM public.files WHERE uploader_id = failed_client) = 0
    AND (SELECT status = 'approved' AND user_id IS NULL FROM public.deletion_requests WHERE id = failed_request));

  BEGIN
    INSERT INTO public.deletion_archives (
      id, request_id, kind, target_user_id, status, operation_key, snapshot
    ) VALUES (
      '44444444-4444-4444-8444-444444444449', failed_request, 'designer_client', failed_client,
      'ARCHIVED', 'request:failed-attempt-other', '{}'::jsonb
    );
    RAISE EXCEPTION 'old client inserted a second archive for a failed request';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'deletion_archive_request_exists' THEN
      RAISE EXCEPTION 'failed-request duplicate was blocked by a different constraint';
    END IF;
  END;
  PERFORM public.regression_expect('failed attempt unchanged after rejected insert',
    (SELECT count(*) FROM public.deletion_archives WHERE request_id = failed_request) = 1
    AND (SELECT status = 'FAILED'
            AND snapshot = '{"marker":"failed-attempt"}'::jsonb
         FROM public.deletion_archives WHERE id = failed_archive));

  PERFORM public.delete_user_internal(archived_client);
  UPDATE public.deletion_archives SET status = 'COMPLETED' WHERE id = archived_archive AND status = 'ARCHIVED';
  UPDATE public.deletion_requests SET status = 'approved' WHERE id = archived_request AND status = 'pending';
  PERFORM public.regression_expect('archived attempt completed in place',
    (SELECT count(*) FROM public.deletion_archives WHERE operation_key = 'request:archived-attempt') = 1
    AND (SELECT status = 'COMPLETED'
            AND deletion_archives.request_id = archived_request
            AND snapshot = '{"marker":"archived-attempt"}'::jsonb
         FROM public.deletion_archives WHERE id = archived_archive));
  PERFORM public.regression_expect('archived attempt user removed',
    (SELECT count(*) FROM public.profiles WHERE id = archived_client) = 0
    AND (SELECT status = 'approved' AND user_id IS NULL FROM public.deletion_requests WHERE id = archived_request));

  PERFORM public.delete_user_internal(archived_client);
  PERFORM public.regression_expect('archived attempt second pass',
    (SELECT count(*) FROM public.deletion_archives WHERE operation_key = 'request:archived-attempt') = 1
    AND (SELECT status FROM public.deletion_archives WHERE id = archived_archive) = 'COMPLETED');

  PERFORM public.delete_user_internal(direct_client);
  PERFORM public.regression_expect('direct delete not blocked',
    (SELECT count(*) FROM public.profiles WHERE id = direct_client) = 0
    AND (SELECT count(*) FROM public.files WHERE uploader_id = direct_client) = 0
    AND (SELECT status = 'ARCHIVED'
            AND deletion_archives.request_id = direct_request
            AND snapshot = '{"marker":"direct"}'::jsonb
         FROM public.deletion_archives WHERE id = direct_archive)
    AND (SELECT status = 'pending' AND user_id IS NULL FROM public.deletion_requests WHERE id = direct_request));
END $$;

-- A failure after earlier deletes must restore every row from that call.
DO $$
#variable_conflict use_variable
DECLARE
  client_id uuid := '66666666-6666-4666-8666-666666666666';
  request_id uuid := '66666666-6666-4666-8666-666666666661';
  archive_id uuid := '66666666-6666-4666-8666-666666666662';
  err text;
BEGIN
  IF current_database() <> 'vizium_del_clean' THEN
    RETURN;
  END IF;
  INSERT INTO auth.users (id) VALUES (client_id);
  INSERT INTO public.profiles (id, role, name) VALUES (client_id, 'CLIENT', 'synthetic-partial');
  INSERT INTO public.files (id, uploader_id) VALUES ('66666666-6666-4666-8666-666666666663', client_id);
  INSERT INTO public.messages (id, sender_id) VALUES ('66666666-6666-4666-8666-666666666664', client_id);
  INSERT INTO public.deletion_requests (id, user_id, request_kind, status, reason)
  VALUES (request_id, client_id, 'designer_client', 'pending', 'synthetic partial');
  INSERT INTO public.deletion_archives (
    id, request_id, kind, target_user_id, status, operation_key, snapshot
  ) VALUES (
    archive_id, request_id, 'designer_client', client_id, 'ARCHIVED', 'request:partial', '{"marker":"partial"}'::jsonb
  );

  CREATE OR REPLACE FUNCTION public.regression_block_profile_delete()
  RETURNS trigger
  LANGUAGE plpgsql
  AS $fn$
  BEGIN
    RAISE EXCEPTION 'forced_partial_failure';
  END;
  $fn$;
  CREATE TRIGGER regression_block_profile_delete
    BEFORE DELETE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.regression_block_profile_delete();

  BEGIN
    PERFORM public.delete_user_internal(client_id);
    RAISE EXCEPTION 'partial failure was not raised';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS err = MESSAGE_TEXT;
    IF err IS DISTINCT FROM 'forced_partial_failure' THEN
      RAISE;
    END IF;
  END;

  DROP TRIGGER regression_block_profile_delete ON public.profiles;

  PERFORM public.regression_expect('partial profile restored', (SELECT count(*) FROM public.profiles WHERE id = client_id) = 1);
  PERFORM public.regression_expect('partial file restored', (SELECT count(*) FROM public.files WHERE uploader_id = client_id) = 1);
  PERFORM public.regression_expect('partial message restored', (SELECT count(*) FROM public.messages WHERE sender_id = client_id) = 1);
  PERFORM public.regression_expect('partial request restored',
    (SELECT status = 'pending' AND user_id = client_id FROM public.deletion_requests WHERE id = request_id));
  PERFORM public.regression_expect('partial archive restored',
    (SELECT status = 'ARCHIVED'
        AND deletion_archives.request_id = request_id
        AND snapshot = '{"marker":"partial"}'::jsonb
     FROM public.deletion_archives WHERE id = archive_id));
END $$;

-- Self-delete receipt has no archive, so it is still removed with the user.
DO $$
DECLARE
  client_id uuid := '88888888-8888-4888-8888-888888888888';
  request_id uuid := '88888888-8888-4888-8888-888888888881';
BEGIN
  IF current_database() <> 'vizium_del_clean' THEN
    RETURN;
  END IF;
  INSERT INTO auth.users (id) VALUES (client_id);
  INSERT INTO public.profiles (id, role, name) VALUES (client_id, 'CLIENT', 'synthetic-self');
  INSERT INTO public.deletion_requests (id, user_id, request_kind, status, reason)
  VALUES (request_id, client_id, 'self', 'approved', 'synthetic self delete');
  PERFORM public.delete_user_internal(client_id);
  PERFORM public.regression_expect('self request removed',
    (SELECT count(*) FROM public.deletion_requests WHERE id = request_id) = 0
    AND (SELECT count(*) FROM public.profiles WHERE id = client_id) = 0);
END $$;
