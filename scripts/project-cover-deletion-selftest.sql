-- Cover metadata rejection. Synthetic rows, then ROLLBACK.
-- Does not read or delete a rejected Storage path.

BEGIN;

INSERT INTO public.profiles (id, role) VALUES
  ('c1111111-1111-4111-8111-111111111111', 'ADMIN'),
  ('c2222222-2222-4222-8222-222222222222', 'DESIGNER'),
  ('c3333333-3333-4333-8333-333333333333', 'CLIENT'),
  ('c4444444-4444-4444-8444-444444444444', 'DESIGNER');

INSERT INTO public.projects (id, client_id, designer_id, cover_url, image_url) VALUES
  ('c5555555-5555-4555-8555-555555555551', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'bad/cover?raw=1', NULL),
  ('c5555555-5555-4555-8555-555555555552', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555552/../c5555555-5555-4555-8555-555555555552/COVER/x', NULL),
  ('c5555555-5555-4555-8555-555555555553', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'c4444444-4444-4444-8444-444444444444/projects/c5555555-5555-4555-8555-555555555553/COVER/foreign', NULL),
  ('c5555555-5555-4555-8555-555555555554', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'https://api.vizium-space.ru/storage/v1/object/public/project-files/c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555554/COVER/ok.jpg', NULL),
  ('c5555555-5555-4555-8555-555555555555', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL, NULL),
  ('c5555555-5555-4555-8555-555555555556', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL, 'nope/../../secret'),
  ('c5555555-5555-4555-8555-555555555557', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL, NULL),
  ('c5555555-5555-4555-8555-555555555558', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'bad/resume?cover=1', NULL),
  ('c5555555-5555-4555-8555-555555555559', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL, NULL);

INSERT INTO public.files (id, project_id, storage_path, uploader_id) VALUES
  ('c7777777-7777-4777-8777-777777777771', 'c5555555-5555-4555-8555-555555555551', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555551/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777772', 'c5555555-5555-4555-8555-555555555552', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555552/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777773', 'c5555555-5555-4555-8555-555555555553', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555553/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777774', 'c5555555-5555-4555-8555-555555555554', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555554/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777775', 'c5555555-5555-4555-8555-555555555555', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555555/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777776', 'c5555555-5555-4555-8555-555555555556', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555556/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777777', 'c5555555-5555-4555-8555-555555555557', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555557/VISUALIZATIONS/other.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777778', 'c5555555-5555-4555-8555-555555555558', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555558/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222');

INSERT INTO storage.objects (bucket_id, name) VALUES
  ('project-files', 'c4444444-4444-4444-8444-444444444444/projects/c5555555-5555-4555-8555-555555555553/COVER/foreign');

INSERT INTO public.deletion_requests (id, user_id, requester_id, request_kind, target_project_id, status, reason) VALUES
  ('c6666666-6666-4666-8666-666666666658', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'designer_project', 'c5555555-5555-4555-8555-555555555558', 'pending', 'fixture');

DO $$
DECLARE
  admin uuid := 'c1111111-1111-4111-8111-111111111111';
  malformed uuid := 'c5555555-5555-4555-8555-555555555551';
  traversal uuid := 'c5555555-5555-4555-8555-555555555552';
  foreign_project uuid := 'c5555555-5555-4555-8555-555555555553';
  normal uuid := 'c5555555-5555-4555-8555-555555555554';
  missing uuid := 'c5555555-5555-4555-8555-555555555555';
  image_bad uuid := 'c5555555-5555-4555-8555-555555555556';
  other uuid := 'c5555555-5555-4555-8555-555555555557';
  resume_project uuid := 'c5555555-5555-4555-8555-555555555558';
  resume_request uuid := 'c6666666-6666-4666-8666-666666666658';
  foreign_path text := 'c4444444-4444-4444-8444-444444444444/projects/c5555555-5555-4555-8555-555555555553/COVER/foreign';
  job uuid;
  again uuid;
  seen text;
  items integer;
  archives integer;
  snapshot jsonb;
  notices integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin::text, true);
  SELECT count(*) INTO notices FROM public.telegram_dispatch_log;

  SELECT b.job_id, b.status, b.item_count INTO job, seen, items
  FROM public.begin_project_deletion(NULL, malformed) b;
  IF seen IS DISTINCT FROM 'archive_preparing' OR items IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'malformed_cover_blocked';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_jobs
    WHERE id = job AND cover_metadata_rejected IS NOT TRUE
  ) OR EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = job AND source_object_path LIKE '%?%'
  ) OR EXISTS (
    SELECT 1 FROM public.deletion_archives WHERE operation_key = 'admin:PROJECT:' || malformed::text
  ) THEN
    RAISE EXCEPTION 'malformed_cover_stored_or_archived';
  END IF;

  SELECT b.job_id, b.status INTO job, seen FROM public.begin_project_deletion(NULL, traversal) b;
  IF seen IS DISTINCT FROM 'archive_preparing'
     OR EXISTS (
       SELECT 1 FROM public.project_deletion_job_items
       WHERE job_id = job AND source_object_path LIKE '%..%'
     ) THEN
    RAISE EXCEPTION 'traversal_cover_kept';
  END IF;

  SELECT b.status, b.item_count INTO seen, items
  FROM public.begin_project_deletion(NULL, foreign_project) b;
  IF seen IS DISTINCT FROM 'failed_manual_review' OR items IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'foreign_listing_was_omitted';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE name = foreign_path) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'foreign_object_removed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_job_items item
    JOIN public.project_deletion_jobs job_row ON job_row.id = item.job_id
    WHERE job_row.project_id = foreign_project
  ) THEN
    RAISE EXCEPTION 'foreign_path_became_an_item';
  END IF;

  SELECT b.job_id, b.status, b.item_count INTO job, seen, items
  FROM public.begin_project_deletion(NULL, normal) b;
  IF seen IS DISTINCT FROM 'archive_preparing' OR items IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'normal_cover_not_accepted';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_jobs WHERE id = job AND cover_metadata_rejected
  ) OR NOT EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = job
      AND source_object_path = 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555554/COVER/ok.jpg'
  ) THEN
    RAISE EXCEPTION 'normal_cover_missing_from_manifest';
  END IF;

  SELECT b.status, b.item_count INTO seen, items FROM public.begin_project_deletion(NULL, missing) b;
  IF seen IS DISTINCT FROM 'archive_preparing' OR items IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'missing_cover_blocked';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_jobs job_row
    JOIN public.project_deletion_job_items item ON item.job_id = job_row.id
    WHERE job_row.project_id = missing AND job_row.cover_metadata_rejected
  ) THEN
    RAISE EXCEPTION 'missing_cover_marked_rejected';
  END IF;

  SELECT b.status, b.item_count INTO seen, items FROM public.begin_project_deletion(NULL, image_bad) b;
  IF seen IS DISTINCT FROM 'failed_manual_review' OR items IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'non_cover_reject_was_omitted';
  END IF;

  SELECT b.job_id INTO job FROM public.begin_project_deletion(NULL, other) b;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = job AND source_object_path LIKE '%' || other::text || '%'
      AND source_object_path LIKE '%other.jpg%'
  ) IS NOT TRUE OR EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = job AND source_object_path LIKE '%' || malformed::text || '%'
  ) THEN
    RAISE EXCEPTION 'other_project_path_crossed';
  END IF;

  INSERT INTO public.project_deletion_jobs (
    id, project_id, deletion_request_id, operation_key, initiator_admin_id, status, error_code
  ) VALUES (
    'c8888888-8888-4888-8888-888888888888',
    resume_project,
    resume_request,
    'request:' || resume_request::text,
    admin,
    'failed_manual_review',
    'path_rejected'
  );
  SELECT b.job_id, b.status, b.item_count INTO job, seen, items
  FROM public.begin_project_deletion(resume_request, NULL) b;
  IF job IS DISTINCT FROM 'c8888888-8888-4888-8888-888888888888'::uuid
     OR seen IS DISTINCT FROM 'archive_preparing'
     OR items IS DISTINCT FROM 1
     OR EXISTS (SELECT 1 FROM public.deletion_archives WHERE operation_key = 'request:' || resume_request::text)
     OR EXISTS (
       SELECT 1 FROM public.project_deletion_job_items
       WHERE job_id = job AND source_object_path LIKE '%resume?%'
     ) THEN
    RAISE EXCEPTION 'failed_review_did_not_resume_once';
  END IF;
  SELECT b.job_id, b.item_count INTO again, items
  FROM public.begin_project_deletion(resume_request, NULL) b;
  SELECT count(*) INTO archives FROM public.deletion_archives WHERE operation_key = 'request:' || resume_request::text;
  IF again IS DISTINCT FROM job OR items IS DISTINCT FROM 1 OR archives IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'rerun_created_another_job_or_archive';
  END IF;

  UPDATE public.project_deletion_job_items
  SET status = 'copied'
  WHERE job_id = job;
  INSERT INTO storage.objects (bucket_id, name)
  SELECT 'deletion-archive', archive_object_path
  FROM public.project_deletion_job_items
  WHERE job_id = job;
  UPDATE public.project_deletion_jobs
  SET status = 'ready_for_database_delete'
  WHERE id = job;
  IF public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'resume_did_not_commit';
  END IF;
  SELECT deletion_archives.snapshot INTO snapshot
  FROM public.deletion_archives
  WHERE operation_key = 'request:' || resume_request::text;
  SELECT count(*) INTO archives FROM public.deletion_archives WHERE operation_key = 'request:' || resume_request::text;
  IF archives IS DISTINCT FROM 1
     OR snapshot -> 'omitted_sources' IS DISTINCT FROM '[{"source":"cover","verdict":"rejected"}]'::jsonb
     OR snapshot::text LIKE '%resume?%'
     OR snapshot::text LIKE '%bad/resume%' THEN
    RAISE EXCEPTION 'snapshot_stored_the_rejected_path';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = resume_project) THEN
    RAISE EXCEPTION 'project_rows_remained';
  END IF;
  IF public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'second_commit_changed_state';
  END IF;
  SELECT count(*) INTO archives FROM public.deletion_archives WHERE operation_key = 'request:' || resume_request::text;
  IF archives IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'second_commit_wrote_another_archive';
  END IF;
  IF (SELECT count(*) FROM public.telegram_dispatch_log) IS DISTINCT FROM notices THEN
    RAISE EXCEPTION 'deletion_sent_a_notification';
  END IF;
  IF (SELECT count(*) FROM storage.objects WHERE name = foreign_path) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'commit_removed_foreign_object';
  END IF;

  INSERT INTO public.project_deletion_jobs (
    id, project_id, operation_key, initiator_admin_id, status, error_code
  ) VALUES (
    'c8888888-8888-4888-8888-888888888889',
    'c5555555-5555-4555-8555-555555555559',
    'admin:PROJECT:manual-conflict',
    admin,
    'failed_manual_review',
    'archive_conflict'
  );
  BEGIN
    UPDATE public.project_deletion_jobs
    SET status = 'archive_preparing', error_code = NULL
    WHERE id = 'c8888888-8888-4888-8888-888888888889';
    RAISE EXCEPTION 'unrelated_manual_review_resumed';
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM NOT LIKE '%project_deletion_bad_transition%' THEN
        RAISE;
      END IF;
  END;
END $$;

INSERT INTO public.projects (id, client_id, designer_id, cover_url) VALUES
  ('c5555555-5555-4555-8555-555555555560', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'bad/missing?raw=1'),
  ('c5555555-5555-4555-8555-555555555561', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL),
  ('c5555555-5555-4555-8555-555555555562', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL),
  ('c5555555-5555-4555-8555-555555555563', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL),
  ('c5555555-5555-4555-8555-555555555564', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', NULL);

INSERT INTO public.files (id, project_id, storage_path, uploader_id) VALUES
  ('c7777777-7777-4777-8777-777777777780', 'c5555555-5555-4555-8555-555555555560', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555560/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777781', 'c5555555-5555-4555-8555-555555555561', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555561/VISUALIZATIONS/keep-a.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777782', 'c5555555-5555-4555-8555-555555555561', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555561/VISUALIZATIONS/keep-b.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777783', 'c5555555-5555-4555-8555-555555555562', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555562/VISUALIZATIONS/keep-a.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777784', 'c5555555-5555-4555-8555-555555555562', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555562/VISUALIZATIONS/keep-b.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777785', 'c5555555-5555-4555-8555-555555555563', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555563/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777786', 'c5555555-5555-4555-8555-555555555564', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555564/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222');

DO $$
DECLARE
  admin uuid := 'c1111111-1111-4111-8111-111111111111';
  missing_project uuid := 'c5555555-5555-4555-8555-555555555560';
  pair_project uuid := 'c5555555-5555-4555-8555-555555555561';
  incomplete_project uuid := 'c5555555-5555-4555-8555-555555555562';
  fake_project uuid := 'c5555555-5555-4555-8555-555555555563';
  abort_project uuid := 'c5555555-5555-4555-8555-555555555564';
  job uuid;
  again uuid;
  seen text;
  items integer;
  archives integer;
  snapshot jsonb;
  notices integer;
  projects_before integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin::text, true);
  SELECT count(*) INTO notices FROM public.telegram_dispatch_log;

  IF has_function_privilege('authenticated', 'public.project_deletion_mark_item_source_missing(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.project_deletion_abort_archive_attempt(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.project_deletion_mark_item_source_missing(uuid, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.project_deletion_abort_archive_attempt(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'source_missing_grants';
  END IF;

  SELECT b.job_id, b.status, b.item_count INTO job, seen, items
  FROM public.begin_project_deletion(NULL, missing_project) b;
  IF seen IS DISTINCT FROM 'archive_preparing' OR items IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'missing_source_did_not_start';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing', error_code = 'source_missing'
  WHERE job_id = job;
  IF public.project_deletion_finish_archive(job) IS DISTINCT FROM 'ready_for_database_delete' THEN
    RAISE EXCEPTION 'missing_source_did_not_finish_archive';
  END IF;
  IF public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'missing_source_did_not_commit';
  END IF;
  SELECT deletion_archives.snapshot INTO snapshot
  FROM public.deletion_archives
  WHERE operation_key = 'admin:PROJECT:' || missing_project::text;
  SELECT count(*) INTO archives
  FROM public.deletion_archives
  WHERE operation_key = 'admin:PROJECT:' || missing_project::text;
  IF archives IS DISTINCT FROM 1
     OR (snapshot -> 'counts' ->> 'source_missing_count') IS DISTINCT FROM '1'
     OR snapshot -> 'omitted_sources' IS DISTINCT FROM '[{"source":"cover","verdict":"rejected"}]'::jsonb
     OR snapshot -> 'missing_sources' IS DISTINCT FROM '[{"source":"project-files","verdict":"source_missing"}]'::jsonb
     OR snapshot::text LIKE '%VISUALIZATIONS%'
     OR snapshot::text LIKE '%missing?%'
     OR snapshot::text LIKE '%source_object_path%' THEN
    RAISE EXCEPTION 'missing_snapshot_leaked_or_miscounted';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = missing_project)
     OR EXISTS (SELECT 1 FROM public.files WHERE project_id = missing_project) THEN
    RAISE EXCEPTION 'missing_source_left_project_rows';
  END IF;
  IF EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'deletion-archive'
      AND name LIKE 'jobs/' || job::text || '/%'
  ) THEN
    RAISE EXCEPTION 'missing_source_created_archive_object';
  END IF;
  SELECT b.job_id INTO again FROM public.begin_project_deletion(NULL, missing_project) b;
  IF public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending'
     OR again IS DISTINCT FROM job THEN
    RAISE EXCEPTION 'missing_rerun_changed_job';
  END IF;
  SELECT count(*) INTO archives
  FROM public.deletion_archives
  WHERE operation_key = 'admin:PROJECT:' || missing_project::text;
  IF archives IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.telegram_dispatch_log) IS DISTINCT FROM notices THEN
    RAISE EXCEPTION 'missing_rerun_wrote_archive_or_notice';
  END IF;

  SELECT b.job_id, b.item_count INTO job, items
  FROM public.begin_project_deletion(NULL, pair_project) b;
  IF items IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'pair_expected_two_items';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'copied'
  WHERE job_id = job
    AND source_object_path LIKE '%keep-a.jpg';
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing', error_code = 'source_missing'
  WHERE job_id = job
    AND source_object_path LIKE '%keep-b.jpg';
  INSERT INTO storage.objects (bucket_id, name)
  SELECT 'deletion-archive', archive_object_path
  FROM public.project_deletion_job_items
  WHERE job_id = job AND status = 'copied';
  IF public.project_deletion_finish_archive(job) IS DISTINCT FROM 'ready_for_database_delete' THEN
    RAISE EXCEPTION 'pair_did_not_finish';
  END IF;
  IF public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'pair_did_not_commit';
  END IF;
  SELECT deletion_archives.snapshot INTO snapshot
  FROM public.deletion_archives
  WHERE operation_key = 'admin:PROJECT:' || pair_project::text;
  IF (snapshot -> 'counts' ->> 'source_missing_count') IS DISTINCT FROM '1'
     OR snapshot -> 'omitted_sources' IS NOT NULL
     OR snapshot::text LIKE '%VISUALIZATIONS%' THEN
    RAISE EXCEPTION 'pair_snapshot';
  END IF;

  SELECT count(*) INTO projects_before FROM public.projects;
  SELECT b.job_id INTO job FROM public.begin_project_deletion(NULL, incomplete_project) b;
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing', error_code = 'source_missing'
  WHERE job_id = job
    AND source_object_path LIKE '%keep-a.jpg';
  UPDATE public.project_deletion_jobs
  SET status = 'ready_for_database_delete'
  WHERE id = job;
  BEGIN
    PERFORM public.commit_project_deletion(job);
    RAISE EXCEPTION 'incomplete_commit_allowed';
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      IF SQLERRM NOT LIKE '%project_deletion_archive_incomplete%' THEN
        RAISE;
      END IF;
  END;
  IF (SELECT count(*) FROM public.projects) IS DISTINCT FROM projects_before
     OR EXISTS (SELECT 1 FROM public.deletion_archives WHERE operation_key = 'admin:PROJECT:' || incomplete_project::text)
     OR NOT EXISTS (SELECT 1 FROM public.projects WHERE id = incomplete_project) THEN
    RAISE EXCEPTION 'incomplete_deleted_project';
  END IF;

  SELECT count(*) INTO projects_before FROM public.projects;
  SELECT b.job_id INTO job FROM public.begin_project_deletion(NULL, fake_project) b;
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing', error_code = 'source_missing'
  WHERE job_id = job;
  INSERT INTO storage.objects (bucket_id, name)
  SELECT 'deletion-archive', archive_object_path
  FROM public.project_deletion_job_items
  WHERE job_id = job;
  IF public.project_deletion_finish_archive(job) IS DISTINCT FROM 'failed_manual_review' THEN
    RAISE EXCEPTION 'fake_copy_counted';
  END IF;
  IF (SELECT count(*) FROM public.projects) IS DISTINCT FROM projects_before
     OR NOT EXISTS (SELECT 1 FROM public.projects WHERE id = fake_project)
     OR EXISTS (SELECT 1 FROM public.deletion_archives WHERE operation_key = 'admin:PROJECT:' || fake_project::text) THEN
    RAISE EXCEPTION 'fake_copy_deleted_project';
  END IF;

  SELECT count(*) INTO projects_before FROM public.projects;
  SELECT b.job_id INTO job FROM public.begin_project_deletion(NULL, abort_project) b;
  UPDATE public.project_deletion_job_items
  SET status = 'copied'
  WHERE job_id = job;
  INSERT INTO storage.objects (bucket_id, name)
  SELECT 'deletion-archive', archive_object_path
  FROM public.project_deletion_job_items
  WHERE job_id = job;
  PERFORM public.project_deletion_abort_archive_attempt(job);
  IF (SELECT status FROM public.project_deletion_jobs WHERE id = job) IS DISTINCT FROM 'archive_failed_retryable'
     OR EXISTS (
       SELECT 1 FROM public.project_deletion_job_items
       WHERE job_id = job AND status IS DISTINCT FROM 'copy_failed'
     )
     OR EXISTS (SELECT 1 FROM public.deletion_archives WHERE operation_key = 'admin:PROJECT:' || abort_project::text)
     OR (SELECT count(*) FROM public.projects) IS DISTINCT FROM projects_before
     OR NOT EXISTS (SELECT 1 FROM public.files WHERE project_id = abort_project)
     OR NOT EXISTS (
       SELECT 1 FROM storage.objects o
       JOIN public.project_deletion_job_items i ON i.archive_object_path = o.name
       WHERE i.job_id = job AND o.bucket_id = 'deletion-archive'
     ) THEN
    RAISE EXCEPTION 'abort_removed_project_or_archive_row';
  END IF;
END $$;

INSERT INTO public.projects (id, client_id, designer_id, cover_url) VALUES
  ('c5555555-5555-4555-8555-555555555565', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'bad/missing?raw=1'),
  ('c5555555-5555-4555-8555-555555555566', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'bad/missing?raw=1'),
  ('c5555555-5555-4555-8555-555555555567', 'c3333333-3333-4333-8333-333333333333', 'c2222222-2222-4222-8222-222222222222', 'bad/missing?raw=1');

INSERT INTO public.files (id, project_id, storage_path, uploader_id) VALUES
  ('c7777777-7777-4777-8777-777777777787', 'c5555555-5555-4555-8555-555555555565', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555565/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777788', 'c5555555-5555-4555-8555-555555555566', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555566/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222'),
  ('c7777777-7777-4777-8777-777777777789', 'c5555555-5555-4555-8555-555555555567', 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555567/VISUALIZATIONS/keep.jpg', 'c2222222-2222-4222-8222-222222222222');

INSERT INTO storage.objects (bucket_id, name) VALUES
  ('project-files', 'c4444444-4444-4444-8444-444444444444/projects/c9999999-9999-4999-8999-999999999999/VISUALIZATIONS/foreign-keep.jpg');

DO $$
DECLARE
  admin uuid := 'c1111111-1111-4111-8111-111111111111';
  absent_project uuid := 'c5555555-5555-4555-8555-555555555565';
  late_project uuid := 'c5555555-5555-4555-8555-555555555566';
  retry_project uuid := 'c5555555-5555-4555-8555-555555555567';
  absent_path text := 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555565/VISUALIZATIONS/keep.jpg';
  late_path text := 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555566/VISUALIZATIONS/keep.jpg';
  retry_path text := 'c3333333-3333-4333-8333-333333333333/projects/c5555555-5555-4555-8555-555555555567/VISUALIZATIONS/keep.jpg';
  foreign_keep text := 'c4444444-4444-4444-8444-444444444444/projects/c9999999-9999-4999-8999-999999999999/VISUALIZATIONS/foreign-keep.jpg';
  listed_foreign text := 'c4444444-4444-4444-8444-444444444444/projects/c5555555-5555-4555-8555-555555555553/COVER/foreign';
  job uuid;
  seen text;
  items integer;
  archives integer;
  notices integer;
  claimed integer;
  v_item uuid;
  v_bucket text;
  v_path text;
  v_token uuid;
  again_item uuid;
  rec record;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin::text, true);
  SELECT count(*) INTO notices FROM public.telegram_dispatch_log;

  SELECT b.job_id, b.status, b.item_count INTO job, seen, items
  FROM public.begin_project_deletion(NULL, absent_project) b;
  IF seen IS DISTINCT FROM 'archive_preparing' OR items IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'absent_cleanup_did_not_start';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = job
      AND (source_object_path LIKE '%missing?%' OR source_object_path LIKE '%..%' OR source_object_path = foreign_keep)
  ) THEN
    RAISE EXCEPTION 'absent_cleanup_kept_rejected_key';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing', error_code = 'source_missing'
  WHERE job_id = job;
  IF NOT EXISTS (
    SELECT 1 FROM public.project_deletion_job_items
    WHERE job_id = job AND status = 'source_missing' AND source_absent IS TRUE
      AND source_object_path = absent_path AND source_bucket = 'project-files'
  ) THEN
    RAISE EXCEPTION 'absent_cleanup_lost_fact';
  END IF;
  IF public.project_deletion_finish_archive(job) IS DISTINCT FROM 'ready_for_database_delete'
     OR public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'absent_cleanup_did_not_commit';
  END IF;
  claimed := 0;
  FOR rec IN SELECT * FROM public.project_deletion_cleanup_batch(job, 10)
  LOOP
    claimed := claimed + 1;
    v_item := rec.item_id;
    v_bucket := rec.source_bucket;
    v_path := rec.source_object_path;
    v_token := rec.claim_token;
  END LOOP;
  IF claimed IS DISTINCT FROM 1
     OR v_bucket IS DISTINCT FROM 'project-files'
     OR v_path IS DISTINCT FROM absent_path THEN
    RAISE EXCEPTION 'absent_cleanup_returned_wrong_key';
  END IF;
  DELETE FROM storage.objects WHERE bucket_id = v_bucket AND name = v_path;
  PERFORM public.project_deletion_mark_item_cleaned(v_item, v_token);
  IF public.project_deletion_finish_cleanup(job) IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'absent_cleanup_did_not_finish';
  END IF;
  SELECT count(*) INTO archives
  FROM public.deletion_archives
  WHERE operation_key = 'admin:PROJECT:' || absent_project::text;
  IF archives IS DISTINCT FROM 1
     OR EXISTS (SELECT 1 FROM public.projects WHERE id = absent_project)
     OR EXISTS (SELECT 1 FROM public.files WHERE project_id = absent_project)
     OR EXISTS (
       SELECT 1 FROM public.project_deletion_job_items
       WHERE job_id = job AND (status IS DISTINCT FROM 'cleaned' OR source_absent IS NOT TRUE)
     )
     OR EXISTS (
       SELECT 1 FROM storage.objects
       WHERE bucket_id = 'deletion-archive' AND name LIKE 'jobs/' || job::text || '/%'
     )
     OR EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'project-files' AND name = absent_path)
     OR (SELECT count(*) FROM storage.objects WHERE bucket_id = 'project-files' AND name = foreign_keep) IS DISTINCT FROM 1
     OR (SELECT count(*) FROM storage.objects WHERE name = listed_foreign) IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.telegram_dispatch_log) IS DISTINCT FROM notices THEN
    RAISE EXCEPTION 'absent_cleanup_effects';
  END IF;

  SELECT b.job_id, b.item_count INTO job, items
  FROM public.begin_project_deletion(NULL, late_project) b;
  IF items IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'late_cleanup_did_not_start';
  END IF;
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing', error_code = 'source_missing'
  WHERE job_id = job AND source_object_path = late_path;
  IF public.project_deletion_finish_archive(job) IS DISTINCT FROM 'ready_for_database_delete'
     OR public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'late_cleanup_did_not_commit';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'project-files' AND name = late_path) THEN
    RAISE EXCEPTION 'late_object_existed_at_commit';
  END IF;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('project-files', late_path);
  claimed := 0;
  FOR rec IN SELECT * FROM public.project_deletion_cleanup_batch(job, 10)
  LOOP
    claimed := claimed + 1;
    v_item := rec.item_id;
    v_bucket := rec.source_bucket;
    v_path := rec.source_object_path;
    v_token := rec.claim_token;
  END LOOP;
  IF claimed IS DISTINCT FROM 1
     OR v_bucket IS DISTINCT FROM 'project-files'
     OR v_path IS DISTINCT FROM late_path
     OR v_path = foreign_keep THEN
    RAISE EXCEPTION 'late_cleanup_returned_wrong_key';
  END IF;
  DELETE FROM storage.objects WHERE bucket_id = v_bucket AND name = v_path;
  PERFORM public.project_deletion_mark_item_cleaned(v_item, v_token);
  IF public.project_deletion_finish_cleanup(job) IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'late_cleanup_did_not_finish';
  END IF;
  SELECT count(*) INTO archives
  FROM public.deletion_archives
  WHERE operation_key = 'admin:PROJECT:' || late_project::text;
  IF archives IS DISTINCT FROM 1
     OR EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'project-files' AND name = late_path)
     OR EXISTS (
       SELECT 1 FROM storage.objects
       WHERE bucket_id = 'deletion-archive' AND name LIKE 'jobs/' || job::text || '/%'
     )
     OR (SELECT count(*) FROM storage.objects WHERE bucket_id = 'project-files' AND name = foreign_keep) IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.telegram_dispatch_log) IS DISTINCT FROM notices THEN
    RAISE EXCEPTION 'late_cleanup_effects';
  END IF;

  SELECT b.job_id INTO job FROM public.begin_project_deletion(NULL, retry_project) b;
  UPDATE public.project_deletion_job_items
  SET status = 'source_missing', error_code = 'source_missing'
  WHERE job_id = job AND source_object_path = retry_path;
  IF public.project_deletion_finish_archive(job) IS DISTINCT FROM 'ready_for_database_delete'
     OR public.commit_project_deletion(job) IS DISTINCT FROM 'storage_cleanup_pending' THEN
    RAISE EXCEPTION 'retry_cleanup_did_not_commit';
  END IF;
  SELECT count(*) INTO archives
  FROM public.deletion_archives
  WHERE operation_key = 'admin:PROJECT:' || retry_project::text;
  IF archives IS DISTINCT FROM 1 OR EXISTS (SELECT 1 FROM public.projects WHERE id = retry_project) THEN
    RAISE EXCEPTION 'retry_cleanup_commit_effects';
  END IF;
  claimed := 0;
  FOR rec IN SELECT * FROM public.project_deletion_cleanup_batch(job, 10)
  LOOP
    claimed := claimed + 1;
    v_item := rec.item_id;
    v_bucket := rec.source_bucket;
    v_path := rec.source_object_path;
    v_token := rec.claim_token;
  END LOOP;
  IF claimed IS DISTINCT FROM 1
     OR v_path IS DISTINCT FROM retry_path
     OR v_bucket IS DISTINCT FROM 'project-files' THEN
    RAISE EXCEPTION 'retry_cleanup_returned_wrong_key';
  END IF;
  PERFORM public.project_deletion_mark_item_cleanup_failed(v_item, v_token, 'storage_unavailable');
  IF public.project_deletion_finish_cleanup(job) IS DISTINCT FROM 'storage_cleanup_failed_retryable' THEN
    RAISE EXCEPTION 'retry_cleanup_did_not_stay_open';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = retry_project)
     OR (SELECT count(*) FROM public.deletion_archives WHERE operation_key = 'admin:PROJECT:' || retry_project::text) IS DISTINCT FROM 1
     OR NOT EXISTS (
       SELECT 1 FROM public.project_deletion_job_items
       WHERE id = v_item AND job_id = job AND status = 'cleanup_failed'
         AND error_code = 'storage_unavailable' AND source_absent IS TRUE
         AND source_object_path = retry_path
     )
     OR (SELECT count(*) FROM public.telegram_dispatch_log) IS DISTINCT FROM notices THEN
    RAISE EXCEPTION 'retry_cleanup_failure_effects';
  END IF;
  claimed := 0;
  again_item := NULL;
  FOR rec IN SELECT * FROM public.project_deletion_cleanup_batch(job, 10)
  LOOP
    claimed := claimed + 1;
    again_item := rec.item_id;
    v_token := rec.claim_token;
    v_path := rec.source_object_path;
  END LOOP;
  IF claimed IS DISTINCT FROM 1 OR again_item IS DISTINCT FROM v_item OR v_path IS DISTINCT FROM retry_path THEN
    RAISE EXCEPTION 'retry_cleanup_changed_item';
  END IF;
  PERFORM public.project_deletion_mark_item_cleaned(again_item, v_token);
  IF public.project_deletion_finish_cleanup(job) IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'retry_cleanup_did_not_finish';
  END IF;
  IF (SELECT count(*) FROM public.deletion_archives WHERE operation_key = 'admin:PROJECT:' || retry_project::text) IS DISTINCT FROM 1
     OR (SELECT count(*) FROM public.telegram_dispatch_log) IS DISTINCT FROM notices
     OR EXISTS (SELECT 1 FROM public.projects WHERE id = retry_project)
     OR NOT EXISTS (
       SELECT 1 FROM public.project_deletion_job_items
       WHERE id = v_item AND status = 'cleaned' AND source_absent IS TRUE AND error_code IS NULL
     )
     OR EXISTS (
       SELECT 1 FROM storage.objects
       WHERE bucket_id = 'deletion-archive' AND name LIKE 'jobs/' || job::text || '/%'
     )
     OR (SELECT count(*) FROM storage.objects WHERE bucket_id = 'project-files' AND name = foreign_keep) IS DISTINCT FROM 1
     OR (SELECT count(*) FROM storage.objects WHERE name = listed_foreign) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'retry_cleanup_effects';
  END IF;
END $$;

ROLLBACK;
