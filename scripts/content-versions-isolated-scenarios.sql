\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION public.test_assert(p_ok boolean,p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT COALESCE(p_ok,false) THEN RAISE EXCEPTION 'ASSERT_FAIL: %',p_message; END IF; END $$;
CREATE OR REPLACE FUNCTION public.test_expect_error(p_sql text,p_match text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF position(p_match in SQLERRM)>0 THEN RETURN; END IF;
    RAISE EXCEPTION 'ASSERT_WRONG_ERROR: expected %, got %',p_match,SQLERRM;
  END;
  RAISE EXCEPTION 'ASSERT_NO_ERROR: %',p_match;
END $$;
GRANT EXECUTE ON FUNCTION public.test_assert(boolean,text),public.test_expect_error(text,text) TO authenticated;

-- 1. Migration and immutable legacy snapshots.
SELECT public.test_assert((SELECT count(*)=3 FROM public.file_versions),'one baseline per existing file');
SELECT public.test_assert((SELECT bool_and(origin='MIGRATED_BASELINE' AND sequence_no=1) FROM public.file_versions),'baseline labels and sequence');
SELECT public.test_assert((SELECT bool_and(validation_status='LEGACY') FROM public.file_versions),'LEGACY remains independent');
SELECT public.test_assert((SELECT review_state='DRAFT' AND decision_status IS NULL FROM public.file_versions WHERE file_id='60000000-0000-4000-8000-000000000002'),'old pending kept without submission');
SELECT public.test_assert((SELECT count(*)=0 FROM public.app_notifications),'migration emitted no mass notifications');
SELECT public.test_assert((SELECT file_name='approved-old.pdf' AND storage_path LIKE '%approved-old.pdf' AND content_sha256=repeat('a',64) AND approval_status='approved' AND approval_version=1 FROM public.file_approval_events WHERE id='70000000-0000-4000-8000-000000000001'),'legacy approval snapshot unchanged');
SELECT public.test_assert((SELECT e.file_version_id=v.id AND e.content_sequence_no=1 FROM public.file_approval_events e JOIN public.file_versions v ON v.file_id=e.file_id WHERE e.id='70000000-0000-4000-8000-000000000001'),'provable legacy event linked to baseline');
SELECT id AS baseline_v1 FROM public.file_versions WHERE file_id='60000000-0000-4000-8000-000000000002' \gset

-- Verified objects used only by the isolated lifecycle.
INSERT INTO storage.objects(id,bucket_id,name,owner_id,metadata) VALUES
 ('80000000-0000-4000-8000-000000000002','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/v2.pdf','10000000-0000-4000-8000-000000000001','{"size":222}'),
 ('80000000-0000-4000-8000-000000000003','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/v3.pdf','10000000-0000-4000-8000-000000000001','{"size":333}');
INSERT INTO public.storage_object_validations(storage_object_id,bucket_id,object_name,uploaded_by,status,sha256,byte_size,validated_at) VALUES
 ('80000000-0000-4000-8000-000000000002','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/v2.pdf','10000000-0000-4000-8000-000000000001','FORMAT_VERIFIED',repeat('d',64),222,clock_timestamp()),
 ('80000000-0000-4000-8000-000000000003','project-files','users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/v3.pdf','10000000-0000-4000-8000-000000000001','FORMAT_VERIFIED',repeat('e',64),333,clock_timestamp());

-- Designer 1 creates a draft version.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
SELECT (public.register_file_version('60000000-0000-4000-8000-000000000002', :'baseline_v1',
 'users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/v2.pdf',NULL,'revision-v2.pdf','pdf',222)).id AS draft_v2 \gset
SELECT public.test_assert((SELECT count(*)=0 FROM public.files WHERE project_id='40000000-0000-4000-8000-000000000002'),'designer 1 cannot read project 2 files');
SELECT public.test_assert((SELECT count(*)=0 FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id='40000000-0000-4000-8000-000000000002'),'designer 1 cannot read project 2 versions');
SELECT public.test_expect_error(format('SELECT public.register_file_version(%L,%L,%L,NULL,%L,%L,%s)',
 '60000000-0000-4000-8000-000000000003',NULL,'x','x.pdf','pdf',1),'version_upload_forbidden');
RESET ROLE;

-- Client 1 cannot discover draft content through tables, Storage, comments or actions.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.test_assert((SELECT count(*)=0 FROM public.file_versions WHERE id=:'draft_v2'),'client sees no draft version');
SELECT public.test_assert((SELECT count(*)=0 FROM storage.objects WHERE name LIKE '%/v2.pdf'),'client sees no draft object');
SELECT public.test_expect_error(format('INSERT INTO public.file_comments(file_id,author_id,body,file_version_id) VALUES(%L,%L,%L,%L)',
 '60000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','draft probe',:'draft_v2'),'row-level security');
SELECT public.test_expect_error(format('SELECT public.create_file_remark(%L,%L,NULL)',:'draft_v2','draft probe'),'remark_forbidden');
SELECT public.test_assert((SELECT action_type='QUESTIONNAIRE' FROM public.get_next_required_action('40000000-0000-4000-8000-000000000001')),'draft and legacy pending do not become required review');
SELECT public.test_assert((SELECT count(*)=0 FROM public.files WHERE project_id='40000000-0000-4000-8000-000000000002'),'client 1 cannot read project 2');
RESET ROLE;

-- Client 2 and designer 2 cannot cross into project 1.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
SELECT public.test_assert((SELECT count(*)=0 FROM public.files WHERE project_id='40000000-0000-4000-8000-000000000001'),'client 2 cannot read project 1');
SELECT public.test_assert((SELECT count(*)=0 FROM public.app_notifications WHERE recipient_user_id='20000000-0000-4000-8000-000000000001'),'client 2 cannot read client 1 notifications');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',false);
SELECT public.test_assert((SELECT count(*)=0 FROM public.files WHERE project_id='40000000-0000-4000-8000-000000000001'),'designer 2 cannot read project 1');
RESET ROLE;

-- Submit v2; retry is idempotent and creates one activity event.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
SELECT public.submit_file_version_for_review(:'draft_v2');
SELECT public.submit_file_version_for_review(:'draft_v2');
RESET ROLE;
SELECT public.test_assert((SELECT count(*)=1 FROM public.activity_logs WHERE action='FILE_VERSION_SUBMITTED' AND details->>'contentVersionId'=:'draft_v2'),'submit retry has no duplicate activity');

-- Client sees submitted v2, creates a remark, and approval is blocked.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.test_assert((SELECT count(*)=1 FROM public.file_versions WHERE id=:'draft_v2'),'submitted version visible to assigned client');
SELECT public.test_assert((SELECT count(*)=1 FROM storage.objects WHERE name LIKE '%/v2.pdf'),'submitted object visible to assigned client');
SELECT (public.create_file_remark(:'draft_v2','Please adjust this option',NULL)).id AS remark_v2 \gset
SELECT public.test_expect_error(format('SELECT public.record_file_version_decision(%L,%L,NULL)',:'draft_v2','approved'),'open_remarks_block_approval');
SELECT public.test_assert((SELECT action_type='MATERIAL_REVIEW' FROM public.get_next_required_action('40000000-0000-4000-8000-000000000001')),'client main action is submitted material');
RESET ROLE;

-- Designer uploads v3 and completes the v2 remark against it.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
SELECT (public.register_file_version('60000000-0000-4000-8000-000000000002', :'draft_v2',
 'users/10000000-0000-4000-8000-000000000001/projects/40000000-0000-4000-8000-000000000001/VISUALIZATIONS/v3.pdf',NULL,'revision-v3.pdf','pdf',333)).id AS draft_v3 \gset
SELECT public.change_file_remark_status(:'remark_v2','DONE',:'draft_v3','Implemented in v3','90000000-0000-4000-8000-000000000001');
SELECT public.change_file_remark_status(:'remark_v2','DONE',:'draft_v3','retry','90000000-0000-4000-8000-000000000001');
SELECT public.test_assert((SELECT count(*)=1 FROM public.file_remark_events WHERE remark_id=:'remark_v2' AND event_type='DONE'),'remark status retry is idempotent');
SELECT public.submit_file_version_for_review(:'draft_v3');
SELECT public.test_assert((SELECT review_state='SUPERSEDED' FROM public.file_versions WHERE id=:'draft_v2'),'previous submitted version superseded');
SELECT public.test_assert((SELECT count(*)=1 FROM public.file_remarks WHERE id=:'remark_v2' AND file_version_id=:'draft_v2' AND status='DONE'),'old remark stays bound to v2');
RESET ROLE;

-- Stale v2 action fails and history remains readable.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.test_expect_error(format('SELECT public.record_file_version_decision(%L,%L,NULL)',:'draft_v2','approved'),'review_version_superseded');
SELECT public.test_assert((SELECT count(*)=1 FROM public.file_versions WHERE id=:'draft_v2'),'client retains published version history');
SELECT (public.create_file_remark(:'draft_v3','Current version note',NULL)).id AS remark_v3 \gset
SELECT public.test_expect_error(format('SELECT public.change_file_remark_status(%L,%L,NULL,NULL,NULL)',:'remark_v3','DONE'),'remark_complete_forbidden');
RESET ROLE;

-- Designer completes, client reopens, designer completes again; events are immutable to authenticated callers.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
SELECT public.change_file_remark_status(:'remark_v3','DONE',:'draft_v3',NULL,'90000000-0000-4000-8000-000000000002');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.change_file_remark_status(:'remark_v3','OPEN',NULL,'Still relevant','90000000-0000-4000-8000-000000000003');
SELECT public.change_file_remark_status(:'remark_v3','OPEN',NULL,'retry','90000000-0000-4000-8000-000000000003');
SELECT public.test_assert((SELECT count(*)=1 FROM public.file_remark_events WHERE request_id='90000000-0000-4000-8000-000000000003'),'reopen retry is idempotent');
SELECT public.test_expect_error(format('UPDATE public.file_remark_events SET note=%L WHERE remark_id=%L','tamper',:'remark_v3'),'permission denied');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
SELECT public.change_file_remark_status(:'remark_v3','DONE',:'draft_v3','resolved','90000000-0000-4000-8000-000000000004');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.record_file_version_decision(:'draft_v3','approved',NULL);
SELECT public.test_assert((SELECT decision_status='approved' AND review_state='DECIDED' AND content_sha256=repeat('e',64) FROM public.file_versions WHERE id=:'draft_v3'),'v3 decision bound to full content hash');
SELECT public.test_assert((SELECT file_version_id=:'draft_v3' AND content_sequence_no=3 AND content_sha256=repeat('e',64) AND file_name='revision-v3.pdf' FROM public.file_approval_events WHERE file_id='60000000-0000-4000-8000-000000000002' ORDER BY approval_version DESC LIMIT 1),'immutable approval ledger uses v3 snapshot');
SELECT public.test_expect_error(format('SELECT public.change_file_remark_status(%L,%L,NULL,NULL,%L)',:'remark_v3','OPEN','90000000-0000-4000-8000-000000000005'),'remark_reopen_requires_active_review');
RESET ROLE;

-- Opaque deep links: recipient + current authorization + idempotent event key.
INSERT INTO public.app_deep_links(recipient_user_id,event_type,entity_key,project_id,tab,file_id,file_version_id,focus) VALUES
 ('20000000-0000-4000-8000-000000000001','FILE_REVIEW','review-v3','40000000-0000-4000-8000-000000000001','VISUALIZATIONS','60000000-0000-4000-8000-000000000002',:'draft_v3','review')
ON CONFLICT(recipient_user_id,event_type,entity_key) DO NOTHING RETURNING id AS link_c1 \gset
INSERT INTO public.app_deep_links(recipient_user_id,event_type,entity_key,project_id,tab,file_id,file_version_id,focus) VALUES
 ('20000000-0000-4000-8000-000000000001','FILE_REVIEW','review-v3','40000000-0000-4000-8000-000000000001','VISUALIZATIONS','60000000-0000-4000-8000-000000000002',:'draft_v3','review')
ON CONFLICT(recipient_user_id,event_type,entity_key) DO NOTHING;
SELECT public.test_assert((SELECT count(*)=1 FROM public.app_deep_links WHERE recipient_user_id='20000000-0000-4000-8000-000000000001' AND entity_key='review-v3'),'deep-link enqueue idempotent');
INSERT INTO public.app_deep_links(id,recipient_user_id,event_type,entity_key,project_id,tab,focus) VALUES
 ('91000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','CHAT','other-project','40000000-0000-4000-8000-000000000002','CONTACT','chat');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.test_assert(public.resolve_own_app_deep_link(:'link_c1') IS NOT NULL,'recipient resolves own authorized target');
SELECT public.test_assert(public.resolve_own_app_deep_link('91000000-0000-4000-8000-000000000002') IS NULL,'identifier substitution cannot resolve another recipient target');
RESET ROLE;
UPDATE public.projects SET client_id=NULL WHERE id='40000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',false),set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',false);
SELECT public.test_assert(public.resolve_own_app_deep_link(:'link_c1') IS NULL,'removed participant loses deep-link access');
SELECT public.test_assert((SELECT count(*)=0 FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id='40000000-0000-4000-8000-000000000001'),'removed participant loses table access');
RESET ROLE;

-- Realtime publication coverage is a prerequisite; actual websocket is external.
SELECT public.test_assert((SELECT count(*)=3 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename IN('file_versions','file_remarks','file_remark_events')),'version tables are in Realtime publication');
SELECT 'CONTENT_VERSIONS_ISOLATED_SCENARIOS_OK' AS result;
