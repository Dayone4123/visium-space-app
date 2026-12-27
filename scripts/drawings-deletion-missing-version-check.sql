-- Synthetic fixtures only; one rollback transaction. Used with the two 20261014 migrations before publication.
BEGIN;

SET LOCAL request.jwt.claim.role='service_role';
INSERT INTO auth.users(id) VALUES('d1400000-0000-4000-8000-000000000001'),('d1400000-0000-4000-8000-000000000002'),('d1400000-0000-4000-8000-000000000003');
INSERT INTO public.profiles(id,name,role) VALUES
 ('d1400000-0000-4000-8000-000000000001','TEST RELEASE ADMIN','ADMIN'),
 ('d1400000-0000-4000-8000-000000000002','TEST RELEASE DESIGNER','DESIGNER'),
 ('d1400000-0000-4000-8000-000000000003','TEST RELEASE CLIENT','CLIENT')
 ON CONFLICT(id) DO UPDATE SET role=excluded.role,name=excluded.name;
INSERT INTO auth.sessions(id,user_id) VALUES
 ('d1400000-0000-4000-8000-000000000011','d1400000-0000-4000-8000-000000000001'),
 ('d1400000-0000-4000-8000-000000000012','d1400000-0000-4000-8000-000000000002'),
 ('d1400000-0000-4000-8000-000000000013','d1400000-0000-4000-8000-000000000003');
SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"d1400000-0000-4000-8000-000000000012"}',true);
SET LOCAL request.jwt.claim.role='authenticated';
SELECT set_config('request.headers','{"x-client-info":"vizium-protocol/2"}',true);
INSERT INTO public.projects(id,name,designer_id,client_id) VALUES
 ('d1400000-0000-4000-8000-000000000021','ТЕСТ — пустой проект удаления','d1400000-0000-4000-8000-000000000002','d1400000-0000-4000-8000-000000000003'),
 ('d1400000-0000-4000-8000-000000000022','ТЕСТ — организация чертежей','d1400000-0000-4000-8000-000000000002','d1400000-0000-4000-8000-000000000003'),
 ('d1400000-0000-4000-8000-000000000023','ТЕСТ — удаление по заявке','d1400000-0000-4000-8000-000000000002','d1400000-0000-4000-8000-000000000003');
INSERT INTO public.deletion_requests(id,user_id,requester_id,request_kind,target_project_id,status,reason)
VALUES('d1400000-0000-4000-8000-000000000051','d1400000-0000-4000-8000-000000000003','d1400000-0000-4000-8000-000000000002','designer_project','d1400000-0000-4000-8000-000000000023','pending','ТЕСТ — проверка выпуска');

INSERT INTO public.files(id,project_id,name,url,type,tab_id,uploader_id,approval_status,version)
VALUES('d1400000-0000-4000-8000-000000000031','d1400000-0000-4000-8000-000000000022','ТЕСТ — пути прежней версии','','pdf','DRAWINGS','d1400000-0000-4000-8000-000000000002','pending',1);
INSERT INTO public.file_versions(file_id,sequence_no,origin,name,url,type,uploader_id,validation_status,storage_path,thumbnail_storage_path)
VALUES('d1400000-0000-4000-8000-000000000031',2,'UPLOADED','ТЕСТ — прежнее содержимое','','image','d1400000-0000-4000-8000-000000000002','LEGACY',
'd1400000-0000-4000-8000-000000000002/projects/d1400000-0000-4000-8000-000000000022/DRAWINGS/previous.jpg',
'd1400000-0000-4000-8000-000000000002/projects/d1400000-0000-4000-8000-000000000022/DRAWINGS/thumbs/previous.webp');
SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"d1400000-0000-4000-8000-000000000011"}',true);
DO $$ DECLARE j uuid; item record; n integer; BEGIN
 SELECT job_id INTO j FROM public.begin_project_deletion(NULL,'d1400000-0000-4000-8000-000000000022');
 IF (SELECT count(*) FROM public.project_deletion_job_items WHERE job_id=j)<>2 THEN RAISE EXCEPTION 'previous_version_paths_not_collected'; END IF;
 IF public.project_deletion_archive_destination_ok(j)='ok' THEN RAISE EXCEPTION 'uncopied_archive_allowed'; END IF;
 FOR item IN SELECT * FROM public.project_deletion_copy_batch(j,10) LOOP
  IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id=item.source_bucket AND name=item.source_object_path) THEN RAISE EXCEPTION 'fixture_source_unexpectedly_exists'; END IF;
  PERFORM public.project_deletion_mark_item_source_missing(item.item_id,item.claim_token);
 END LOOP;
 IF public.project_deletion_finish_archive(j)<>'ready_for_database_delete' THEN RAISE EXCEPTION 'missing_source_finish_failed'; END IF;
 PERFORM public.commit_project_deletion(j);
 IF (SELECT (snapshot->'counts'->>'source_missing_count')::integer FROM public.deletion_archives WHERE operation_key='admin:PROJECT:d1400000-0000-4000-8000-000000000022')<>2 THEN RAISE EXCEPTION 'missing_count_not_preserved'; END IF;
 FOR item IN SELECT * FROM public.project_deletion_cleanup_batch(j,10) LOOP
  PERFORM public.project_deletion_mark_item_cleaned(item.item_id,item.claim_token);
 END LOOP;
 IF public.project_deletion_finish_cleanup(j)<>'completed' THEN RAISE EXCEPTION 'missing_cleanup_failed'; END IF;
END $$;
ROLLBACK;
