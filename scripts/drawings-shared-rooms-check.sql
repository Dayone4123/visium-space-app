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
INSERT INTO public.organizations(id,name) VALUES('d1400000-0000-4000-8000-000000000061','ТЕСТ — студия чертежей');
UPDATE public.projects SET organization_id='d1400000-0000-4000-8000-000000000061' WHERE id='d1400000-0000-4000-8000-000000000022';
UPDATE public.profiles SET organization_id='d1400000-0000-4000-8000-000000000061',org_role='EMPLOYEE',permissions='["view:drawings"]' WHERE id='d1400000-0000-4000-8000-000000000002';
INSERT INTO public.project_questionnaires(project_id,mode,answers,current_step,is_completed) VALUES('d1400000-0000-4000-8000-000000000022','default','{"private_answer":"DO_NOT_EXPOSE","_selected_rooms":[{"id":"shared-room","type":"bedroom","label":"Тест","internal":"DO_NOT_EXPOSE"}]}',0,false);
SELECT set_config('request.jwt.claims','{"sub":"d1400000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"d1400000-0000-4000-8000-000000000012"}',true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE rooms jsonb; BEGIN
 IF public.can_view_project_tab('d1400000-0000-4000-8000-000000000022','QUESTIONNAIRE') THEN RAISE EXCEPTION 'fixture_has_brief_rights'; END IF;
 IF EXISTS(SELECT 1 FROM public.project_questionnaires WHERE project_id='d1400000-0000-4000-8000-000000000022') THEN RAISE EXCEPTION 'brief_answers_exposed'; END IF;
 rooms:=public.read_drawing_project_rooms('d1400000-0000-4000-8000-000000000022');
 IF jsonb_array_length(rooms)<>1 OR rooms->0->>'id'<>'shared-room' OR rooms::text LIKE '%DO_NOT_EXPOSE%' THEN RAISE EXCEPTION 'shared_rooms_result_invalid'; END IF;
 BEGIN PERFORM public.read_drawing_project_rooms('d1400000-0000-4000-8000-000000000099'); RAISE EXCEPTION 'foreign_rooms_allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
