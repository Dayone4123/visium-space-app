-- Archive destination guard. Synthetic rows, then ROLLBACK.
-- A source-bucket object at the archive path is not an archive copy.

BEGIN;

INSERT INTO public.profiles (id, role) VALUES
  ('b1111111-1111-4111-8111-111111111111', 'ADMIN');

INSERT INTO public.projects (id, name, designer_id) VALUES
  ('b5555555-5555-4555-8555-555555555551', 'SYNTHETIC', 'b1111111-1111-4111-8111-111111111111'),
  ('b5555555-5555-4555-8555-555555555552', 'SYNTHETIC', 'b1111111-1111-4111-8111-111111111111'),
  ('b5555555-5555-4555-8555-555555555553', 'SYNTHETIC', 'b1111111-1111-4111-8111-111111111111'),
  ('b5555555-5555-4555-8555-555555555554', 'SYNTHETIC', 'b1111111-1111-4111-8111-111111111111');

DO $$
DECLARE
  admin uuid := 'b1111111-1111-4111-8111-111111111111';
  same_job uuid := 'b6666666-6666-4666-8666-666666666661';
  partial_job uuid := 'b6666666-6666-4666-8666-666666666662';
  cleanup_job uuid := 'b6666666-6666-4666-8666-666666666663';
  old_job uuid := 'b6666666-6666-4666-8666-666666666664';
  same_a uuid := 'b7777777-7777-4777-8777-777777777771';
  same_b uuid := 'b7777777-7777-4777-8777-777777777772';
  partial_a uuid := 'b7777777-7777-4777-8777-777777777773';
  partial_b uuid := 'b7777777-7777-4777-8777-777777777774';
  cleanup_a uuid := 'b7777777-7777-4777-8777-777777777775';
  cleanup_b uuid := 'b7777777-7777-4777-8777-777777777776';
  old_a uuid := 'b7777777-7777-4777-8777-777777777777';
  old_b uuid := 'b7777777-7777-4777-8777-777777777778';
  old_archive uuid := 'b8888888-8888-4888-8888-888888888881';
  cleanup_archive uuid := 'b8888888-8888-4888-8888-888888888882';
  seen text;
  stamp timestamptz;
  projects_before integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin::text, true);

  INSERT INTO public.project_deletion_jobs (
    id, project_id, operation_key, initiator_admin_id, status
  ) VALUES (
    same_job, 'b5555555-5555-4555-8555-555555555551', 'guard-same', admin, 'archive_preparing'
  );
  INSERT INTO public.project_deletion_job_items (
    id, job_id, source_bucket, source_object_path, archive_object_path, status
  ) VALUES
    (same_a, same_job, 'project-files', 'synthetic/source-a', 'jobs/' || same_job::text || '/' || same_a::text, 'copied'),
    (same_b, same_job, 'chat-attachments', 'synthetic/source-b', 'jobs/' || same_job::text || '/' || same_b::text, 'copied');
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('project-files', 'jobs/' || same_job::text || '/' || same_a::text),
    ('chat-attachments', 'jobs/' || same_job::text || '/' || same_b::text);

  IF public.project_deletion_archive_destination_ok(same_job) IS DISTINCT FROM 'archive_incomplete' THEN
    RAISE EXCEPTION 'same_bucket_counted';
  END IF;
  IF public.project_deletion_finish_archive(same_job) IS DISTINCT FROM 'failed_manual_review' THEN
    RAISE EXCEPTION 'same_bucket_archive_advanced';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = 'b5555555-5555-4555-8555-555555555551') IS NOT TRUE THEN
    RAISE EXCEPTION 'same_bucket_deleted_project';
  END IF;

  INSERT INTO public.project_deletion_jobs (
    id, project_id, operation_key, initiator_admin_id, status
  ) VALUES (
    partial_job, 'b5555555-5555-4555-8555-555555555552', 'guard-partial', admin, 'ready_for_database_delete'
  );
  INSERT INTO public.project_deletion_job_items (
    id, job_id, source_bucket, source_object_path, archive_object_path, status
  ) VALUES
    (partial_a, partial_job, 'project-files', 'synthetic/partial-a', 'jobs/' || partial_job::text || '/' || partial_a::text, 'copied'),
    (partial_b, partial_job, 'chat-attachments', 'synthetic/partial-b', 'jobs/' || partial_job::text || '/' || partial_b::text, 'copied');
  INSERT INTO storage.objects (bucket_id, name) VALUES
    ('deletion-archive', 'jobs/' || partial_job::text || '/' || partial_a::text);
  SELECT count(*) INTO projects_before FROM public.projects;
  IF public.commit_project_deletion(partial_job) IS DISTINCT FROM 'failed_manual_review' THEN
    RAISE EXCEPTION 'partial_commit_allowed';
  END IF;
  IF (SELECT count(*) FROM public.projects) IS DISTINCT FROM projects_before
     OR EXISTS (SELECT 1 FROM public.deletion_archives WHERE operation_key = 'guard-partial') THEN
    RAISE EXCEPTION 'partial_commit_wrote';
  END IF;

  INSERT INTO public.deletion_archives (
    id, kind, target_project_id, operation_key, status, snapshot
  ) VALUES (
    cleanup_archive, 'admin_project', 'b5555555-5555-4555-8555-555555555553', 'guard-cleanup', 'ARCHIVED', '{}'::jsonb
  );
  INSERT INTO public.project_deletion_jobs (
    id, project_id, operation_key, initiator_admin_id, status, archive_id
  ) VALUES (
    cleanup_job, 'b5555555-5555-4555-8555-555555555553', 'guard-cleanup-job', admin, 'storage_cleanup_pending', cleanup_archive
  );
  INSERT INTO public.project_deletion_job_items (
    id, job_id, source_bucket, source_object_path, archive_object_path, status
  ) VALUES
    (cleanup_a, cleanup_job, 'project-files', 'synthetic/cleanup-a', 'jobs/' || cleanup_job::text || '/' || cleanup_a::text, 'cleaned'),
    (cleanup_b, cleanup_job, 'chat-attachments', 'synthetic/cleanup-b', 'jobs/' || cleanup_job::text || '/' || cleanup_b::text, 'cleaned');
  IF public.project_deletion_finish_cleanup(cleanup_job) IS DISTINCT FROM 'failed_manual_review' THEN
    RAISE EXCEPTION 'cleanup_without_destination';
  END IF;
  SELECT status INTO seen FROM public.project_deletion_jobs WHERE id = cleanup_job;
  IF seen IS DISTINCT FROM 'failed_manual_review'
     OR (SELECT status FROM public.deletion_archives WHERE id = cleanup_archive) IS DISTINCT FROM 'ARCHIVED' THEN
    RAISE EXCEPTION 'cleanup_marked_completed';
  END IF;

  INSERT INTO public.deletion_archives (
    id, kind, target_project_id, operation_key, status, snapshot
  ) VALUES (
    old_archive, 'admin_project', 'b5555555-5555-4555-8555-555555555554', 'guard-old', 'COMPLETED', '{}'::jsonb
  );
  INSERT INTO public.project_deletion_jobs (
    id, project_id, operation_key, initiator_admin_id, status, archive_id, completed_at
  ) VALUES (
    old_job, 'b5555555-5555-4555-8555-555555555554', 'guard-old-job', admin, 'completed', old_archive, now()
  );
  INSERT INTO public.project_deletion_job_items (
    id, job_id, source_bucket, source_object_path, archive_object_path, status
  ) VALUES
    (old_a, old_job, 'project-files', 'synthetic/old-a', 'jobs/' || old_job::text || '/' || old_a::text, 'cleaned'),
    (old_b, old_job, 'chat-attachments', 'synthetic/old-b', 'jobs/' || old_job::text || '/' || old_b::text, 'cleaned');
  SELECT updated_at INTO stamp FROM public.project_deletion_jobs WHERE id = old_job;
  IF public.project_deletion_finish_cleanup(old_job) IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'old_completed_replay';
  END IF;
  IF (SELECT updated_at FROM public.project_deletion_jobs WHERE id = old_job) IS DISTINCT FROM stamp
     OR (SELECT status FROM public.deletion_archives WHERE id = old_archive) IS DISTINCT FROM 'COMPLETED'
     OR (SELECT count(*) FROM public.project_deletion_job_items WHERE job_id = old_job AND status = 'cleaned') IS DISTINCT FROM 2
     OR (SELECT count(*) FROM public.deletion_archives WHERE operation_key = 'guard-old') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'old_job_rewritten';
  END IF;
END;
$$;

ROLLBACK;
