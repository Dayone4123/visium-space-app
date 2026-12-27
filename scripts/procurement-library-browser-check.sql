-- Synthetic fixtures only. Caller must surround with BEGIN / ROLLBACK.
DO $$ DECLARE d uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); other_d uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); foreign_p uuid:=gen_random_uuid();
 ds uuid:=gen_random_uuid(); cs uuid:=gen_random_uuid(); os uuid:=gen_random_uuid();
 payload jsonb; vid uuid; rows jsonb; ids text[]; n integer;
BEGIN
 PERFORM set_config('request.headers','{"x-client-info":"vizium-protocol/2"}',true);
 INSERT INTO auth.users(id,email) VALUES(d,d||'@example.invalid'),(c,c||'@example.invalid'),(other_d,other_d||'@example.invalid');
 INSERT INTO public.profiles(id,role,name) VALUES(d,'DESIGNER','Library browser test'),(c,'CLIENT','Library browser client'),(other_d,'DESIGNER','Library browser outsider') ON CONFLICT(id) DO UPDATE SET role=excluded.role;
 INSERT INTO auth.sessions(id,user_id) VALUES(ds,d),(cs,c),(os,other_d);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 INSERT INTO public.projects(id,name,designer_id,client_id) VALUES(a,'Library browser A',d,c),(b,'Library browser B',d,c);
 payload:='{"name":"Browser fixture","room":"Demo","quantity":1,"unit":"шт.","options":[{"id":"one","model":"Demo","characteristics":"Test","price":1,"checkedAt":"2026-10-17","link":"","photoVersionId":null}]}';
 FOR n IN 1..35 LOOP
  payload:=jsonb_set(payload,'{options,0,price}',to_jsonb(n));
  vid:=public.procurement_save(a,NULL,NULL,payload);
 END LOOP;
 payload:=jsonb_set(payload,'{options,0,price}','null');
 vid:=public.procurement_save(b,NULL,NULL,payload);
 IF jsonb_array_length(public.procurement_library_projects())<>2 THEN RAISE EXCEPTION 'project_scope'; END IF;
 rows:=public.procurement_library_browse(NULL,a,'Browser fixture','price',false,0);
 IF jsonb_array_length(rows)<>30 OR (rows->0->'option'->>'price')::numeric<>1 THEN RAISE EXCEPTION 'first_page_sort'; END IF;
 SELECT array_agg(x->>'versionId') INTO ids FROM jsonb_array_elements(rows) x;
 rows:=public.procurement_library_browse(NULL,a,'Browser fixture','price',false,30);
 IF jsonb_array_length(rows)<>5 OR (rows->0->'option'->>'price')::numeric<>31
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(rows) x WHERE x->>'versionId'=ANY(ids)) THEN RAISE EXCEPTION 'append_page'; END IF;
 IF jsonb_array_length(public.procurement_library_browse(NULL,b,'','new',true,0))<>0 THEN RAISE EXCEPTION 'price_filter'; END IF;
 IF jsonb_array_length(public.procurement_library_browse(a,b,'','new',false,0))<>1 THEN RAISE EXCEPTION 'context_project_filter'; END IF;
 IF jsonb_array_length(public.procurement_library_browse(NULL,NULL,'no-such-product','new',false,0))<>0 THEN RAISE EXCEPTION 'search'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_d,'role','authenticated','session_id',os)::text,true);
 INSERT INTO public.projects(id,name,designer_id,client_id) VALUES(foreign_p,'Library outsider',other_d,c);
 IF jsonb_array_length(public.procurement_library_browse(NULL,NULL,'','new',false,0))<>0 THEN RAISE EXCEPTION 'foreign_rows'; END IF;
 BEGIN PERFORM public.procurement_library_browse(NULL,a,'','new',false,0); RAISE EXCEPTION 'foreign_project'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.procurement_library_projects(a); RAISE EXCEPTION 'foreign_context'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','session_id',cs)::text,true);
 BEGIN PERFORM public.procurement_library_projects(); RAISE EXCEPTION 'client_scope'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege('anon','public.procurement_library_projects(uuid)','EXECUTE') OR has_function_privilege('anon','public.procurement_library_browse(uuid,uuid,text,text,boolean,integer)','EXECUTE') THEN RAISE EXCEPTION 'anon_grant'; END IF;
 RAISE NOTICE 'PASS library browser synthetic: projects, 30+5 unique rows, price/order/search filters, context, client/outsider/anon denial; ROLLBACK';
END $$;
