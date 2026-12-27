-- Stop destructive upserts and stale-tab writes. Restart is a two-step designer action.
BEGIN;
ALTER TABLE public.project_questionnaires ADD COLUMN revision bigint NOT NULL DEFAULT 0;
ALTER TABLE public.project_questionnaires ADD COLUMN restart_generation bigint NOT NULL DEFAULT 0;
CREATE TABLE public.questionnaire_restart_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 questionnaire_id uuid NOT NULL REFERENCES public.project_questionnaires(id) ON DELETE CASCADE,
 requested_by uuid NOT NULL, session_id uuid NOT NULL,
 expected_revision bigint NOT NULL, snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
 cancelled_at timestamptz, confirmed_at timestamptz
);
CREATE INDEX questionnaire_restart_by_questionnaire ON public.questionnaire_restart_requests(questionnaire_id,created_at);
ALTER TABLE public.questionnaire_restart_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.questionnaire_restart_requests FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.questionnaire_can_manage(p_project_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.session_is_active() AND public.can_edit_project_tab(p_project_id,'QUESTIONNAIRE')
  AND EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role::text='DESIGNER')
$$;
REVOKE ALL ON FUNCTION public.questionnaire_can_manage(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.questionnaire_can_manage(uuid) TO authenticated;

-- File links remain compatible with the existing protected upload flow.
-- Answers, mode, completion, identity and lifecycle cannot be patched directly.
REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.project_questionnaires FROM PUBLIC,anon,authenticated;
GRANT UPDATE(designer_file_url,client_response_url,updated_at) ON public.project_questionnaires TO authenticated;
CREATE FUNCTION public.questionnaire_write_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF current_user='authenticated' THEN
  IF NOT public.session_is_active() OR NOT public.can_view_project_tab(OLD.project_id,'QUESTIONNAIRE') THEN
   RAISE EXCEPTION 'questionnaire_write_forbidden' USING ERRCODE='42501'; END IF;
  IF NEW.designer_file_url IS DISTINCT FROM OLD.designer_file_url AND
   (NOT public.questionnaire_can_manage(OLD.project_id) OR nullif(NEW.designer_file_url,'') IS NULL OR OLD.mode<>'custom') THEN
   RAISE EXCEPTION 'questionnaire_file_forbidden' USING ERRCODE='42501'; END IF;
  IF NEW.client_response_url IS DISTINCT FROM OLD.client_response_url AND
   (nullif(NEW.client_response_url,'') IS NULL OR OLD.mode<>'custom' OR NOT EXISTS(
    SELECT 1 FROM public.projects WHERE id=OLD.project_id AND client_id=auth.uid())) THEN
   RAISE EXCEPTION 'questionnaire_file_forbidden' USING ERRCODE='42501'; END IF;
 END IF;
 NEW.revision:=OLD.revision+1;
 NEW.updated_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.questionnaire_write_revision() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER questionnaire_revision BEFORE UPDATE ON public.project_questionnaires
 FOR EACH ROW EXECUTE FUNCTION public.questionnaire_write_revision();

CREATE OR REPLACE FUNCTION public.questionnaires_sync_telegram_epoch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN NEW.telegram_epoch:=0;RETURN NEW;END IF;
 IF NEW.restart_generation IS DISTINCT FROM OLD.restart_generation
  OR (OLD.is_completed IS TRUE AND NEW.is_completed IS FALSE)
  OR (OLD.designer_file_url IS NOT NULL AND NEW.designer_file_url IS NULL)
  OR (OLD.client_response_url IS NOT NULL AND NEW.client_response_url IS NULL) THEN
  NEW.telegram_epoch:=coalesce(OLD.telegram_epoch,0)+1;
 ELSE NEW.telegram_epoch:=coalesce(OLD.telegram_epoch,0);END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION public.questionnaire_create(p_project_id uuid,p_mode text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q public.project_questionnaires;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF NOT public.questionnaire_can_manage(p_project_id) THEN RAISE EXCEPTION 'questionnaire_manage_forbidden' USING ERRCODE='42501';END IF;
 IF p_mode IS NULL OR p_mode NOT IN ('default','custom') THEN RAISE EXCEPTION 'invalid_questionnaire_mode' USING ERRCODE='22023';END IF;
 PERFORM 1 FROM public.projects WHERE id=p_project_id FOR UPDATE;
 SELECT * INTO q FROM public.project_questionnaires WHERE project_id=p_project_id FOR UPDATE;
 IF FOUND THEN
  IF q.mode<>p_mode THEN
   IF coalesce(q.is_completed,false) OR (coalesce(q.answers,'{}')-'_selected_rooms')<>'{}'::jsonb
    OR q.designer_file_url IS NOT NULL OR q.client_response_url IS NOT NULL
    OR NOT EXISTS(SELECT 1 FROM public.questionnaire_restart_requests r WHERE r.questionnaire_id=q.id
     AND r.confirmed_at IS NOT NULL AND r.expected_revision+1=q.revision) THEN
    RAISE EXCEPTION 'questionnaire_restart_required' USING ERRCODE='22023';END IF;
   UPDATE public.project_questionnaires SET mode=p_mode WHERE id=q.id RETURNING * INTO q;
  END IF;
  RETURN to_jsonb(q); -- Repeated creation never changes existing answers or files.
 END IF;
 INSERT INTO public.project_questionnaires(project_id,mode,answers,current_step,is_completed)
  VALUES(p_project_id,p_mode,'{}',0,false) RETURNING * INTO q;
 RETURN to_jsonb(q);
END $$;

CREATE FUNCTION public.questionnaire_save_answers(p_questionnaire_id uuid,p_answers jsonb,p_step integer,p_complete boolean,p_expected_revision bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q public.project_questionnaires;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 SELECT * INTO q FROM public.project_questionnaires WHERE id=p_questionnaire_id FOR UPDATE;
 IF NOT FOUND OR NOT public.session_is_active() OR NOT public.can_view_project_tab(q.project_id,'QUESTIONNAIRE')
  OR NOT EXISTS(SELECT 1 FROM public.projects WHERE id=q.project_id AND client_id=auth.uid()) THEN
  RAISE EXCEPTION 'questionnaire_answers_forbidden' USING ERRCODE='42501';END IF;
 IF q.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'questionnaire_version_conflict' USING ERRCODE='40001';END IF;
 IF q.mode<>'default' OR q.is_completed THEN RAISE EXCEPTION 'questionnaire_restart_required' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text)>2000000
  OR p_step IS NULL OR p_step NOT BETWEEN 0 AND 2000 OR p_complete IS NULL THEN
  RAISE EXCEPTION 'invalid_questionnaire_answers' USING ERRCODE='22023';END IF;
 IF q.answers<>'{}'::jsonb AND p_answers='{}'::jsonb THEN RAISE EXCEPTION 'questionnaire_restart_required' USING ERRCODE='42501';END IF;
 UPDATE public.project_questionnaires SET answers=p_answers,current_step=p_step,is_completed=p_complete
  WHERE id=q.id RETURNING * INTO q;
 RETURN to_jsonb(q);
END $$;

CREATE FUNCTION public.questionnaire_request_restart(p_project_id uuid,p_expected_revision bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q public.project_questionnaires; r public.questionnaire_restart_requests;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF NOT public.questionnaire_can_manage(p_project_id) THEN RAISE EXCEPTION 'questionnaire_manage_forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO q FROM public.project_questionnaires WHERE project_id=p_project_id FOR UPDATE;
 IF NOT FOUND OR q.revision IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION 'questionnaire_version_conflict' USING ERRCODE='40001';END IF;
 UPDATE public.questionnaire_restart_requests SET cancelled_at=clock_timestamp()
  WHERE questionnaire_id=q.id AND requested_by=auth.uid() AND confirmed_at IS NULL AND cancelled_at IS NULL;
 INSERT INTO public.questionnaire_restart_requests(questionnaire_id,requested_by,session_id,expected_revision,snapshot)
  VALUES(q.id,auth.uid(),(auth.jwt()->>'session_id')::uuid,q.revision,to_jsonb(q)) RETURNING * INTO r;
 INSERT INTO public.activity_logs(project_id,user_id,action,entity_type,entity_id,details)
  VALUES(q.project_id,auth.uid(),'QUESTIONNAIRE_RESTART_REQUESTED','QUESTIONNAIRE',q.id::text,jsonb_build_object('requestId',r.id));
 RETURN jsonb_build_object('id',r.id,'expiresAt',r.expires_at);
END $$;

CREATE FUNCTION public.questionnaire_confirm_restart(p_request_id uuid,p_confirmation text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q public.project_questionnaires; r public.questionnaire_restart_requests;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF p_confirmation IS DISTINCT FROM 'ПЕРЕЗАПУСТИТЬ' THEN RAISE EXCEPTION 'questionnaire_confirmation_required' USING ERRCODE='22023';END IF;
 SELECT * INTO r FROM public.questionnaire_restart_requests WHERE id=p_request_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'questionnaire_restart_forbidden' USING ERRCODE='42501';END IF;
 -- Lock order is always questionnaire then request; no parallel destructive resets.
 SELECT * INTO q FROM public.project_questionnaires WHERE id=r.questionnaire_id FOR UPDATE;
 IF NOT FOUND OR NOT public.questionnaire_can_manage(q.project_id) OR r.requested_by<>auth.uid()
  OR r.session_id::text IS DISTINCT FROM auth.jwt()->>'session_id' THEN
  RAISE EXCEPTION 'questionnaire_restart_forbidden' USING ERRCODE='42501';END IF;
 SELECT * INTO r FROM public.questionnaire_restart_requests WHERE id=p_request_id FOR UPDATE;
 IF r.confirmed_at IS NOT NULL THEN RETURN to_jsonb(q);END IF; -- Retry never resets twice.
 IF r.cancelled_at IS NOT NULL OR r.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'questionnaire_request_expired' USING ERRCODE='22023';END IF;
 IF q.revision<>r.expected_revision THEN RAISE EXCEPTION 'questionnaire_version_conflict' USING ERRCODE='40001';END IF;
 UPDATE public.project_questionnaires SET mode='default',answers=CASE WHEN jsonb_typeof(answers->'_selected_rooms')='array'
   THEN jsonb_build_object('_selected_rooms',answers->'_selected_rooms') ELSE '{}'::jsonb END,current_step=0,is_completed=false,
  designer_file_url=NULL,client_response_url=NULL,restart_generation=restart_generation+1 WHERE id=q.id RETURNING * INTO q;
 UPDATE public.questionnaire_restart_requests SET confirmed_at=clock_timestamp() WHERE id=r.id;
 INSERT INTO public.activity_logs(project_id,user_id,action,entity_type,entity_id,details)
  VALUES(q.project_id,auth.uid(),'QUESTIONNAIRE_RESTART_CONFIRMED','QUESTIONNAIRE',q.id::text,jsonb_build_object('requestId',r.id,'generation',q.restart_generation));
 RETURN to_jsonb(q);
END $$;

REVOKE ALL ON FUNCTION public.questionnaire_create(uuid,text),public.questionnaire_save_answers(uuid,jsonb,integer,boolean,bigint),
 public.questionnaire_request_restart(uuid,bigint),public.questionnaire_confirm_restart(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.questionnaire_create(uuid,text),public.questionnaire_save_answers(uuid,jsonb,integer,boolean,bigint),
 public.questionnaire_request_restart(uuid,bigint),public.questionnaire_confirm_restart(uuid,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
