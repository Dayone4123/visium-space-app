-- Synthetic accounts only. Always run in a caller-owned ROLLBACK transaction.
DO $$ DECLARE d uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); other_c uuid:=gen_random_uuid();
 unverified uuid:=gen_random_uuid(); new_designer uuid:=gen_random_uuid();
 ds uuid:=gen_random_uuid(); cs uuid:=gen_random_uuid(); us uuid:=gen_random_uuid(); ns uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); occupied uuid:=gen_random_uuid(); pu uuid:=gen_random_uuid(); pn uuid:=gen_random_uuid();
 old_mode boolean:=coalesce(current_setting('vizium.test_old',true),'false')='true'; rejected boolean:=false; msg text;
BEGIN
 PERFORM set_config('request.headers','{"x-client-info":"vizium-protocol/2"}',true);
 INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES
 (d,d||'@example.invalid',now(),'{"role":"DESIGNER"}'),(c,c||'@example.invalid',now(),'{"role":"CLIENT"}'),
 (other_c,other_c||'@example.invalid',now(),'{"role":"CLIENT"}'),
 (unverified,unverified||'@example.invalid',NULL,'{"role":"CLIENT"}'),(new_designer,new_designer||'@example.invalid',now(),'{"role":"DESIGNER"}');
 INSERT INTO public.profiles(id,email,role,name) VALUES(d,d||'@example.invalid','DESIGNER','First login fixture designer'),(other_c,other_c||'@example.invalid','CLIENT','First login existing client')
 ON CONFLICT(id) DO UPDATE SET email=excluded.email,role=excluded.role;
 INSERT INTO auth.sessions(id,user_id) VALUES(ds,d),(cs,c),(us,unverified),(ns,new_designer);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 INSERT INTO public.projects(id,name,designer_id,client_email,client_id) VALUES
 (p,'First login pending fixture',d,upper(c||'@example.invalid'),NULL),
 (occupied,'First login occupied fixture',d,c||'@example.invalid',other_c),
 (pu,'First login unverified fixture',d,unverified||'@example.invalid',NULL),
 (pn,'First login designer fixture',d,new_designer||'@example.invalid',NULL);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','session_id',cs)::text,true);
 PERFORM set_config('role','authenticated',true);
 BEGIN
  INSERT INTO public.profiles(id,email,role,name) VALUES(c,c||'@example.invalid','CLIENT','First login fixture client');
 EXCEPTION WHEN raise_exception THEN
  GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;
  IF old_mode AND msg='Стороны проекта может менять ведущий дизайнер или администратор' THEN rejected:=true; ELSE RAISE; END IF;
 END;
 PERFORM set_config('role','none',true);
 IF old_mode THEN
  IF NOT rejected OR EXISTS(SELECT 1 FROM public.profiles WHERE id=c) OR (SELECT client_id FROM public.projects WHERE id=p) IS NOT NULL THEN RAISE EXCEPTION 'old_failure_not_reproduced'; END IF;
  RAISE NOTICE 'REPRODUCED original P0001 project_party_guard; profile INSERT rolled back; invitation pending'; RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=c) OR (SELECT client_id FROM public.projects WHERE id=p) IS DISTINCT FROM c THEN RAISE EXCEPTION 'first_claim_failed'; END IF;
 IF (SELECT client_id FROM public.projects WHERE id=occupied) IS DISTINCT FROM other_c THEN RAISE EXCEPTION 'occupied_project_changed'; END IF;
 IF public.is_verified_first_client_claim(c||'@example.invalid',c) THEN RAISE EXCEPTION 'helper_allowed_direct_call'; END IF;
 BEGIN UPDATE public.projects SET client_id=other_c WHERE id=p; RAISE EXCEPTION 'client_changed_party';
 EXCEPTION WHEN raise_exception THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;
  IF msg<>'Стороны проекта может менять ведущий дизайнер или администратор' THEN RAISE; END IF; END;
 PERFORM set_config('role','authenticated',true);
 UPDATE public.projects SET client_id=c WHERE id=pu;
 PERFORM set_config('role','none',true);
 IF (SELECT client_id FROM public.projects WHERE id=pu) IS NOT NULL THEN RAISE EXCEPTION 'direct_api_claimed_other_project'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',unverified,'role','authenticated','session_id',us)::text,true);
 INSERT INTO public.profiles(id,email,role,name) VALUES(unverified,unverified||'@example.invalid','CLIENT','First login unverified');
 IF (SELECT client_id FROM public.projects WHERE id=pu) IS NOT NULL THEN RAISE EXCEPTION 'unverified_claim'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',new_designer,'role','authenticated','session_id',ns)::text,true);
 INSERT INTO public.profiles(id,email,role,name) VALUES(new_designer,new_designer||'@example.invalid','DESIGNER','First login new designer');
 IF (SELECT client_id FROM public.projects WHERE id=pn) IS NOT NULL THEN RAISE EXCEPTION 'designer_claimed_client_invitation'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 PERFORM set_config('role','authenticated',true);
 UPDATE public.projects SET name='First login owner edit fixture' WHERE id=p;
 PERFORM set_config('role','none',true);
 IF (SELECT name FROM public.projects WHERE id=p)<>'First login owner edit fixture' THEN RAISE EXCEPTION 'owner_edit_broken'; END IF;
 PERFORM set_config('role','authenticated',true);
 UPDATE public.projects SET client_email=upper(other_c||'@example.invalid') WHERE id=p;
 PERFORM set_config('role','none',true);
 IF (SELECT client_id FROM public.projects WHERE id=p) IS DISTINCT FROM other_c THEN RAISE EXCEPTION 'registered_reassignment_failed'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','session_id',cs)::text,true);
 PERFORM set_config('role','authenticated',true);
 IF EXISTS(SELECT 1 FROM public.projects WHERE id=p) THEN RAISE EXCEPTION 'old_client_still_reads_project'; END IF;
 PERFORM set_config('role','none',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',d,'role','authenticated','session_id',ds)::text,true);
 PERFORM set_config('role','authenticated',true);
 UPDATE public.projects SET client_email='replacement-'||c||'@example.invalid' WHERE id=p;
 PERFORM set_config('role','none',true);
 IF (SELECT client_id FROM public.projects WHERE id=p) IS NOT NULL THEN RAISE EXCEPTION 'pending_reassignment_kept_old_client'; END IF;
 DECLARE nc uuid:=gen_random_uuid(); ncs uuid:=gen_random_uuid(); BEGIN
 INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES(nc,'replacement-'||c||'@example.invalid',now(),'{"role":"CLIENT"}');
 INSERT INTO auth.sessions(id,user_id) VALUES(ncs,nc);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',nc,'role','authenticated','session_id',ncs)::text,true);
 PERFORM set_config('role','authenticated',true);
 INSERT INTO public.profiles(id,email,role,name) VALUES(nc,'replacement-'||c||'@example.invalid','CLIENT','Replacement fixture');
 IF NOT EXISTS(SELECT 1 FROM public.projects WHERE id=p AND client_id=nc) THEN RAISE EXCEPTION 'replacement_first_login_failed'; END IF;
 PERFORM set_config('role','none',true);
 END;
 RAISE NOTICE 'PASS registered replacement, old client RLS revoked, pending replacement, replacement first profile and project visibility';
 RAISE NOTICE 'PASS first CLIENT profile via authenticated RLS, normalized email claim, occupied unchanged, direct API/party denial, unverified/designer no claim, owner edits; ROLLBACK';
END $$;
