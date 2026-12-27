BEGIN;
CREATE OR REPLACE FUNCTION public.procurement_library_projects(p_context uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor public.profiles%ROWTYPE; result jsonb;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=auth.uid();
 IF NOT public.session_is_active() OR actor.role::text IS DISTINCT FROM 'DESIGNER'
  OR (p_context IS NOT NULL AND NOT public.procurement_library_source_allowed(p_context,p_context))
  THEN RAISE EXCEPTION 'library_forbidden' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) ORDER BY p.name,p.id),'[]') INTO result
 FROM public.projects p WHERE public.can_edit_project_tab(p.id,'PROCUREMENT') AND public.can_view_project_tab(p.id,'PROCUREMENT')
 AND ((actor.organization_id IS NOT NULL AND p.organization_id=actor.organization_id)
 OR (actor.organization_id IS NULL AND p.organization_id IS NULL AND p.designer_id=actor.id))
 AND (p_context IS NULL OR public.procurement_library_source_allowed(p_context,p.id));
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.procurement_library_browse(p_context uuid DEFAULT NULL,p_project_id uuid DEFAULT NULL,
 p_query text DEFAULT '',p_order text DEFAULT 'new',p_priced boolean DEFAULT false,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET statement_timeout='5s' AS $$
DECLARE allowed jsonb; result jsonb;
BEGIN
 allowed:=public.procurement_library_projects(p_context);
 IF length(coalesce(p_query,''))>200 OR p_offset IS NULL OR p_offset<0 OR p_order NOT IN ('new','name','price','price-desc')
 THEN RAISE EXCEPTION 'invalid_library_query' USING ERRCODE='22023'; END IF;
 IF p_project_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(allowed) a WHERE a->>'id'=p_project_id::text)
 THEN RAISE EXCEPTION 'library_project_forbidden' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(row_data ORDER BY row_number),'[]') INTO result FROM (
  SELECT row_number() OVER(ORDER BY
    CASE WHEN p_order='name' THEN lower(v.procurement_snapshot->>'name') END,
    CASE WHEN p_order='price' THEN (o->>'price')::numeric END ASC NULLS LAST,
    CASE WHEN p_order='price-desc' THEN (o->>'price')::numeric END DESC NULLS LAST,
    v.uploaded_at DESC,v.id,o->>'id') row_number,
   jsonb_build_object('projectId',p.id,'projectName',p.name,'versionId',v.id,'fileId',f.id,
   'name',v.procurement_snapshot->>'name','unit',v.procurement_snapshot->>'unit','option',jsonb_build_object(
    'id',o->>'id','model',o->>'model','characteristics',o->>'characteristics','price',o->'price',
    'checkedAt',o->'checkedAt','link',o->>'link','photoVersionId',o->'photoVersionId')) row_data
  FROM public.projects p JOIN public.files f ON f.project_id=p.id
  JOIN LATERAL(SELECT candidate.* FROM public.file_versions candidate WHERE candidate.id IN(f.current_version_id,f.review_version_id)
   ORDER BY candidate.sequence_no DESC LIMIT 1) v ON true
  CROSS JOIN LATERAL jsonb_array_elements(v.procurement_snapshot->'options') o
  WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(allowed) a WHERE a->>'id'=p.id::text)
   AND (p_project_id IS NULL OR p.id=p_project_id) AND f.material_kind='PROCUREMENT' AND f.lifecycle_status::text='ACTIVE'
   AND (NOT p_priced OR o->>'price' IS NOT NULL)
   AND strpos(lower(coalesce(v.procurement_snapshot->>'name','')||' '||coalesce(o->>'model','')||' '||coalesce(o->>'link','')),lower(coalesce(p_query,'')))>0
  ORDER BY row_number LIMIT 30 OFFSET p_offset
 ) entries;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.procurement_library_projects(uuid),public.procurement_library_browse(uuid,uuid,text,text,boolean,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_library_projects(uuid),public.procurement_library_browse(uuid,uuid,text,text,boolean,integer) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
