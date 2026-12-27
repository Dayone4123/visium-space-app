BEGIN;
SET LOCAL request.jwt.claim.role='service_role';
-- Patch current definitions rather than restoring old copies of RPCs (voice,
-- permissions and previous compatibility fixes must remain intact).
DO $$ DECLARE signature text; definition text; old_sections text:='(''FINAL_PROJECT'',''OTHER'')';
BEGIN
 FOREACH signature IN ARRAY ARRAY[
 'public.publish_shared_document_before()', 'public.guard_shared_document_review()',
 'public.create_file_remark(uuid,text,uuid)', 'public.change_file_remark_status(uuid,text,uuid,text,uuid)',
 'public.record_file_version_decision(uuid,text,text)', 'public.submit_file_version_for_review(uuid)',
 'public.get_required_actions(uuid)', 'public.get_next_required_action(uuid)'] LOOP
  definition:=pg_get_functiondef(to_regprocedure(signature));
  IF definition IS NULL OR strpos(definition,old_sections)=0 THEN RAISE EXCEPTION 'measurement_guard_source_changed: %',signature; END IF;
  EXECUTE replace(definition,old_sections,'(''FINAL_PROJECT'',''OTHER'',''MEASUREMENTS'')');
 END LOOP;
 definition:=pg_get_functiondef('public.record_client_material_event(uuid,uuid,text,integer,integer)'::regprocedure);
 IF strpos(definition,'IF p_event IS NULL')=0 THEN RAISE EXCEPTION 'material_event_source_changed'; END IF;
 EXECUTE replace(definition,'IF p_event IS NULL',
 'IF f.tab_id=''MEASUREMENTS'' AND p_event=''FILE_ACKNOWLEDGED'' THEN RAISE EXCEPTION ''acknowledgement_not_supported_in_section'' USING ERRCODE=''42501''; END IF;
 IF p_event IS NULL');
END $$;

CREATE OR REPLACE FUNCTION public.publish_measurement_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target public.files; latest uuid;
BEGIN
 SELECT * INTO target FROM public.files WHERE id=NEW.file_id AND tab_id='MEASUREMENTS' FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 -- Keep already visible legacy measurements available. New visibility is granted
 -- only by the checked-object publisher; pending/failed updates cannot hide it.
 SELECT id INTO latest FROM public.file_versions WHERE file_id=target.id AND client_visible_at IS NOT NULL
  AND validation_status IN ('FORMAT_VERIFIED','SCREENED','LEGACY') ORDER BY sequence_no DESC LIMIT 1;
 IF latest IS NOT NULL AND target.review_version_id IS DISTINCT FROM latest THEN
  UPDATE public.files SET review_version_id=latest WHERE id=target.id;
 END IF;
 IF NEW.client_visible_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.client_visible_at IS NULL) THEN
  INSERT INTO public.activity_logs(organization_id,project_id,user_id,action,entity_type,entity_id,created_at,details)
  SELECT p.organization_id,p.id,coalesce(auth.uid(),NEW.uploader_id),'FILE_VERSION_PUBLISHED','FILE',target.id::text,clock_timestamp(),
   jsonb_build_object('name',NEW.name,'tabId','MEASUREMENTS','contentVersionId',NEW.id,'contentSequenceNo',NEW.sequence_no,'server_event_version',1)
  FROM public.projects p WHERE p.id=target.project_id;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.publish_measurement_after() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER measurement_publish_after AFTER INSERT OR UPDATE OF validation_status,content_sha256,storage_path ON public.file_versions
 FOR EACH ROW EXECUTE FUNCTION public.publish_measurement_after();
CREATE POLICY measurements_no_comments ON public.file_comments AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (NOT EXISTS(SELECT 1 FROM public.files WHERE id=file_comments.file_id AND tab_id='MEASUREMENTS'));

-- Publish existing checked measurements using the very same object/hash/size
-- validation as future uploads; do not invent submissions or approvals.
UPDATE public.file_versions v SET validation_status=v.validation_status FROM public.files f
 WHERE f.id=v.file_id AND f.tab_id='MEASUREMENTS' AND v.client_visible_at IS NULL
 AND v.validation_status IN ('FORMAT_VERIFIED','SCREENED') AND v.content_sha256 IS NOT NULL;
NOTIFY pgrst,'reload schema';
COMMIT;
