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
SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2","session_id":"d1400000-0000-4000-8000-000000000011"}',true);
DO $$ DECLARE j uuid; s text;
BEGIN
 SELECT job_id INTO j FROM public.begin_project_deletion(NULL,'d1400000-0000-4000-8000-000000000021');
 UPDATE public.project_deletion_jobs SET status='failed_manual_review',error_code='archive_copy_failed' WHERE id=j;
 IF (SELECT job_id FROM public.begin_project_deletion(NULL,'d1400000-0000-4000-8000-000000000021'))<>j THEN RAISE EXCEPTION 'resume_job_changed'; END IF;
 s:=public.project_deletion_finish_archive(j);
 IF s<>'ready_for_database_delete' THEN RAISE EXCEPTION 'empty_archive_failed: %',s; END IF;
 s:=public.commit_project_deletion(j);
 IF s<>'storage_cleanup_pending' THEN RAISE EXCEPTION 'empty_commit_failed'; END IF;
 s:=public.project_deletion_finish_cleanup(j);
 IF s<>'completed' THEN RAISE EXCEPTION 'empty_cleanup_failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.projects WHERE id='d1400000-0000-4000-8000-000000000021') THEN RAISE EXCEPTION 'test_project_not_deleted'; END IF;
 IF (SELECT count(*) FROM public.deletion_archives WHERE operation_key='admin:PROJECT:d1400000-0000-4000-8000-000000000021')<>1 THEN RAISE EXCEPTION 'archive_count'; END IF;
 IF public.commit_project_deletion(j)<>'completed' THEN RAISE EXCEPTION 'retry_failed'; END IF;
 IF (SELECT job_id FROM public.begin_project_deletion(NULL,'d1400000-0000-4000-8000-000000000021'))<>j THEN RAISE EXCEPTION 'duplicate_job'; END IF;
END $$;
DO $$ DECLARE j uuid; s text;
BEGIN
 SELECT job_id INTO j FROM public.begin_project_deletion('d1400000-0000-4000-8000-000000000051',NULL);
 UPDATE public.project_deletion_jobs SET status='failed_manual_review',error_code='archive_copy_failed' WHERE id=j;
 IF (SELECT job_id FROM public.begin_project_deletion('d1400000-0000-4000-8000-000000000051',NULL))<>j THEN RAISE EXCEPTION 'request_resume_changed'; END IF;
 s:=public.project_deletion_finish_archive(j);
 IF (SELECT status FROM public.deletion_requests WHERE id='d1400000-0000-4000-8000-000000000051')<>'pending' THEN RAISE EXCEPTION 'request_prematurely_approved'; END IF;
 PERFORM public.commit_project_deletion(j);
 IF (SELECT status FROM public.deletion_requests WHERE id='d1400000-0000-4000-8000-000000000051')<>'approved' THEN RAISE EXCEPTION 'request_not_approved'; END IF;
 IF public.project_deletion_finish_cleanup(j)<>'completed' THEN RAISE EXCEPTION 'request_not_completed'; END IF;
 IF (SELECT job_id FROM public.begin_project_deletion('d1400000-0000-4000-8000-000000000051',NULL))<>j THEN RAISE EXCEPTION 'duplicate_request_job'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1","session_id":"d1400000-0000-4000-8000-000000000011"}',true);
DO $$ BEGIN
 BEGIN PERFORM public.begin_project_deletion(NULL,'d1400000-0000-4000-8000-000000000022'); RAISE EXCEPTION 'MFA_not_enforced'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1","session_id":"d1400000-0000-4000-8000-000000000013"}',true);
DO $$ BEGIN
 BEGIN PERFORM public.begin_project_deletion(NULL,'d1400000-0000-4000-8000-000000000022'); RAISE EXCEPTION 'client_delete_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.add_project_drawing_type('d1400000-0000-4000-8000-000000000022','Недопустимый тип клиента'); RAISE EXCEPTION 'client_type_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"d1400000-0000-4000-8000-000000000012"}',true);
INSERT INTO public.project_questionnaires(project_id,mode,answers,current_step,is_completed)
VALUES('d1400000-0000-4000-8000-000000000022','default','{"_selected_rooms":[{"id":"test-room-one","type":"bedroom","label":"Тест 1"},{"id":"test-room-two","type":"living_room","label":"Тест 2"}]}',0,false);
INSERT INTO public.files(id,project_id,name,url,type,tab_id,uploader_id,storage_path,approval_status,version)
VALUES('d1400000-0000-4000-8000-000000000031','d1400000-0000-4000-8000-000000000022','ТЕСТ — старый чертёж.pdf','','pdf','DRAWINGS','d1400000-0000-4000-8000-000000000002',NULL,'pending',1);
CREATE TEMP TABLE fixture_original_file AS SELECT to_jsonb(f) value FROM public.files f WHERE id='d1400000-0000-4000-8000-000000000031';
CREATE TEMP TABLE fixture_original_versions AS SELECT to_jsonb(v) value FROM public.file_versions v WHERE file_id='d1400000-0000-4000-8000-000000000031';
DO $$ DECLARE t uuid; BEGIN
 t:=public.add_project_drawing_type('d1400000-0000-4000-8000-000000000022','Тестовый план');
 IF public.add_project_drawing_type('d1400000-0000-4000-8000-000000000022','Тестовый план')<>t THEN RAISE EXCEPTION 'custom_type_not_idempotent'; END IF;
 PERFORM public.classify_project_drawing('d1400000-0000-4000-8000-000000000031','elevations',ARRAY['test-room-one','test-room-two']);
 IF (SELECT cardinality(room_ids) FROM public.drawing_classifications WHERE file_id='d1400000-0000-4000-8000-000000000031')<>2 THEN RAISE EXCEPTION 'multiroom_failed'; END IF;
 IF (SELECT to_jsonb(f) FROM public.files f WHERE id='d1400000-0000-4000-8000-000000000031')<>(SELECT value FROM fixture_original_file) THEN RAISE EXCEPTION 'classification_changed_file'; END IF;
 IF EXISTS((SELECT to_jsonb(v) FROM public.file_versions v WHERE file_id='d1400000-0000-4000-8000-000000000031') EXCEPT (SELECT value FROM fixture_original_versions)) THEN RAISE EXCEPTION 'classification_changed_versions'; END IF;
 BEGIN PERFORM public.classify_project_drawing('d1400000-0000-4000-8000-000000000031','elevations',ARRAY['foreign-room']); RAISE EXCEPTION 'foreign_room_accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.drawing_classifications WHERE file_id='d1400000-0000-4000-8000-000000000031')<>1 THEN RAISE EXCEPTION 'designer_read_failed'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1","session_id":"d1400000-0000-4000-8000-000000000013"}',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.drawing_classifications WHERE file_id='d1400000-0000-4000-8000-000000000031') THEN RAISE EXCEPTION 'draft_metadata_leak'; END IF;
 BEGIN PERFORM public.classify_project_drawing('d1400000-0000-4000-8000-000000000031','measurement',ARRAY[]::text[]); RAISE EXCEPTION 'client_classification_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

ROLLBACK;
