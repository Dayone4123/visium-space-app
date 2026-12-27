-- Project deletion phase-1 self-test. One transaction, then ROLLBACK.
-- Synthetic rows only. Do not run against production.

BEGIN;

INSERT INTO public.profiles (id, role) VALUES
  ('a1111111-1111-4111-8111-111111111111', 'ADMIN'),
  ('a2222222-2222-4222-8222-222222222222', 'DESIGNER'),
  ('a3333333-3333-4333-8333-333333333333', 'CLIENT'),
  ('a4444444-4444-4444-8444-444444444444', 'DESIGNER');

INSERT INTO public.projects (id, client_id, designer_id, cover_url) VALUES
  (
    'a5555555-5555-4555-8555-555555555555',
    'a3333333-3333-4333-8333-333333333333',
    'a2222222-2222-4222-8222-222222222222',
    NULL
  ),
  (
    'a5555555-5555-4555-8555-555555555552',
    'a3333333-3333-4333-8333-333333333333',
    'a2222222-2222-4222-8222-222222222222',
    NULL
  ),
  (
    'a5555555-5555-4555-8555-555555555553',
    'a3333333-3333-4333-8333-333333333333',
    'a2222222-2222-4222-8222-222222222222',
    NULL
  );

INSERT INTO public.files (id, project_id, storage_path, url, uploader_id) VALUES (
  'a7777777-7777-4777-8777-777777777777',
  'a5555555-5555-4555-8555-555555555555',
  'a3333333-3333-4333-8333-333333333333/projects/a5555555-5555-4555-8555-555555555555/COVER/keep',
  'note',
  'a2222222-2222-4222-8222-222222222222'
);

INSERT INTO public.messages (id, project_id, sender_id, attachment_url, text) VALUES (
  'a8888888-8888-4888-8888-888888888888',
  'a5555555-5555-4555-8555-555555555555',
  'a2222222-2222-4222-8222-222222222222',
  'a2222222-2222-4222-8222-222222222222/chat/a5555555-5555-4555-8555-555555555555/keep',
  'fixture-body'
);

INSERT INTO public.file_comments (id, file_id) VALUES (
  'a9999999-9999-4999-8999-999999999999',
  'a7777777-7777-4777-8777-777777777777'
);

INSERT INTO public.project_questionnaires (id, project_id) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'a5555555-5555-4555-8555-555555555555'
);

INSERT INTO public.registration_notify_targets (id, profile_id, project_id) VALUES (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'a3333333-3333-4333-8333-333333333333',
  'a5555555-5555-4555-8555-555555555555'
), (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc',
  'a3333333-3333-4333-8333-333333333333',
  NULL
);

INSERT INTO public.activity_logs (id, project_id) VALUES (
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'a5555555-5555-4555-8555-555555555555'
);

INSERT INTO public.deletion_requests (id, user_id, requester_id, request_kind, target_project_id, status, reason) VALUES
  (
    'a6666666-6666-4666-8666-666666666666',
    'a3333333-3333-4333-8333-333333333333',
    'a2222222-2222-4222-8222-222222222222',
    'designer_project',
    'a5555555-5555-4555-8555-555555555555',
    'pending',
    'fixture-reason'
  ),
  (
    'a6666666-6666-4666-8666-666666666662',
    'a3333333-3333-4333-8333-333333333333',
    'a2222222-2222-4222-8222-222222222222',
    'designer_client',
    NULL,
    'pending',
    'fixture-reason'
  ),
  (
    'a6666666-6666-4666-8666-666666666663',
    'a3333333-3333-4333-8333-333333333333',
    'a2222222-2222-4222-8222-222222222222',
    'designer_project',
    'a5555555-5555-4555-8555-555555555552',
    'rejected',
    'fixture-reason'
  );

INSERT INTO public.moderation_alerts (id, project_id, message_id) VALUES (
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'a5555555-5555-4555-8555-555555555555',
  'a8888888-8888-4888-8888-888888888888'
);
INSERT INTO public.consent_logs (id, user_id) VALUES (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'a3333333-3333-4333-8333-333333333333'
);
INSERT INTO public.legal_documents (id, doc_key) VALUES (
  'ffffffff-ffff-4fff-8fff-ffffffffffff',
  'fixture'
);
INSERT INTO public.telegram_dispatch_log (id, entity_id) VALUES (
  'abababab-abab-4aba-8aba-abababababab',
  'a5555555-5555-4555-8555-555555555555'
);
INSERT INTO storage.objects (bucket_id, name) VALUES
  (
    'project-files',
    'a3333333-3333-4333-8333-333333333333/projects/a5555555-5555-4555-8555-555555555555/COVER/keep'
  ),
  (
    'chat-attachments',
    'a2222222-2222-4222-8222-222222222222/chat/a5555555-5555-4555-8555-555555555555/keep'
  ),
  ('avatars', 'a3333333-3333-4333-8333-333333333333/avatar'),
  (
    'project-files',
    'a4444444-4444-4444-8444-444444444444/projects/a5555555-5555-4555-8555-555555555553/../escape'
  );

DO $$
DECLARE
  admin uuid := 'a1111111-1111-4111-8111-111111111111';
  outsider uuid := 'a4444444-4444-4444-8444-444444444444';
  project uuid := 'a5555555-5555-4555-8555-555555555555';
  other uuid := 'a5555555-5555-4555-8555-555555555552';
  direct_project uuid := 'a5555555-5555-4555-8555-555555555553';
  request uuid := 'a6666666-6666-4666-8666-666666666666';
  client_request uuid := 'a6666666-6666-4666-8666-666666666662';
  rejected_request uuid := 'a6666666-6666-4666-8666-666666666663';
  job uuid;
  again uuid;
  item uuid;
  token uuid;
  seen text;
  n integer;
  summary_status text;
BEGIN
  IF has_function_privilege('authenticated', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE') IS NOT TRUE
     OR has_function_privilege('anon', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('public', 'public.begin_project_deletion(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.project_deletion_copy_batch(uuid,integer)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.project_deletion_copy_batch(uuid,integer)', 'EXECUTE') IS NOT TRUE
     OR has_function_privilege('authenticated', 'public.commit_project_deletion(uuid)', 'EXECUTE') IS NOT TRUE
     OR has_function_privilege('service_role', 'public.commit_project_deletion(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.project_deletion_manifest_hash(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.project_deletion_classify(text,uuid,uuid[])', 'EXECUTE')
     OR has_function_privilege('public', 'public.project_deletion_copy_batch(uuid,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.project_deletion_mark_item_copied(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.project_deletion_mark_item_copied(uuid,uuid)', 'EXECUTE') IS NOT TRUE
     OR to_regprocedure('public.project_deletion_mark_item_copied(uuid)') IS NOT NULL
     OR has_function_privilege('service_role', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.list_project_deletion_jobs(integer,timestamptz)', 'EXECUTE') IS NOT TRUE
     OR to_regprocedure('public.project_deletion_mark_item_copy_failed(uuid,text)') IS NOT NULL
  THEN
    RAISE EXCEPTION 'function_grants';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'begin_project_deletion',
        'commit_project_deletion',
        'project_deletion_copy_batch',
        'project_deletion_cleanup_batch',
        'project_deletion_finish_archive',
        'project_deletion_finish_cleanup',
        'project_deletion_require_admin'
      )
      AND (
        NOT p.prosecdef
        OR p.proconfig IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM unnest(p.proconfig) cfg
          WHERE cfg = 'search_path=pg_catalog'
        )
      )
  ) THEN
    RAISE EXCEPTION 'definer_search_path';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'project_deletion_manifest_hash'
      AND EXISTS (
        SELECT 1 FROM unnest(p.proconfig) cfg
        WHERE cfg = 'search_path=pg_catalog'
      )
  ) THEN
    RAISE EXCEPTION 'hash_search_path';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('project_deletion_jobs', 'project_deletion_job_items')
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
  ) THEN
    RAISE EXCEPTION 'rls_not_forced';
  END IF;
  IF public.project_deletion_manifest_hash('project-files|a')
     IS DISTINCT FROM public.project_deletion_manifest_hash('project-files|a')
     OR public.project_deletion_manifest_hash('project-files|a')
        = public.project_deletion_manifest_hash('chat-attachments|a')
     OR char_length(public.project_deletion_manifest_hash('project-files|a')) <> 64 THEN
    RAISE EXCEPTION 'hash_not_stable';
  END IF;
  IF (
    SELECT verdict FROM public.project_deletion_classify(
      '', 'a5555555-5555-4555-8555-555555555555',
      ARRAY['a3333333-3333-4333-8333-333333333333']::uuid[]
    )
  ) <> 'ignore'
  OR (
    SELECT verdict FROM public.project_deletion_classify(
      'https://example.test/file', 'a5555555-5555-4555-8555-555555555555',
      ARRAY['a3333333-3333-4333-8333-333333333333']::uuid[]
    )
  ) <> 'ignore'
  OR (
    SELECT verdict FROM public.project_deletion_classify(
      'a3333333-3333-4333-8333-333333333333/projects/a5555555-5555-4555-8555-555555555555/COVER/keep',
      'a5555555-5555-4555-8555-555555555555',
      ARRAY['a3333333-3333-4333-8333-333333333333']::uuid[]
    )
  ) <> 'accept'
  OR (
    SELECT verdict FROM public.project_deletion_classify(
      'a4444444-4444-4444-8444-444444444444/projects/a5555555-5555-4555-8555-555555555555/COVER/keep',
      'a5555555-5555-4555-8555-555555555555',
      ARRAY['a3333333-3333-4333-8333-333333333333']::uuid[]
    )
  ) <> 'reject'
  OR (
    SELECT count(*) FROM (VALUES
      ('../x'), ('./x'), ('/x'), ('a//b'), ('a\\b'), ('a/%2e%2e/b'), ('a/%252e/b'),
      ('a/%2f/b'), ('a/./b'), ('a/../b'), ('a／b'), ('uuid/projects/p/'),
      ('a3333333-3333-4333-8333-333333333333/projects/a5555555-5555-4555-8555-555555555555/COVER/ke' || repeat('e', 1100))
    ) AS bad(raw)
    WHERE (
      SELECT verdict FROM public.project_deletion_classify(
        bad.raw, 'a5555555-5555-4555-8555-555555555555',
        ARRAY['a3333333-3333-4333-8333-333333333333']::uuid[]
      )
    ) IS DISTINCT FROM 'reject'
    ) <> 0
    OR (
      SELECT verdict FROM public.project_deletion_classify(
        'a' || chr(7) || 'b', 'a5555555-5555-4555-8555-555555555555',
        ARRAY['a3333333-3333-4333-8333-333333333333']::uuid[]
      )
    ) IS DISTINCT FROM 'reject' THEN
    RAISE EXCEPTION 'path_verdict';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  BEGIN
    PERFORM * FROM public.begin_project_deletion(request, NULL);
    RAISE EXCEPTION 'anonymous_begin_allowed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM <> 'project_deletion_forbidden' THEN RAISE; END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', outsider::text, true);
  BEGIN
    PERFORM * FROM public.begin_project_deletion(request, NULL);
    RAISE EXCEPTION 'non_admin_begin_allowed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM <> 'project_deletion_forbidden' THEN RAISE; END IF;
  END;

  UPDATE public.profiles SET blocked_at = now() WHERE id = admin;
  PERFORM set_config('request.jwt.claim.sub', admin::text, true);
  BEGIN
    PERFORM * FROM public.begin_project_deletion(request, NULL);
    RAISE EXCEPTION 'inactive_begin_allowed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM <> 'project_deletion_inactive_session' THEN RAISE; END IF;
  END;
  UPDATE public.profiles SET blocked_at = NULL WHERE id = admin;

  BEGIN
    PERFORM * FROM public.begin_project_deletion(client_request, NULL);
    RAISE EXCEPTION 'wrong_kind_allowed';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'project_deletion_wrong_kind' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM * FROM public.begin_project_deletion(rejected_request, NULL);
    RAISE EXCEPTION 'rejected_begin_allowed';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'project_deletion_not_pending' THEN RAISE; END IF;
  END;

  BEGIN
    PERFORM * FROM public.begin_project_deletion(request, other);
    RAISE EXCEPTION 'mismatch_allowed';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'project_deletion_mismatch' THEN RAISE; END IF;
  END;

  SELECT b.job_id INTO job FROM public.begin_project_deletion(request, NULL) b;
  SELECT b.job_id INTO again FROM public.begin_project_deletion(request, project) b;
  IF job IS NULL OR job IS DISTINCT FROM again THEN
    RAISE EXCEPTION 'begin_not_idempotent';
  END IF;
  SELECT b.job_id INTO again FROM public.begin_project_deletion(NULL, project) b;
  IF again IS DISTINCT FROM job THEN
    RAISE EXCEPTION 'direct_created_second_job';
  END IF;
  SELECT count(*) INTO n FROM public.project_deletion_jobs WHERE project_id = project;
  IF n <> 1 THEN
    RAISE EXCEPTION 'project_job_count';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = job
      AND (
        source_bucket NOT IN ('project-files', 'chat-attachments')
        OR source_object_path ~ '\.\.|\\\\|^/|//'
        OR archive_object_path !~ ('^jobs/' || job::text || '/')
        OR source_object_path LIKE '%escape%'
      )
  ) THEN
    RAISE EXCEPTION 'manifest_scope';
  END IF;
  SELECT count(*) INTO n FROM public.project_deletion_job_items WHERE job_id = job;
  IF n <> 2 THEN
    RAISE EXCEPTION 'manifest_count';
  END IF;
  SELECT count(*) INTO n FROM public.project_deletion_copy_batch(job, 10);
  IF n <> 2 THEN
    RAISE EXCEPTION 'copy_batch_count';
  END IF;

  SELECT i.id, i.claim_token INTO item, token
  FROM public.project_deletion_job_items i
  WHERE i.job_id = job
  ORDER BY i.source_bucket
  LIMIT 1;
  BEGIN
    PERFORM public.project_deletion_mark_item_copied(item, '00000000-0000-4000-8000-000000000099');
    RAISE EXCEPTION 'wrong_token_accepted';
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM IS DISTINCT FROM 'project_deletion_claim_lost' THEN
        RAISE EXCEPTION 'wrong_token_code';
      END IF;
  END;
  PERFORM public.project_deletion_mark_item_copy_failed(item, token, 'storage_unavailable');
  IF public.project_deletion_finish_archive(job) <> 'archive_failed_retryable' THEN
    RAISE EXCEPTION 'archive_retry_state';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = project)
     OR NOT EXISTS (SELECT 1 FROM public.files WHERE project_id = project) THEN
    RAISE EXCEPTION 'archive_failure_deleted_rows';
  END IF;
  SELECT b.job_id, b.status INTO again, seen FROM public.begin_project_deletion(request, NULL) b;
  IF again IS DISTINCT FROM job OR seen <> 'archive_preparing' THEN
    RAISE EXCEPTION 'retry_did_not_resume';
  END IF;
  SELECT b.item_id, b.claim_token INTO item, token
  FROM public.project_deletion_copy_batch(job, 10) b
  WHERE b.item_id = item;
  PERFORM public.project_deletion_mark_item_copied(item, token);
  PERFORM public.project_deletion_mark_item_copied(item, token);
  UPDATE public.project_deletion_job_items
  SET status = 'copied', error_code = NULL, claimed_until = NULL
  WHERE job_id = job AND status IN ('pending', 'copy_failed');
  INSERT INTO storage.objects (bucket_id, name)
  SELECT 'deletion-archive', i.archive_object_path
  FROM public.project_deletion_job_items i
  WHERE i.job_id = job;
  IF public.project_deletion_finish_archive(job) <> 'ready_for_database_delete' THEN
    RAISE EXCEPTION 'archive_not_ready';
  END IF;

  BEGIN
    PERFORM public.commit_project_deletion(
      (SELECT b.job_id FROM public.begin_project_deletion(NULL, direct_project) b)
    );
    RAISE EXCEPTION 'commit_before_ready_allowed';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM NOT IN ('project_deletion_not_ready', 'project_deletion_archive_incomplete') THEN
      RAISE;
    END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', outsider::text, true);
  BEGIN
    DELETE FROM public.messages WHERE project_id = project;
    RAISE EXCEPTION 'message_delete_allowed';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM <> 'message_delete_forbidden' THEN
      RAISE;
    END IF;
  END;
  IF NOT EXISTS (SELECT 1 FROM public.messages WHERE project_id = project) THEN
    RAISE EXCEPTION 'message_delete_removed_row';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', admin::text, true);

  CREATE FUNCTION public.project_deletion_force_fail() RETURNS trigger
  LANGUAGE plpgsql AS $fn$
  BEGIN
    RAISE EXCEPTION 'forced_step_failure' USING ERRCODE = 'P0001';
  END;
  $fn$;
  FOREACH seen IN ARRAY ARRAY[
    'comments', 'files', 'messages', 'questionnaires', 'targets', 'project', 'archive', 'audit', 'request', 'job'
  ]
  LOOP
    BEGIN
      IF seen = 'comments' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE DELETE ON public.file_comments
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'files' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE DELETE ON public.files
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'messages' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE DELETE ON public.messages
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'questionnaires' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE DELETE ON public.project_questionnaires
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'targets' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE DELETE ON public.registration_notify_targets
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'project' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE DELETE ON public.projects
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'archive' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE INSERT ON public.deletion_archives
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'audit' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE INSERT ON public.admin_audit_log
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSIF seen = 'request' THEN
        CREATE TRIGGER project_deletion_force_fail BEFORE UPDATE ON public.deletion_requests
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      ELSE
        CREATE TRIGGER project_deletion_force_fail BEFORE UPDATE ON public.project_deletion_jobs
          FOR EACH ROW EXECUTE FUNCTION public.project_deletion_force_fail();
      END IF;
      PERFORM public.commit_project_deletion(job);
      RAISE EXCEPTION 'step_not_stopped';
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM <> 'forced_step_failure' THEN
        RAISE;
      END IF;
    END;
    IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = project)
       OR NOT EXISTS (SELECT 1 FROM public.files WHERE project_id = project)
       OR NOT EXISTS (SELECT 1 FROM public.messages WHERE project_id = project)
       OR EXISTS (SELECT 1 FROM public.deletion_archives WHERE target_project_id = project)
       OR (SELECT status FROM public.deletion_requests WHERE id = request) <> 'pending'
       OR (SELECT status FROM public.project_deletion_jobs WHERE id = job) <> 'ready_for_database_delete'
       OR (SELECT project_id FROM public.activity_logs WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') IS NULL
       OR NOT EXISTS (SELECT 1 FROM public.consent_logs)
       OR NOT EXISTS (SELECT 1 FROM public.legal_documents)
       OR NOT EXISTS (SELECT 1 FROM public.moderation_alerts)
       OR NOT EXISTS (SELECT 1 FROM public.telegram_dispatch_log)
       OR NOT EXISTS (SELECT 1 FROM public.projects WHERE id = other) THEN
      RAISE EXCEPTION 'step_not_rolled_back';
    END IF;
  END LOOP;

  BEGIN
    CREATE TABLE public.project_deletion_late_fk (
      id integer PRIMARY KEY,
      project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT
    );
    INSERT INTO public.project_deletion_late_fk VALUES (1, project);
    PERFORM public.commit_project_deletion(job);
    RAISE EXCEPTION 'late_fk_not_raised';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
  IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = project)
     OR EXISTS (SELECT 1 FROM public.deletion_archives WHERE target_project_id = project)
     OR (SELECT status FROM public.deletion_requests WHERE id = request) <> 'pending' THEN
    RAISE EXCEPTION 'late_fk_not_rolled_back';
  END IF;

  IF public.commit_project_deletion(job) <> 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'commit_status';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = project)
     OR EXISTS (SELECT 1 FROM public.files WHERE project_id = project)
     OR EXISTS (SELECT 1 FROM public.messages WHERE project_id = project)
     OR (SELECT status FROM public.deletion_requests WHERE id = request) <> 'approved'
     OR (SELECT status FROM public.project_deletion_jobs WHERE id = job) <> 'storage_cleanup_pending'
     OR NOT EXISTS (SELECT 1 FROM public.projects WHERE id = other)
     OR NOT EXISTS (SELECT 1 FROM public.consent_logs)
     OR NOT EXISTS (SELECT 1 FROM public.legal_documents)
     OR NOT EXISTS (SELECT 1 FROM public.moderation_alerts WHERE project_id = project)
     OR NOT EXISTS (SELECT 1 FROM public.telegram_dispatch_log)
     OR NOT EXISTS (SELECT 1 FROM public.activity_logs WHERE id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' AND project_id IS NULL)
     OR NOT EXISTS (
       SELECT 1 FROM public.registration_notify_targets
       WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc' AND project_id IS NULL
     )
     OR (
       SELECT snapshot->>'manifest_sha256'
       FROM public.deletion_archives
       WHERE target_project_id = project
     ) IS DISTINCT FROM public.project_deletion_manifest_hash((
       SELECT coalesce(string_agg(source_bucket || '|' || source_object_path, E'\n' ORDER BY source_bucket, source_object_path), '')
       FROM public.project_deletion_job_items
       WHERE job_id = job
     ))
     OR (SELECT count(*) FROM storage.objects) <> 6
     OR NOT EXISTS (
       SELECT 1 FROM public.admin_audit_log
       WHERE action_type = 'DELETE' AND admin_id = admin
     )
     OR EXISTS (
       SELECT 1 FROM public.deletion_archives
       WHERE target_project_id = project
         AND (
           snapshot ? 'reason'
           OR snapshot ? 'manifest_md5'
           OR snapshot->>'manifest_sha256' IS NULL
           OR char_length(snapshot->>'manifest_sha256') <> 64
           OR snapshot::text LIKE '%fixture-body%'
           OR snapshot::text LIKE '%fixture-reason%'
           OR status <> 'ARCHIVED'
         )
     ) THEN
    RAISE EXCEPTION 'commit_effects';
  END IF;
  IF public.commit_project_deletion(job) <> 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'commit_replay';
  END IF;
  SELECT count(*) INTO n FROM public.project_deletion_cleanup_batch(job, 10);
  IF n <> 2 THEN
    RAISE EXCEPTION 'cleanup_batch_count';
  END IF;

  SELECT i.id, i.claim_token INTO item, token
  FROM public.project_deletion_job_items i
  WHERE i.job_id = job
  ORDER BY i.id
  LIMIT 1;
  PERFORM public.project_deletion_mark_item_cleanup_failed(item, token, 'storage_unavailable');
  IF public.project_deletion_finish_cleanup(job) <> 'storage_cleanup_failed_retryable' THEN
    RAISE EXCEPTION 'cleanup_retry_state';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = project) THEN
    RAISE EXCEPTION 'cleanup_failure_restored_project';
  END IF;
  SELECT b.item_id, b.claim_token INTO item, token
  FROM public.project_deletion_cleanup_batch(job, 10) b
  WHERE b.item_id = item;
  PERFORM public.project_deletion_mark_item_cleaned(item, token);
  UPDATE public.project_deletion_job_items
  SET status = 'cleaned', error_code = NULL, claimed_until = NULL
  WHERE job_id = job AND status IN ('copied', 'cleanup_failed');
  IF public.project_deletion_finish_cleanup(job) <> 'completed' THEN
    RAISE EXCEPTION 'cleanup_complete';
  END IF;
  IF public.project_deletion_finish_cleanup(job) <> 'completed' THEN
    RAISE EXCEPTION 'cleanup_replay';
  END IF;
  SELECT s.status INTO summary_status
  FROM public.project_deletion_job_summary(job) s;
  IF summary_status <> 'completed' THEN
    RAISE EXCEPTION 'summary_status';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.deletion_archives
    WHERE target_project_id = project AND status = 'COMPLETED'
  ) THEN
    RAISE EXCEPTION 'archive_not_completed';
  END IF;

  BEGIN
    SET LOCAL ROLE authenticated;
    CREATE TABLE public.project_deletion_shadow(id integer);
    RAISE EXCEPTION 'authenticated_can_create';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.deletion_archives (kind, entity_type, entity_id, operation_key, status, snapshot)
    VALUES ('admin_project', 'PROJECT', 'probe', 'probe-operation', 'ARCHIVED', '{"operation":"project_delete"}'::jsonb);
    UPDATE public.deletion_archives SET status = 'COMPLETED' WHERE operation_key = 'probe-operation';
    DELETE FROM public.deletion_archives WHERE operation_key = 'probe-operation';
    RAISE EXCEPTION 'archive_delete_allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'Deletion history is append-only' THEN
      RAISE;
    END IF;
  END;

  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM 1 FROM public.project_deletion_job_items;
    RAISE EXCEPTION 'authenticated_read_items';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM LIKE '%/projects/%' OR SQLERRM LIKE '%/chat/%' THEN
      RAISE EXCEPTION 'path_leaked';
    END IF;
  END;

  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM * FROM public.begin_project_deletion(NULL, other);
    RAISE EXCEPTION 'service_role_begin_allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    UPDATE public.project_deletion_jobs SET status = 'archive_preparing' WHERE id = job;
    RAISE EXCEPTION 'bad_transition_allowed';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'project_deletion_bad_transition' THEN
      RAISE;
    END IF;
  END;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE indexname = 'project_deletion_jobs_one_open_project_idx'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%project_id%'
      AND indexdef ILIKE '%completed%'
  ) THEN
    RAISE EXCEPTION 'open_project_index_missing';
  END IF;
END $$;

ROLLBACK;
