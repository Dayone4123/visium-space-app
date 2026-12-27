BEGIN;
-- A private live library over existing proposals; never exposes decisions or room data.
CREATE OR REPLACE FUNCTION public.procurement_library(p_project_id uuid,p_query text DEFAULT '',p_all boolean DEFAULT true,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp SET statement_timeout='5s' AS $$
DECLARE target public.projects%ROWTYPE; result jsonb;
BEGIN
 SELECT * INTO target FROM public.projects WHERE id=p_project_id;
 IF NOT FOUND OR NOT public.session_is_active()
  OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role::text='DESIGNER')
  OR NOT public.can_edit_project_tab(p_project_id,'PROCUREMENT') THEN
  RAISE EXCEPTION 'library_forbidden' USING ERRCODE='42501';
 END IF;
 IF length(coalesce(p_query,''))>200 OR p_offset<0 OR p_offset>10000 THEN
  RAISE EXCEPTION 'invalid_library_query' USING ERRCODE='22023'; END IF;
 SELECT coalesce(jsonb_agg(row_data ORDER BY uploaded_at DESC,vid,oid),'[]') INTO result FROM (
  SELECT v.uploaded_at,v.id vid,o->>'id' oid,jsonb_build_object(
   'projectId',p.id,'projectName',p.name,'versionId',v.id,'name',v.procurement_snapshot->>'name',
   'unit',v.procurement_snapshot->>'unit','option',jsonb_build_object(
    'id',o->>'id','model',o->>'model','characteristics',o->>'characteristics',
    'price',o->'price','checkedAt',o->'checkedAt','link',o->>'link',
    'photoVersionId',o->'photoVersionId')) row_data
  FROM public.projects p JOIN public.files f ON f.project_id=p.id
  JOIN LATERAL (SELECT candidate.* FROM public.file_versions candidate
    WHERE candidate.id IN (f.review_version_id,f.current_version_id)
    ORDER BY candidate.sequence_no DESC LIMIT 1) v ON true
  CROSS JOIN LATERAL jsonb_array_elements(v.procurement_snapshot->'options') o
  WHERE f.material_kind='PROCUREMENT' AND f.lifecycle_status::text='ACTIVE'
   AND (p_all OR p.id=target.id)
   AND ((target.organization_id IS NOT NULL AND p.organization_id=target.organization_id)
     OR (target.organization_id IS NULL AND p.organization_id IS NULL AND p.designer_id=target.designer_id))
   AND public.can_edit_project_tab(p.id,'PROCUREMENT')
   AND public.can_view_project_tab(p.id,'PROCUREMENT')
   AND strpos(lower(coalesce(v.procurement_snapshot->>'name','')||' '||coalesce(o->>'model','')||' '||coalesce(o->>'link','')),lower(coalesce(p_query,'')))>0
  ORDER BY v.uploaded_at DESC,v.id,o->>'id' LIMIT 30 OFFSET p_offset
 ) entries;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.procurement_library(uuid,text,boolean,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_library(uuid,text,boolean,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.procurement_library_source_allowed(p_target uuid,p_source uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT public.session_is_active() AND EXISTS(
 SELECT 1 FROM public.projects t JOIN public.projects s ON s.id=p_source
 JOIN public.profiles a ON a.id=auth.uid() AND a.role::text='DESIGNER'
 WHERE t.id=p_target AND public.can_edit_project_tab(t.id,'PROCUREMENT')
 AND public.can_edit_project_tab(s.id,'PROCUREMENT') AND public.can_view_project_tab(s.id,'PROCUREMENT')
 AND ((t.organization_id IS NOT NULL AND t.organization_id=s.organization_id)
 OR (t.organization_id IS NULL AND s.organization_id IS NULL AND t.designer_id=s.designer_id)))
$$;
REVOKE ALL ON FUNCTION public.procurement_library_source_allowed(uuid,uuid) FROM PUBLIC,anon,authenticated;
DO $$ DECLARE body text; needle text:='sf.project_id=p_project_id AND sf.material_kind'; BEGIN
 SELECT pg_get_functiondef('public.procurement_save(uuid,uuid,uuid,jsonb)'::regprocedure) INTO body;
 IF position(needle in body)=0 THEN RAISE EXCEPTION 'unexpected_procurement_save_definition'; END IF;
 body:=replace(body,needle,'(sf.project_id=p_project_id OR public.procurement_library_source_allowed(p_project_id,sf.project_id)) AND sf.material_kind');
 EXECUTE body;
END $$;
COMMIT;
NOTIFY pgrst,'reload schema';
