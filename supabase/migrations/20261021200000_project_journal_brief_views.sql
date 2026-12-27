BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS activity_questionnaire_lifecycle_unique
 ON public.activity_logs(entity_id,action,(details->>'restart_generation'))
 WHERE entity_type='QUESTIONNAIRE' AND action IN ('QUESTIONNAIRE_STARTED','QUESTIONNAIRE_COMPLETED')
 AND details->>'journal_event_version'='1';
CREATE INDEX IF NOT EXISTS activity_file_view_recent ON public.activity_logs(user_id,entity_id,created_at DESC) WHERE action='VIEW_FILE';

CREATE OR REPLACE FUNCTION public.capture_questionnaire_journal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE p public.projects%ROWTYPE; start_event boolean:=false; complete_event boolean:=false; meaningful boolean;
BEGIN
 -- Background restores, designer configuration and repeated autosaves are not client activity.
 IF TG_OP<>'UPDATE' OR NOT public.session_is_active() THEN RETURN NEW; END IF;
 SELECT * INTO p FROM public.projects WHERE id=NEW.project_id;
 IF p.client_id IS DISTINCT FROM auth.uid() OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='CLIENT') THEN RETURN NEW; END IF;
 IF NOT public.can_view_project_tab(NEW.project_id,'QUESTIONNAIRE') THEN RETURN NEW; END IF;
 IF NEW.restart_generation IS DISTINCT FROM OLD.restart_generation THEN RETURN NEW; END IF;
 meaningful:=EXISTS(SELECT 1 FROM jsonb_each(coalesce(NEW.answers,'{}')) e
   WHERE left(e.key,1)<>'_' AND e.value NOT IN ('null'::jsonb,'""'::jsonb,'[]'::jsonb,'{}'::jsonb)
   AND (jsonb_typeof(e.value)<>'string' OR btrim(e.value#>>'{}')<>''));
 complete_event:=(NEW.is_completed IS TRUE AND OLD.is_completed IS NOT TRUE)
   OR (NEW.mode='custom' AND nullif(NEW.client_response_url,'') IS NOT NULL AND NEW.client_response_url IS DISTINCT FROM OLD.client_response_url);
 start_event:=NEW.mode='default' AND OLD.is_completed IS NOT TRUE AND (
   ((NEW.answers-'_selected_rooms') IS DISTINCT FROM (OLD.answers-'_selected_rooms') AND meaningful)
   OR NEW.current_step>OLD.current_step OR complete_event);
 IF start_event THEN
   INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,details,created_at)
   VALUES(p.organization_id,p.id,auth.uid(),'QUESTIONNAIRE_STARTED','QUESTIONNAIRE',NEW.id::text,
     jsonb_build_object('server_event_version',1,'journal_event_version',1,'restart_generation',NEW.restart_generation,'tabId','QUESTIONNAIRE','time_basis','first_saved_interaction'),clock_timestamp())
   ON CONFLICT DO NOTHING;
 END IF;
 IF complete_event THEN
   INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,details,created_at)
   VALUES(p.organization_id,p.id,auth.uid(),'QUESTIONNAIRE_COMPLETED','QUESTIONNAIRE',NEW.id::text,
     jsonb_build_object('server_event_version',1,'journal_event_version',1,'restart_generation',NEW.restart_generation,'tabId','QUESTIONNAIRE','mode',NEW.mode,'time_basis','server_save'),clock_timestamp())
   ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_questionnaire_journal() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS questionnaire_journal ON public.project_questionnaires;
CREATE TRIGGER questionnaire_journal AFTER UPDATE ON public.project_questionnaires FOR EACH ROW EXECUTE FUNCTION public.capture_questionnaire_journal();

CREATE OR REPLACE FUNCTION public.record_file_open(p_file_id uuid,p_file_version_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE f public.files%ROWTYPE; v public.file_versions%ROWTYPE; p public.projects%ROWTYPE; actor public.profiles%ROWTYPE; existing uuid; result uuid;
BEGIN
 IF NOT public.session_is_active() THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE='42501'; END IF;
 SELECT * INTO actor FROM public.profiles WHERE id=auth.uid();
 IF upper(actor.role)='ADMIN' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM public.files WHERE id=p_file_id;
 SELECT * INTO p FROM public.projects WHERE id=f.project_id;
 IF actor.id IS NULL OR upper(actor.role) NOT IN ('CLIENT','DESIGNER') OR f.id IS NULL OR NOT public.can_view_project_tab(f.project_id,f.tab_id)
 THEN RAISE EXCEPTION 'file_open_forbidden' USING ERRCODE='42501'; END IF;
 IF p_file_version_id IS NOT NULL THEN
   SELECT * INTO v FROM public.file_versions WHERE id=p_file_version_id AND file_id=f.id;
 ELSE
   SELECT * INTO v FROM public.file_versions WHERE file_id=f.id
    AND (upper(actor.role)<>'CLIENT' OR client_visible_at IS NOT NULL) ORDER BY sequence_no DESC LIMIT 1;
 END IF;
 IF v.id IS NULL OR (upper(actor.role)='CLIENT' AND (p.client_id IS DISTINCT FROM auth.uid() OR v.client_visible_at IS NULL))
 THEN RAISE EXCEPTION 'file_open_forbidden' USING ERRCODE='42501'; END IF;
 -- StrictMode, multiple tabs and gallery changes must not create a burst of duplicates.
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||v.id::text,0));
 SELECT id INTO existing FROM public.activity_logs WHERE user_id=auth.uid() AND entity_id=f.id::text AND action='VIEW_FILE'
  AND details->>'contentVersionId'=v.id::text AND created_at>clock_timestamp()-interval '15 minutes'
  ORDER BY created_at DESC LIMIT 1;
 IF existing IS NOT NULL THEN RETURN existing; END IF;
 INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,details,created_at)
 VALUES(p.organization_id,p.id,auth.uid(),'VIEW_FILE','FILE',f.id::text,
 jsonb_build_object('name',v.name,'tabId',f.tab_id,'contentVersionId',v.id,'contentSequenceNo',v.sequence_no,'server_event_version',1,'view_kind','viewer_open'),clock_timestamp())
 RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.record_file_open(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_file_open(uuid,uuid) TO authenticated;
DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.activity_logs; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
