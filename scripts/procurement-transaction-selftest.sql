-- Run only inside a transaction with the candidate migration; always ROLLBACK.
-- No persistent accounts, projects, decisions or schema changes.
DO $$
DECLARE
 designer uuid:=gen_random_uuid(); client uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 project uuid:=gen_random_uuid(); v1 uuid; v2 uuid; fid uuid; payload jsonb; event_count integer;
BEGIN
 PERFORM set_config('request.jwt.claim.role','service_role',true);
 PERFORM set_config('request.headers','{"x-client-info":"vizium-protocol/2"}',true);
 INSERT INTO auth.users(id,email) VALUES(designer,designer||'@example.invalid'),(client,client||'@example.invalid'),(outsider,outsider||'@example.invalid');
 INSERT INTO public.profiles(id,role,name) VALUES(designer,'DESIGNER','Procurement fixture designer'),(client,'CLIENT','Procurement fixture client'),(outsider,'CLIENT','Procurement fixture outsider')
 ON CONFLICT(id) DO UPDATE SET role=excluded.role,name=excluded.name;
 PERFORM set_config('request.jwt.claim.sub',designer::text,true);
 INSERT INTO public.projects(id,name,designer_id,client_id) VALUES(project,'Procurement transaction fixture',designer,client);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claim.sub',designer::text,true);
 payload:='{"name":"Диван","room":"Гостиная","quantity":1,"unit":"шт.","options":[{"id":"one","model":"Линия","price":null,"link":"","characteristics":"Ширина 200 см"},{"id":"two","model":"Арка","price":45000,"checkedAt":"2026-10-12","link":"https://example.invalid","characteristics":"Ширина 180 см"}]}';
 v1:=public.procurement_save(project,NULL,NULL,payload);
 IF v1 IS NULL THEN RAISE EXCEPTION 'initial_version_missing'; END IF;
 SELECT file_id INTO fid FROM public.file_versions WHERE id=v1;
 PERFORM set_config('request.jwt.claim.sub',client::text,true);
 PERFORM set_config('role','authenticated',true);
 IF EXISTS(SELECT 1 FROM public.file_versions WHERE id=v1) THEN RAISE EXCEPTION 'client_reads_draft'; END IF;
 PERFORM set_config('role','none',true);
 BEGIN PERFORM public.procurement_save(project,fid,v1,payload); RAISE EXCEPTION 'client_saved_draft'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN PERFORM public.procurement_decide(v1,'one',false,''); RAISE EXCEPTION 'outsider_decided'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub',designer::text,true);
 PERFORM public.procurement_submit(v1);
 PERFORM set_config('request.jwt.claim.sub',client::text,true);
 PERFORM set_config('role','authenticated',true);
 IF NOT EXISTS(SELECT 1 FROM public.file_versions WHERE id=v1) THEN RAISE EXCEPTION 'client_cannot_read_sent'; END IF;
 PERFORM set_config('role','none',true);
 BEGIN PERFORM public.record_file_version_decision(v1,'approved',NULL); RAISE EXCEPTION 'generic_approval_bypassed_option'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.procurement_decide(v1,NULL,true,'Нужна ширина 180 см');
 PERFORM set_config('request.jwt.claim.sub',designer::text,true);
 v2:=public.procurement_save(project,fid,v1,payload || '{"name":"Уточнённый диван"}'::jsonb);
 IF (SELECT procurement_snapshot->>'name' FROM public.file_versions WHERE id=v1)<>'Диван' THEN RAISE EXCEPTION 'old_snapshot_changed'; END IF;
 PERFORM public.procurement_submit(v2);
 PERFORM set_config('request.jwt.claim.sub',client::text,true);
 PERFORM public.procurement_decide(v2,'two',false,'');
 SELECT count(*) INTO event_count FROM public.file_approval_events WHERE file_version_id=v2 AND approval_status='approved';
 PERFORM public.procurement_decide(v2,'two',false,'');
 IF event_count<>1 OR (SELECT count(*) FROM public.file_approval_events WHERE file_version_id=v2 AND approval_status='approved')<>1 THEN RAISE EXCEPTION 'duplicate_decision'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.file_approval_events WHERE file_version_id=v2 AND procurement_option_id='two' AND procurement_snapshot->>'quantity'='1') THEN RAISE EXCEPTION 'decision_snapshot_missing'; END IF;
 BEGIN UPDATE public.file_versions SET procurement_snapshot='{}' WHERE id=v2; RAISE EXCEPTION 'immutable_snapshot_changed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'PASS procurement RPC lifecycle, client/outsider denial, generic bypass denial, immutable snapshot, repeated decision';
END $$;
