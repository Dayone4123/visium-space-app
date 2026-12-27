BEGIN;
ALTER TABLE public.file_versions ADD COLUMN IF NOT EXISTS procurement_calc_option_id text;

CREATE OR REPLACE FUNCTION public.procurement_calculation_option(p_version_id uuid,p_option_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.file_versions%ROWTYPE; f public.files%ROWTYPE;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 SELECT * INTO f FROM public.files WHERE id=(SELECT file_id FROM public.file_versions WHERE id=p_version_id) FOR UPDATE;
 IF NOT FOUND OR NOT public.session_is_active() OR f.material_kind<>'PROCUREMENT'
  OR NOT public.can_edit_project_tab(f.project_id,'PROCUREMENT') THEN RAISE EXCEPTION 'calculation_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.file_versions WHERE id=p_version_id FOR UPDATE;
 IF v.decision_status='approved' OR (v.id IS DISTINCT FROM f.current_version_id AND v.id IS DISTINCT FROM f.review_version_id)
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v.procurement_snapshot->'options') o WHERE o->>'id'=p_option_id)
  THEN RAISE EXCEPTION 'calculation_option_invalid' USING ERRCODE='22023'; END IF;
 UPDATE public.file_versions SET procurement_calc_option_id=p_option_id WHERE id=v.id;
END $$;
REVOKE ALL ON FUNCTION public.procurement_calculation_option(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_calculation_option(uuid,text) TO authenticated;

-- Shared images cannot enter deletion while any saved proposal/history references them.
CREATE OR REPLACE FUNCTION public.procurement_photo_is_referenced(p_file_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.file_versions photo JOIN public.files pf ON pf.id=photo.file_id
 JOIN public.file_versions proposal ON proposal.file_id<>pf.id
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(proposal.procurement_snapshot->'options','[]'::jsonb)) o
 WHERE photo.file_id=p_file_id AND o->>'photoVersionId'=photo.id::text)
 OR EXISTS(SELECT 1 FROM public.file_versions photo CROSS JOIN public.file_approval_events event
 CROSS JOIN LATERAL jsonb_array_elements(coalesce(event.procurement_snapshot->'options','[]'::jsonb)) o
 WHERE photo.file_id=p_file_id AND o->>'photoVersionId'=photo.id::text);
$$;
REVOKE ALL ON FUNCTION public.procurement_photo_is_referenced(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.procurement_photo_is_referenced(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.procurement_protect_photo() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' AND NOT EXISTS(SELECT 1 FROM public.projects WHERE id=OLD.project_id) THEN RETURN OLD; END IF;
 IF (TG_OP='DELETE' OR NEW.lifecycle_status::text<>'ACTIVE') AND public.procurement_photo_is_referenced(OLD.id)
  THEN RAISE EXCEPTION 'photo_used_by_procurement_history' USING ERRCODE='23503'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS procurement_protect_photo ON public.files;
CREATE TRIGGER procurement_protect_photo BEFORE UPDATE OF lifecycle_status OR DELETE ON public.files
 FOR EACH ROW EXECUTE FUNCTION public.procurement_protect_photo();

DO $$ DECLARE body text; BEGIN
 SELECT pg_get_functiondef('public.procurement_save(uuid,uuid,uuid,jsonb)'::regprocedure) INTO body;
 IF position('priceNeedsReview' in body)=0 THEN
  IF position('opts:=opts ||' in body)=0 THEN RAISE EXCEPTION 'unexpected_save'; END IF;
  body:=replace(body,'opts:=opts ||',
   'IF nullif(o->>''photoVersionId'','''') IS NOT NULL THEN
     PERFORM 1 FROM public.files photo WHERE photo.id=(SELECT file_id FROM public.file_versions WHERE id=(o->>''photoVersionId'')::uuid)
      AND photo.lifecycle_status::text=''ACTIVE'' FOR SHARE;
     IF NOT FOUND THEN RAISE EXCEPTION ''photo_unavailable'' USING ERRCODE=''42501''; END IF;
    END IF;
    opts:=opts ||');
  body:=replace(body,'''photoVersionId'',nullif(o->>''photoVersionId'','''')))',
   '''photoVersionId'',nullif(o->>''photoVersionId'',''''),''itemKey'',coalesce((
     SELECT coalesce(source_o->>''itemKey'',source.id::text||'':''||(source_o->>''id''))
     FROM public.file_versions source JOIN public.files sf ON sf.id=source.file_id
     CROSS JOIN LATERAL jsonb_array_elements(source.procurement_snapshot->''options'') source_o
     WHERE ((source.id::text=o->>''reuseVersionId'' AND source_o->>''id''=o->>''reuseOptionId'')
       OR (source.id=p_expected_version_id AND source.file_id=p_file_id AND source_o->>''id''=o->>''id''))
      AND sf.project_id=p_project_id AND sf.material_kind=''PROCUREMENT''
      AND public.can_view_project_tab(sf.project_id,sf.tab_id)
      AND source.procurement_snapshot->>''unit''=p_snapshot->>''unit''
      AND (source_o - ARRAY[''id'',''itemKey''])=(o - ARRAY[''id'',''itemKey'',''reuseVersionId'',''reuseOptionId''])
     LIMIT 1),gen_random_uuid()::text)))');
  body:=replace(body,'''options'',opts,''schema'',1',
   '''options'',opts,''priceNeedsReview'',coalesce((p_snapshot->>''priceNeedsReview'')::boolean,false),''schema'',1');
  EXECUTE body;
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.procurement_copy_rooms(p_version_id uuid,p_destinations jsonb)
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.file_versions%ROWTYPE; f public.files%ROWTYPE; d jsonb; o jsonb; opts jsonb; ids uuid[]:='{}'; room_name text;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 SELECT * INTO f FROM public.files WHERE id=(SELECT file_id FROM public.file_versions WHERE id=p_version_id) FOR UPDATE;
 IF NOT FOUND OR NOT public.session_is_active() OR f.material_kind<>'PROCUREMENT'
  OR NOT public.can_edit_project_tab(f.project_id,'PROCUREMENT') THEN RAISE EXCEPTION 'copy_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.file_versions WHERE id=p_version_id;
 IF jsonb_typeof(p_destinations) IS DISTINCT FROM 'array' OR jsonb_array_length(p_destinations) NOT BETWEEN 1 AND 30
  OR (SELECT count(DISTINCT value->>'roomId') FROM jsonb_array_elements(p_destinations))<>jsonb_array_length(p_destinations)
  THEN RAISE EXCEPTION 'invalid_destinations' USING ERRCODE='22023'; END IF;
 opts:='[]';
 FOR o IN SELECT value FROM jsonb_array_elements(v.procurement_snapshot->'options') LOOP
  opts:=opts||jsonb_build_array((o-ARRAY['id','itemKey'])||jsonb_build_object('id',gen_random_uuid()::text,'reuseVersionId',v.id::text,'reuseOptionId',o->>'id'));
 END LOOP;
 FOR d IN SELECT value FROM jsonb_array_elements(p_destinations) LOOP
  SELECT r->>'label' INTO room_name FROM public.project_questionnaires q,
   jsonb_array_elements(coalesce(q.answers->'_selected_rooms','[]')) r
   WHERE q.project_id=f.project_id AND r->>'id'=d->>'roomId';
  IF NOT FOUND THEN RAISE EXCEPTION 'room_not_in_project' USING ERRCODE='22023'; END IF;
  ids:=array_append(ids,public.procurement_save(f.project_id,NULL,NULL,jsonb_build_object(
   'name',v.procurement_snapshot->>'name','room',d->>'room','roomId',d->>'roomId',
   'quantity',d->'quantity','unit',v.procurement_snapshot->>'unit','options',opts,'priceNeedsReview',true)));
 END LOOP;
 RETURN ids;
END $$;
REVOKE ALL ON FUNCTION public.procurement_copy_rooms(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_copy_rooms(uuid,jsonb) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
