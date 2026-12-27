-- Synthetic registry objects only; caller BEGIN/ROLLBACK, no real uploads/messages.
DO $$ DECLARE d uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); o uuid:=gen_random_uuid();
 ds uuid:=gen_random_uuid(); cs uuid:=gen_random_uuid(); os uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); f uuid:=gen_random_uuid(); v uuid; v2 uuid:=gen_random_uuid(); v3 uuid:=gen_random_uuid(); path text; base text;
BEGIN
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 INSERT INTO auth.users(id,email,email_confirmed_at) VALUES(d,d||'@example.invalid',now()),(c,c||'@example.invalid',now()),(o,o||'@example.invalid',now());
 INSERT INTO public.profiles(id,email,name,role) VALUES(d,d||'@example.invalid','Measurement fixture designer','DESIGNER'),(c,c||'@example.invalid','Measurement fixture client','CLIENT'),(o,o||'@example.invalid','Measurement fixture outsider','CLIENT');
 INSERT INTO auth.sessions(id,user_id) VALUES(ds,d),(cs,c),(os,o);
 PERFORM set_config('request.headers','{"x-client-info":"vizium-protocol/2"}',true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 INSERT INTO public.projects(id,name,designer_id,client_id,client_email) VALUES(p,'Measurement view-only fixture',d,c,c||'@example.invalid');
 base:=c||'/projects/'||p||'/MEASUREMENTS/'; path:=base||'checked.pdf';
 INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('project-files',path,'{"size":1000,"mimetype":"application/pdf"}');
 UPDATE public.storage_object_validations SET uploaded_by=d,status='FORMAT_VERIFIED',sha256=repeat('a',64),byte_size=1000 WHERE bucket_id='project-files' AND object_name=path;
 INSERT INTO public.files(id,project_id,name,url,type,tab_id,uploader_id,upload_date,storage_path,size,content_sha256,content_validation_status)
 VALUES(f,p,'Measurement fixture.pdf','','pdf','MEASUREMENTS',d,now(),path,1000,repeat('a',64),'FORMAT_VERIFIED');
 SELECT current_version_id INTO v FROM public.files WHERE id=f;
 IF NOT EXISTS(SELECT 1 FROM public.file_versions WHERE id=v AND client_visible_at IS NOT NULL AND review_state='DRAFT') OR (SELECT review_version_id FROM public.files WHERE id=f) IS DISTINCT FROM v THEN RAISE EXCEPTION 'checked_measurement_not_published'; END IF;
 IF EXISTS(SELECT 1 FROM public.activity_logs WHERE project_id=p AND action IN('FILE_APPROVED','FILE_VERSION_SUBMITTED')) THEN RAISE EXCEPTION 'fake_approval'; END IF;
 PERFORM set_config('role','authenticated',true);
 BEGIN PERFORM public.submit_file_version_for_review(v); RAISE EXCEPTION 'measurement_submit_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('role','none',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','session_id',cs)::text,true);
 PERFORM set_config('role','authenticated',true);
 IF NOT EXISTS(SELECT 1 FROM public.files WHERE id=f) OR NOT EXISTS(SELECT 1 FROM public.file_versions WHERE id=v) THEN RAISE EXCEPTION 'client_cannot_see_measurement'; END IF;
 PERFORM public.record_file_open(f,v); PERFORM public.record_client_material_event(f,v,'PDF_PAGE_SHOWN',1,2); PERFORM public.record_client_material_event(f,v,'FILE_DOWNLOAD_REQUESTED');
 BEGIN PERFORM public.record_client_material_event(f,v,'FILE_ACKNOWLEDGED'); RAISE EXCEPTION 'measurement_ack_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.record_file_version_decision(v,'approved',NULL); RAISE EXCEPTION 'measurement_decision_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.create_file_remark(v,'Fictional remark'); RAISE EXCEPTION 'measurement_remark_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.file_comments(file_id,file_version_id,author_id,body) VALUES(f,v,c,'Fictional comment'); RAISE EXCEPTION 'measurement_comment_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM public.get_required_actions(p) WHERE tab_id='MEASUREMENTS') THEN RAISE EXCEPTION 'measurement_requires_approval'; END IF;
 PERFORM set_config('role','none',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 INSERT INTO public.file_versions(id,file_id,sequence_no,name,type,storage_path,size,uploader_id,validation_status)
 VALUES(v2,f,2,'Unfinished measurement.pdf','pdf',base||'pending.pdf',1000,d,'PENDING');
 IF (SELECT review_version_id FROM public.files WHERE id=f) IS DISTINCT FROM v THEN RAISE EXCEPTION 'unfinished_version_hid_published'; END IF;
 path:=base||'third.pdf';
 INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('project-files',path,'{"size":1000,"mimetype":"application/pdf"}');
 UPDATE public.storage_object_validations SET uploaded_by=d,status='FORMAT_VERIFIED',sha256=repeat('b',64),byte_size=1000 WHERE bucket_id='project-files' AND object_name=path;
 INSERT INTO public.file_versions(id,file_id,sequence_no,name,type,storage_path,size,uploader_id,validation_status,content_sha256)
 VALUES(v3,f,3,'Updated measurement.pdf','pdf',path,1000,d,'FORMAT_VERIFIED',repeat('b',64));
 IF (SELECT review_version_id FROM public.files WHERE id=f) IS DISTINCT FROM v3 OR NOT EXISTS(SELECT 1 FROM public.file_versions WHERE id=v) THEN RAISE EXCEPTION 'latest_or_history_wrong'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','session_id',cs)::text,true);
 PERFORM set_config('role','authenticated',true);
 IF EXISTS(SELECT 1 FROM public.file_versions WHERE id=v2) OR NOT EXISTS(SELECT 1 FROM public.file_versions WHERE id=v3) THEN RAISE EXCEPTION 'client_version_visibility_wrong'; END IF;
 PERFORM set_config('role','none',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated','session_id',os)::text,true);
 PERFORM set_config('role','authenticated',true);
 IF EXISTS(SELECT 1 FROM public.files WHERE id=f) THEN RAISE EXCEPTION 'outsider_sees_measurement'; END IF;
 BEGIN PERFORM public.record_file_open(f,v3); RAISE EXCEPTION 'outsider_opens_measurement'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('role','none',true);
 RAISE NOTICE 'PASS checked measurement auto-publication without approval, current client reads/pages/download request; submit/decision/remark/comment/ack denied, no required review, pending hidden without hiding prior version, latest checked version selected, history retained, outsider denied; ROLLBACK';
END $$;
