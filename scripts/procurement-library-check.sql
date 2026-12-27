-- Synthetic fixtures only, always within the caller's ROLLBACK transaction.
DO $$ DECLARE d uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); foreign_project uuid:=gen_random_uuid();
 ds uuid:=gen_random_uuid(); cs uuid:=gen_random_uuid(); ss uuid:=gen_random_uuid();
 v uuid; copied uuid; rows jsonb; snapshot_before jsonb; payload jsonb;
BEGIN
 PERFORM set_config('request.headers','{"x-client-info":"vizium-protocol/2"}',true);
 INSERT INTO auth.users(id,email) VALUES(d,d||'@example.invalid'),(c,c||'@example.invalid'),(stranger,stranger||'@example.invalid');
 INSERT INTO public.profiles(id,role,name) VALUES(d,'DESIGNER','Library test designer'),(c,'CLIENT','Library test client'),(stranger,'DESIGNER','Library test outsider')
 ON CONFLICT(id) DO UPDATE SET role=excluded.role,name=excluded.name;
 INSERT INTO auth.sessions(id,user_id) VALUES(ds,d),(cs,c),(ss,stranger);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 INSERT INTO public.projects(id,name,designer_id,client_id) VALUES(a,'Library fixture A',d,c),(b,'Library fixture B',d,c);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',stranger,'role','authenticated','session_id',ss)::text,true);
 INSERT INTO public.projects(id,name,designer_id,client_id) VALUES(foreign_project,'Library foreign fixture',stranger,c);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 payload:='{"name":"Library fixture sofa","room":"Demo","quantity":1,"unit":"шт.","options":[{"id":"sofa","model":"Model A","characteristics":"Grey 200 cm","price":100,"checkedAt":"2026-10-17","link":"https://example.invalid/sofa?variant=grey","photoVersionId":null}]}';
 v:=public.procurement_save(a,null,null,payload);
 SELECT procurement_snapshot INTO snapshot_before FROM public.file_versions WHERE id=v;
 rows:=public.procurement_library(b,'Library fixture sofa',true,0);
 IF jsonb_array_length(rows)<>1 OR rows->0->>'projectId'<>a::text THEN RAISE EXCEPTION 'library_missing_source'; END IF;
 IF rows::text LIKE '%decision%' OR rows::text LIKE '%"room"%' OR rows::text LIKE '%shop%' THEN RAISE EXCEPTION 'library_leaks_context'; END IF;
 IF jsonb_array_length(public.procurement_library(b,'Library fixture sofa',false,0))<>0 THEN RAISE EXCEPTION 'project_filter_failed'; END IF;
 copied:=public.procurement_save(b,null,null,jsonb_set(payload,'{options,0}',payload->'options'->0||jsonb_build_object('id','new','reuseVersionId',v,'reuseOptionId','sofa')));
 IF (SELECT procurement_snapshot->'options'->0->>'itemKey' FROM public.file_versions WHERE id=copied)
 IS DISTINCT FROM snapshot_before->'options'->0->>'itemKey' THEN RAISE EXCEPTION 'identity_lost'; END IF;
 IF (SELECT procurement_snapshot FROM public.file_versions WHERE id=v) IS DISTINCT FROM snapshot_before THEN RAISE EXCEPTION 'source_changed'; END IF;
 IF public.procurement_library_source_allowed(b,foreign_project) THEN RAISE EXCEPTION 'cross_designer_source'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','session_id',cs)::text,true);
 BEGIN PERFORM public.procurement_library(b,'',true,0); RAISE EXCEPTION 'client_access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',stranger,'role','authenticated','session_id',ss)::text,true);
 BEGIN PERFORM public.procurement_library(b,'',true,0); RAISE EXCEPTION 'outsider_access'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF jsonb_array_length(public.procurement_library(foreign_project,'Library fixture sofa',true,0))<>0 THEN RAISE EXCEPTION 'foreign_directory_leak'; END IF;
 IF has_function_privilege('anon','public.procurement_library(uuid,text,boolean,integer)','EXECUTE') THEN RAISE EXCEPTION 'anon_grant'; END IF;
 RAISE NOTICE 'PASS synthetic library: reuse, identity, source immutability, scope, client/outsider/anon denial; ROLLBACK required';
END $$;
