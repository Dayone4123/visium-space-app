BEGIN;
DO $$
DECLARE body text; needle text := 'AND v.type=''image'' AND v.client_visible_at IS NOT NULL';
BEGIN
 SELECT pg_get_functiondef('public.procurement_save(uuid,uuid,uuid,jsonb)'::regprocedure) INTO body;
 IF position('photo_not_verified_or_accessible' in body)=0 THEN
  IF position(needle in body)=0 THEN RAISE EXCEPTION 'unexpected_procurement_save_definition'; END IF;
  body:=replace(body,needle,'AND v.type=''image'' AND (v.client_visible_at IS NOT NULL OR
    (v.review_state=''DRAFT'' AND v.validation_status IN (''FORMAT_VERIFIED'',''SCREENED'')
     AND v.content_sha256 IS NOT NULL AND public.can_edit_project_tab(photo.project_id,photo.tab_id)))');
  body:=replace(body,'photo_must_be_published_in_project','photo_not_verified_or_accessible');
  EXECUTE body;
 END IF;
 SELECT pg_get_functiondef('public.procurement_submit(uuid)'::regprocedure) INTO body;
 IF position('photo_not_verified_at_submit' in body)=0 THEN
  needle:='DECLARE v public.file_versions%ROWTYPE; f public.files%ROWTYPE;';
  IF position(needle in body)=0 OR position('PERFORM public.procurement_validate(v.procurement_snapshot);' in body)=0 THEN
   RAISE EXCEPTION 'unexpected_procurement_submit_definition'; END IF;
  body:=replace(body,needle,needle||' photo_id uuid; photo_file public.files%ROWTYPE; pv public.file_versions%ROWTYPE;');
  body:=replace(body,'PERFORM public.procurement_validate(v.procurement_snapshot);',
   'PERFORM public.procurement_validate(v.procurement_snapshot);
    -- Deterministic locks. Publication occurs atomically with the explicit proposal send.
    FOR photo_id IN SELECT DISTINCT (o->>''photoVersionId'')::uuid
     FROM jsonb_array_elements(v.procurement_snapshot->''options'') o
     WHERE nullif(o->>''photoVersionId'','''') IS NOT NULL ORDER BY 1 LOOP
      SELECT * INTO photo_file FROM public.files WHERE id=(SELECT file_id FROM public.file_versions WHERE id=photo_id) FOR UPDATE;
      IF NOT FOUND OR photo_file.project_id<>f.project_id
       OR NOT public.can_view_project_tab(photo_file.project_id,photo_file.tab_id) THEN
        RAISE EXCEPTION ''photo_not_verified_at_submit'' USING ERRCODE=''42501''; END IF;
      SELECT * INTO pv FROM public.file_versions WHERE id=photo_id FOR UPDATE;
      IF NOT FOUND OR pv.type<>''image'' THEN RAISE EXCEPTION ''photo_not_verified_at_submit'' USING ERRCODE=''42501''; END IF;
      IF pv.client_visible_at IS NULL THEN
       IF pv.review_state<>''DRAFT'' OR pv.validation_status NOT IN (''FORMAT_VERIFIED'',''SCREENED'')
        OR pv.content_sha256 IS NULL OR NOT public.can_edit_project_tab(photo_file.project_id,photo_file.tab_id) THEN
         RAISE EXCEPTION ''photo_not_verified_at_submit'' USING ERRCODE=''42501''; END IF;
       UPDATE public.file_versions SET client_visible_at=clock_timestamp() WHERE id=photo_id;
       UPDATE public.files SET review_version_id=coalesce(review_version_id,photo_id) WHERE id=photo_file.id;
       -- Attachment visibility is not an invented approval; no independent review action.
      END IF;
    END LOOP;');
  EXECUTE body;
 END IF;
END $$;
COMMIT;
NOTIFY pgrst,'reload schema';
