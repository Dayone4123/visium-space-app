BEGIN;
-- Reserved journal actions must not be forged through the generic browser INSERT.
CREATE POLICY activity_reserved_events ON public.activity_logs AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (action NOT IN ('FILE_ACKNOWLEDGED','PDF_PAGE_SHOWN','FILE_DOWNLOAD_REQUESTED','PROJECT_SECTION_OPENED',
 'QUESTIONNAIRE_STARTED','QUESTIONNAIRE_COMPLETED','QUESTIONNAIRE_SAVED','CLIENT_MESSAGE_SENT','CLIENT_FILE_COMMENT',
 'CLIENT_REMARK_CREATED','CLIENT_REMARK_REOPENED','CLIENT_REMARK_RESOLVED') OR coalesce(details->>'server_event_version','')<>'');
CREATE OR REPLACE FUNCTION public.snapshot_activity_actor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor public.profiles;
BEGIN
 IF NEW.user_id=auth.uid() AND coalesce(NEW.details->>'server_event_version','')<>'' THEN
  SELECT * INTO actor FROM public.profiles WHERE id=NEW.user_id;
  IF actor.id IS NOT NULL THEN NEW.details:=NEW.details||jsonb_build_object('actorId',actor.id,'actorName',left(actor.name,200),'actorRole',actor.role); END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.snapshot_activity_actor() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER activity_actor_snapshot BEFORE INSERT ON public.activity_logs FOR EACH ROW EXECUTE FUNCTION public.snapshot_activity_actor();
CREATE INDEX IF NOT EXISTS activity_material_event_recent ON public.activity_logs(user_id,entity_id,action,created_at DESC)
 WHERE action IN ('PDF_PAGE_SHOWN','FILE_DOWNLOAD_REQUESTED','FILE_ACKNOWLEDGED','PROJECT_SECTION_OPENED');
CREATE UNIQUE INDEX IF NOT EXISTS activity_material_ack_unique ON public.activity_logs(user_id,entity_id,(details->>'contentVersionId'))
 WHERE action='FILE_ACKNOWLEDGED' AND details->>'server_event_version'='1';

CREATE OR REPLACE FUNCTION public.record_client_material_event(p_file_id uuid,p_file_version_id uuid,p_event text,p_page integer DEFAULT NULL,p_total integer DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE f public.files; v public.file_versions; p public.projects; event_id uuid;
BEGIN
 IF NOT public.session_is_active() OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='CLIENT') THEN
  RAISE EXCEPTION 'client_event_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO f FROM public.files WHERE id=p_file_id;
 SELECT * INTO p FROM public.projects WHERE id=f.project_id;
 SELECT * INTO v FROM public.file_versions WHERE id=p_file_version_id AND file_id=f.id;
 IF f.id IS NULL OR v.id IS NULL OR p.client_id IS DISTINCT FROM auth.uid() OR v.client_visible_at IS NULL
  OR NOT public.can_view_project_tab(p.id,f.tab_id) THEN RAISE EXCEPTION 'client_event_forbidden' USING ERRCODE='42501'; END IF;
 IF p_event IS NULL OR p_event NOT IN ('PDF_PAGE_SHOWN','FILE_DOWNLOAD_REQUESTED','FILE_ACKNOWLEDGED') THEN
  RAISE EXCEPTION 'invalid_client_event' USING ERRCODE='22023'; END IF;
 IF p_event='PDF_PAGE_SHOWN' AND (v.type<>'pdf' OR p_page IS NULL OR p_total IS NULL OR p_page<1 OR p_page>p_total OR p_total>100000)
  OR p_event<>'PDF_PAGE_SHOWN' AND (p_page IS NOT NULL OR p_total IS NOT NULL) THEN
  RAISE EXCEPTION 'invalid_page' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||v.id::text||':'||p_event||':'||coalesce(p_page,0),0));
 SELECT id INTO event_id FROM public.activity_logs WHERE user_id=auth.uid() AND entity_id=f.id::text AND action=p_event
  AND details->>'server_event_version'='1' AND details->>'contentVersionId'=v.id::text AND (p_event<>'PDF_PAGE_SHOWN' OR details->>'page'=p_page::text)
  AND (p_event='FILE_ACKNOWLEDGED' OR created_at>clock_timestamp()-CASE WHEN p_event='FILE_DOWNLOAD_REQUESTED' THEN interval '30 seconds' ELSE interval '15 minutes' END)
  ORDER BY created_at DESC LIMIT 1;
 IF event_id IS NOT NULL THEN RETURN event_id; END IF;
 INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,created_at,details)
 VALUES(p.organization_id,p.id,auth.uid(),p_event,'FILE',f.id::text,clock_timestamp(),
 jsonb_strip_nulls(jsonb_build_object('name',v.name,'tabId',f.tab_id,'contentVersionId',v.id,'contentSequenceNo',v.sequence_no,
 'contentSha256',v.content_sha256,'server_event_version',1,'page',p_page,'totalPages',p_total,
 'time_basis','server_received','evidence_kind',CASE WHEN p_event='FILE_ACKNOWLEDGED' THEN 'explicit_client_action' ELSE 'viewer_signal' END,
 'acknowledgement_text',CASE WHEN p_event='FILE_ACKNOWLEDGED' THEN 'Подтверждаю ознакомление с этой версией файла. Это не утверждение проекта.' ELSE NULL END)))
 RETURNING id INTO event_id;
 RETURN event_id;
END $$;
REVOKE ALL ON FUNCTION public.record_client_material_event(uuid,uuid,text,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_client_material_event(uuid,uuid,text,integer,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.client_material_acknowledgement(p_version_id uuid)
RETURNS timestamptz LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.file_versions; f public.files;
BEGIN
 SELECT * INTO v FROM public.file_versions WHERE id=p_version_id;
 SELECT * INTO f FROM public.files WHERE id=v.file_id;
 IF NOT public.session_is_active() OR v.id IS NULL OR v.client_visible_at IS NULL
  OR NOT public.can_view_project_tab(f.project_id,f.tab_id)
  OR NOT EXISTS(SELECT 1 FROM public.projects WHERE id=f.project_id AND client_id=auth.uid())
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='CLIENT') THEN
  RAISE EXCEPTION 'acknowledgement_forbidden' USING ERRCODE='42501'; END IF;
 RETURN (SELECT min(created_at) FROM public.activity_logs WHERE user_id=auth.uid() AND action='FILE_ACKNOWLEDGED'
  AND entity_id=f.id::text AND details->>'contentVersionId'=v.id::text AND details->>'server_event_version'='1');
END $$;
REVOKE ALL ON FUNCTION public.client_material_acknowledgement(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.client_material_acknowledgement(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_client_section_open(p_project_id uuid,p_tab text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects; event_id uuid;
BEGIN
 SELECT * INTO p FROM public.projects WHERE id=p_project_id;
 IF NOT public.session_is_active() OR p.id IS NULL OR p.client_id IS DISTINCT FROM auth.uid()
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='CLIENT')
  OR p_tab IS NULL OR p_tab NOT IN ('ABOUT','MEASUREMENTS','CONTRACT','QUESTIONNAIRE','LAYOUTS','VISUALIZATIONS','DRAWINGS','PROCUREMENT','FINAL_PROJECT','OTHER','CONTACT')
  OR NOT public.can_view_project_tab(p.id,p_tab) THEN RAISE EXCEPTION 'section_open_forbidden' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p.id::text||':'||p_tab,0));
 SELECT id INTO event_id FROM public.activity_logs WHERE user_id=auth.uid() AND project_id=p.id AND action='PROJECT_SECTION_OPENED'
  AND details->>'tabId'=p_tab AND created_at>clock_timestamp()-interval '15 minutes' ORDER BY created_at DESC LIMIT 1;
 IF event_id IS NOT NULL THEN RETURN event_id; END IF;
 INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,details,created_at)
 VALUES(p.organization_id,p.id,auth.uid(),'PROJECT_SECTION_OPENED','PROJECT',p.id::text,
 jsonb_build_object('tabId',p_tab,'server_event_version',1,'evidence_kind','viewer_signal'),clock_timestamp()) RETURNING id INTO event_id;
 RETURN event_id;
END $$;
REVOKE ALL ON FUNCTION public.record_client_section_open(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_client_section_open(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.capture_questionnaire_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects; changed_count integer;
BEGIN
 SELECT * INTO p FROM public.projects WHERE id=NEW.project_id;
 IF NOT public.session_is_active() OR p.client_id IS DISTINCT FROM auth.uid() OR OLD.is_completed IS TRUE
  OR NEW.restart_generation IS DISTINCT FROM OLD.restart_generation OR NEW.mode<>'default'
  OR NOT public.can_view_project_tab(p.id,'QUESTIONNAIRE')
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='CLIENT') THEN RETURN NEW; END IF;
 SELECT count(*) INTO changed_count FROM (
  SELECT jsonb_object_keys(coalesce(NEW.answers,'{}')) AS key UNION SELECT jsonb_object_keys(coalesce(OLD.answers,'{}'))
 ) keys WHERE left(key,1)<>'_' AND NEW.answers->key IS DISTINCT FROM OLD.answers->key;
 IF changed_count=0 AND NEW.current_step IS NOT DISTINCT FROM OLD.current_step THEN RETURN NEW; END IF;
 INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,created_at,details)
 VALUES(p.organization_id,p.id,auth.uid(),'QUESTIONNAIRE_SAVED','QUESTIONNAIRE',NEW.id::text,clock_timestamp(),
 jsonb_build_object('server_event_version',1,'tabId','QUESTIONNAIRE','restart_generation',NEW.restart_generation,
 'revision',NEW.revision,'step',NEW.current_step,'changedAnswerCount',changed_count,'evidence_kind','server_change'));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_questionnaire_progress() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER questionnaire_progress_journal AFTER UPDATE ON public.project_questionnaires FOR EACH ROW EXECUTE FUNCTION public.capture_questionnaire_progress();

CREATE OR REPLACE FUNCTION public.capture_client_communication_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects; f public.files; v public.file_versions; actor uuid; project_id uuid; event_action text; source_id uuid; version_id uuid;
BEGIN
 IF NOT public.session_is_active() THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='messages' THEN
  actor:=NEW.sender_id; project_id:=NEW.project_id; source_id:=NEW.id; event_action:='CLIENT_MESSAGE_SENT';
 ELSIF TG_TABLE_NAME='file_comments' THEN
  actor:=NEW.author_id; SELECT * INTO f FROM public.files WHERE id=NEW.file_id;
  project_id:=f.project_id; source_id:=NEW.id; version_id:=NEW.file_version_id; event_action:='CLIENT_FILE_COMMENT';
 ELSE
  actor:=NEW.actor_user_id; SELECT * INTO f FROM public.files WHERE id=(SELECT file_id FROM public.file_remarks WHERE id=NEW.remark_id);
  project_id:=f.project_id; source_id:=NEW.id;
  SELECT file_version_id INTO version_id FROM public.file_remarks WHERE id=NEW.remark_id;
  event_action:=CASE NEW.event_type WHEN 'CREATED' THEN 'CLIENT_REMARK_CREATED' WHEN 'REOPENED' THEN 'CLIENT_REMARK_REOPENED' ELSE 'CLIENT_REMARK_RESOLVED' END;
 END IF;
 SELECT * INTO p FROM public.projects WHERE id=project_id;
 IF actor IS DISTINCT FROM auth.uid() OR p.client_id IS DISTINCT FROM actor
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND upper(role)='CLIENT') THEN RETURN NEW; END IF;
 SELECT * INTO v FROM public.file_versions WHERE id=version_id;
 INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,created_at,details)
 VALUES(p.organization_id,p.id,actor,event_action,CASE WHEN f.id IS NULL THEN 'MESSAGE' ELSE 'FILE' END,coalesce(f.id,source_id)::text,clock_timestamp(),
 jsonb_strip_nulls(jsonb_build_object('server_event_version',1,'evidence_kind','server_change','sourceId',source_id,
 'name',coalesce(v.name,f.name),'tabId',coalesce(f.tab_id,'CONTACT'),'contentVersionId',v.id,'contentSequenceNo',v.sequence_no)));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_client_communication_event() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER client_message_journal AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.capture_client_communication_event();
CREATE TRIGGER client_comment_journal AFTER INSERT ON public.file_comments FOR EACH ROW EXECUTE FUNCTION public.capture_client_communication_event();
CREATE TRIGGER client_remark_journal AFTER INSERT ON public.file_remark_events FOR EACH ROW EXECUTE FUNCTION public.capture_client_communication_event();
NOTIFY pgrst,'reload schema';
COMMIT;
