-- Cancelled uploads only. Saved proposals and approval snapshots remain protected.
BEGIN;
CREATE FUNCTION public.discard_temporary_procurement_photo(p_project_id uuid,p_file_id uuid,p_finalize boolean DEFAULT false) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f public.files%ROWTYPE; paths text[]; path text; owners uuid[];
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF NOT public.session_is_active() OR NOT public.can_edit_project_tab(p_project_id,'PROCUREMENT') THEN RAISE EXCEPTION 'photo_cleanup_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO f FROM public.files WHERE id=p_file_id FOR UPDATE;
 IF NOT FOUND THEN RETURN ARRAY[]::text[]; END IF;
 IF f.project_id<>p_project_id OR f.uploader_id IS DISTINCT FROM auth.uid()
  OR f.tab_id IS DISTINCT FROM 'PROCUREMENT' OR f.file_purpose IS DISTINCT FROM 'PRODUCT_PHOTO' OR f.type IS DISTINCT FROM 'image'
  OR f.review_version_id IS NOT NULL OR f.approval_status IS DISTINCT FROM 'pending'
  OR f.lifecycle_status::text NOT IN ('ACTIVE','PENDING_DELETION')
  OR (f.lifecycle_status::text='PENDING_DELETION' AND f.deletion_requested_by IS DISTINCT FROM auth.uid())
  OR EXISTS(SELECT 1 FROM public.file_versions v WHERE v.file_id=f.id AND (v.client_visible_at IS NOT NULL OR v.review_state<>'DRAFT'))
  OR public.procurement_photo_is_referenced(f.id) THEN
  RAISE EXCEPTION 'photo_not_temporary' USING ERRCODE='42501'; END IF;
 SELECT array_remove(ARRAY[p.client_id,p.designer_id,f.uploader_id],NULL) INTO owners FROM public.projects p WHERE p.id=p_project_id;
 SELECT coalesce(array_agg(DISTINCT s.path) FILTER(WHERE nullif(s.path,'') IS NOT NULL),ARRAY[]::text[]) INTO paths
 FROM (SELECT f.storage_path path UNION ALL SELECT f.thumbnail_storage_path
  UNION ALL SELECT storage_path FROM public.file_versions WHERE file_id=f.id
  UNION ALL SELECT thumbnail_storage_path FROM public.file_versions WHERE file_id=f.id) s;
 IF EXISTS(SELECT 1 FROM public.files other WHERE other.id<>f.id AND (other.storage_path=ANY(paths) OR other.thumbnail_storage_path=ANY(paths)))
  OR EXISTS(SELECT 1 FROM public.file_versions other WHERE other.file_id<>f.id AND (other.storage_path=ANY(paths) OR other.thumbnail_storage_path=ANY(paths)))
 THEN RAISE EXCEPTION 'photo_object_is_shared' USING ERRCODE='42501'; END IF;
 FOREACH path IN ARRAY paths LOOP
  IF path ~ '\.\.|\\|^/|//|[?#]' OR split_part(path,'/',2)<>'projects'
   OR split_part(path,'/',3)<>p_project_id::text OR split_part(path,'/',4)=''
   OR NOT (split_part(path,'/',1)=ANY(ARRAY(SELECT x::text FROM unnest(owners) x)))
  THEN RAISE EXCEPTION 'photo_path_invalid' USING ERRCODE='42501'; END IF;
 END LOOP;
 IF p_finalize THEN
  IF f.lifecycle_status::text<>'PENDING_DELETION' OR f.deletion_requested_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'photo_cleanup_not_prepared' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='project-files' AND name=ANY(paths)) THEN RAISE EXCEPTION 'photo_objects_not_removed' USING ERRCODE='42501'; END IF;
  DELETE FROM public.files WHERE id=f.id;
  INSERT INTO public.activity_logs(project_id,user_id,action,entity_type,entity_id,details)
  VALUES(p_project_id,auth.uid(),'DELETE','FILE',f.id::text,jsonb_build_object('operation','discard_temporary_product_photo'));
 ELSE
  UPDATE public.files SET lifecycle_status='PENDING_DELETION',deletion_requested_by=auth.uid() WHERE id=f.id;
 END IF;
 RETURN paths;
END $$;
REVOKE ALL ON FUNCTION public.discard_temporary_procurement_photo(uuid,uuid,boolean) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.discard_temporary_procurement_photo(uuid,uuid,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
