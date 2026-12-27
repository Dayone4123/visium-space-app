BEGIN;
ALTER TABLE public.files ADD COLUMN IF NOT EXISTS file_purpose text NOT NULL DEFAULT 'DOCUMENT' CHECK(file_purpose IN ('DOCUMENT','PRODUCT_PHOTO'));
ALTER TABLE public.file_versions ADD COLUMN IF NOT EXISTS procurement_group_keys jsonb NOT NULL DEFAULT '{}';
-- Preserve objects and independent PDF/Excel documents. Previously attached images
-- in this tab are classified as photos; images from other tabs stay in their tab.
SET LOCAL request.jwt.claims='{"role":"service_role"}';
UPDATE public.files f SET file_purpose='PRODUCT_PHOTO' WHERE f.tab_id='PROCUREMENT' AND f.type='image' AND EXISTS(
 SELECT 1 FROM public.file_versions photo JOIN public.file_versions position ON position.procurement_snapshot IS NOT NULL
 CROSS JOIN LATERAL jsonb_array_elements(position.procurement_snapshot->'options') o
 WHERE photo.file_id=f.id AND o->>'photoVersionId'=photo.id::text);
SET LOCAL request.jwt.claims='';

CREATE OR REPLACE FUNCTION public.procurement_photo_as_document(p_file_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE f public.files%ROWTYPE;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 SELECT * INTO f FROM public.files WHERE id=p_file_id FOR UPDATE;
 IF NOT FOUND OR NOT public.session_is_active() OR f.tab_id<>'PROCUREMENT' OR f.type<>'image'
  OR NOT public.can_edit_project_tab(f.project_id,'PROCUREMENT') THEN RAISE EXCEPTION 'document_restore_forbidden' USING ERRCODE='42501'; END IF;
 UPDATE public.files SET file_purpose='DOCUMENT' WHERE id=f.id;
END $$;
REVOKE ALL ON FUNCTION public.procurement_photo_as_document(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_photo_as_document(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.procurement_read_snapshot(p_project_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.session_is_active() OR NOT public.can_view_project_tab(p_project_id,'PROCUREMENT') THEN
  RAISE EXCEPTION 'procurement_read_forbidden' USING ERRCODE='42501'; END IF;
 -- SECURITY INVOKER: both files and versions retain their client/draft RLS.
 -- All version and calculation fields are read in one statement snapshot.
 SELECT jsonb_build_object('projectName',p.name,'generatedAt',statement_timestamp(),'versions',coalesce(s.rows,'[]'::jsonb)) INTO result
 FROM public.projects p LEFT JOIN LATERAL (
  SELECT jsonb_agg(jsonb_build_object('id',v.id,'file_id',v.file_id,'sequence_no',v.sequence_no,
   'review_state',v.review_state,'procurement_snapshot',v.procurement_snapshot,
   'procurement_option_id',v.procurement_option_id,'procurement_calc_option_id',v.procurement_calc_option_id,
   'procurement_group_keys',v.procurement_group_keys,'uploaded_at',v.uploaded_at,
   'decision_status',v.decision_status,'decision_comment',v.decision_comment,'decided_at',v.decided_at,
   'content_sha256',v.content_sha256) ORDER BY v.sequence_no DESC,v.uploaded_at DESC) rows
  FROM public.file_versions v JOIN public.files f ON f.id=v.file_id
  WHERE f.project_id=p.id AND f.material_kind='PROCUREMENT' AND v.procurement_snapshot IS NOT NULL
 ) s ON true WHERE p.id=p_project_id;
 IF result IS NULL THEN RAISE EXCEPTION 'procurement_read_forbidden' USING ERRCODE='42501'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.procurement_read_snapshot(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_read_snapshot(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.procurement_link_identity(p_version_id uuid,p_option_id text,p_source_version_id uuid,p_source_option_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE target public.file_versions%ROWTYPE; source public.file_versions%ROWTYPE; f public.files%ROWTYPE; sf public.files%ROWTYPE; o jsonb; so jsonb; identity text;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF NOT public.session_is_active() THEN RAISE EXCEPTION 'identity_forbidden' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.files WHERE id IN(SELECT file_id FROM public.file_versions WHERE id IN(p_version_id,p_source_version_id)) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM public.file_versions WHERE id=p_version_id; SELECT * INTO source FROM public.file_versions WHERE id=p_source_version_id;
 SELECT * INTO f FROM public.files WHERE id=target.file_id; SELECT * INTO sf FROM public.files WHERE id=source.file_id;
 IF f.id IS NULL OR sf.id IS NULL OR f.id=sf.id OR f.material_kind<>'PROCUREMENT' OR sf.material_kind<>'PROCUREMENT'
  OR f.project_id<>sf.project_id OR NOT public.can_edit_project_tab(f.project_id,'PROCUREMENT')
  OR (target.id IS DISTINCT FROM f.current_version_id AND target.id IS DISTINCT FROM f.review_version_id)
  THEN RAISE EXCEPTION 'identity_forbidden' USING ERRCODE='42501'; END IF;
 SELECT value INTO o FROM jsonb_array_elements(target.procurement_snapshot->'options') WHERE value->>'id'=p_option_id;
 SELECT value INTO so FROM jsonb_array_elements(source.procurement_snapshot->'options') WHERE value->>'id'=p_source_option_id;
 IF o IS NULL OR so IS NULL OR o->>'model' IS DISTINCT FROM so->>'model'
  OR o->>'characteristics' IS DISTINCT FROM so->>'characteristics'
  OR target.procurement_snapshot->>'unit' IS DISTINCT FROM source.procurement_snapshot->>'unit'
  THEN RAISE EXCEPTION 'incompatible_product_identity' USING ERRCODE='22023'; END IF;
 identity:=coalesce(source.procurement_group_keys->>p_source_option_id,so->>'itemKey',source.id::text||':'||p_source_option_id);
 UPDATE public.file_versions SET procurement_group_keys=jsonb_set(procurement_group_keys,ARRAY[p_option_id],to_jsonb(identity)) WHERE id=target.id;
 UPDATE public.file_versions SET procurement_group_keys=jsonb_set(procurement_group_keys,ARRAY[p_source_option_id],to_jsonb(identity)) WHERE id=source.id;
 -- Identity metadata changes no proposal/decision snapshot, amount, hash or approval.
END $$;
REVOKE ALL ON FUNCTION public.procurement_link_identity(uuid,text,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_link_identity(uuid,text,uuid,text) TO authenticated;

DO $$ DECLARE body text; needle text; BEGIN
 SELECT pg_get_functiondef('public.procurement_save(uuid,uuid,uuid,jsonb)'::regprocedure) INTO body;
 needle:=$n$(source_o - ARRAY['id','itemKey'])=(o - ARRAY['id','itemKey','reuseVersionId','reuseOptionId'])$n$;
 IF position(needle in body)>0 THEN
  body:=replace(body,needle,$n$(source_o - ARRAY['id','itemKey','price','checkedAt','photoVersionId'])=(o - ARRAY['id','itemKey','reuseVersionId','reuseOptionId','price','checkedAt','photoVersionId'])$n$);
  body:=replace(body,$n$coalesce(source_o->>'itemKey',source.id::text||':'||(source_o->>'id'))$n$,
   $n$coalesce(source.procurement_group_keys->>(source_o->>'id'),source_o->>'itemKey',source.id::text||':'||(source_o->>'id'))$n$);
  EXECUTE body;
 END IF;
END $$;
COMMIT;
NOTIFY pgrst,'reload schema';
