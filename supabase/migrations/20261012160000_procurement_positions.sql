-- Structured procurement is an extension of the existing material/version ledger.
-- No Storage format-verification status is assigned to JSON data.
BEGIN;
ALTER TABLE public.files ADD COLUMN IF NOT EXISTS material_kind text NOT NULL DEFAULT 'FILE';
ALTER TABLE public.file_versions ADD COLUMN IF NOT EXISTS procurement_snapshot jsonb;
ALTER TABLE public.file_versions ADD COLUMN IF NOT EXISTS procurement_option_id text;
ALTER TABLE public.file_approval_events ADD COLUMN IF NOT EXISTS procurement_snapshot jsonb;
ALTER TABLE public.file_approval_events ADD COLUMN IF NOT EXISTS procurement_option_id text;
ALTER TABLE public.file_versions DROP CONSTRAINT file_versions_origin_check;
ALTER TABLE public.file_versions ADD CONSTRAINT file_versions_origin_check
 CHECK (origin IN ('UPLOADED','MIGRATED_BASELINE','STRUCTURED'));

CREATE OR REPLACE FUNCTION public.procurement_validate(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE o jsonb; ids text[] := '{}';
BEGIN
 IF jsonb_typeof(p)<>'object' OR octet_length(p::text)>30000
  OR length(coalesce(p->>'name','')) NOT BETWEEN 1 AND 200
  OR length(coalesce(p->>'room','')) NOT BETWEEN 1 AND 200
  OR (p->>'quantity')::numeric<=0 OR (p->>'quantity') IS NULL
  OR (p->>'quantity')::numeric>1000000 OR round((p->>'quantity')::numeric,3)<>(p->>'quantity')::numeric
  OR p->>'unit' NOT IN ('шт.','м','м²') OR p->>'unit' IS NULL
  OR (p->>'unit'='шт.' AND (p->>'quantity')::numeric<>trunc((p->>'quantity')::numeric))
  OR jsonb_typeof(p->'options') IS DISTINCT FROM 'array'
  OR jsonb_array_length(p->'options') NOT BETWEEN 1 AND 10 THEN
  RAISE EXCEPTION 'invalid_procurement_payload' USING ERRCODE='22023';
 END IF;
 FOR o IN SELECT value FROM jsonb_array_elements(p->'options') LOOP
  IF length(coalesce(o->>'id','')) NOT BETWEEN 1 AND 100 OR o->>'id'=ANY(ids)
   OR length(coalesce(o->>'model','')) NOT BETWEEN 1 AND 200
   OR length(coalesce(o->>'characteristics',''))>2000
   OR (o->>'price' IS NOT NULL AND ((o->>'price')::numeric<0 OR (o->>'price')::numeric>100000000
    OR round((o->>'price')::numeric,2)<>(o->>'price')::numeric))
   OR (o->>'price' IS NOT NULL AND nullif(o->>'checkedAt','') IS NULL)
   OR (coalesce(o->>'link','')<>'' AND o->>'link' !~ '^https?://') THEN
   RAISE EXCEPTION 'invalid_procurement_option' USING ERRCODE='22023';
  END IF;
  IF o->>'price' IS NOT NULL THEN PERFORM (o->>'checkedAt')::date; END IF;
  ids:=array_append(ids,o->>'id');
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.procurement_validate(jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.procurement_save(
 p_project_id uuid,p_file_id uuid,p_expected_version_id uuid,p_snapshot jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $$
DECLARE f public.files%ROWTYPE; vid uuid; o jsonb; normalized jsonb; opts jsonb := '[]'; n integer;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF NOT public.session_is_active() OR NOT public.can_edit_project_tab(p_project_id,'PROCUREMENT') THEN
  RAISE EXCEPTION 'procurement_edit_forbidden' USING ERRCODE='42501'; END IF;
 PERFORM public.procurement_validate(p_snapshot);
 -- Explicit public-field whitelist: no accidental publication of internal metadata.
 FOR o IN SELECT value FROM jsonb_array_elements(p_snapshot->'options') LOOP
  IF nullif(o->>'photoVersionId','') IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.file_versions v JOIN public.files photo ON photo.id=v.file_id
   WHERE v.id=(o->>'photoVersionId')::uuid AND photo.project_id=p_project_id
    AND v.type='image' AND v.client_visible_at IS NOT NULL
    AND public.can_view_project_tab(photo.project_id,photo.tab_id)
  ) THEN RAISE EXCEPTION 'photo_must_be_published_in_project' USING ERRCODE='42501'; END IF;
  opts:=opts || jsonb_build_array(jsonb_build_object('id',o->>'id','model',o->>'model',
   'characteristics',coalesce(o->>'characteristics',''),'price',(o->>'price')::numeric,
   'checkedAt',nullif(o->>'checkedAt',''),'link',coalesce(o->>'link',''),
   'photoVersionId',nullif(o->>'photoVersionId','')));
 END LOOP;
 normalized:=jsonb_build_object('name',btrim(p_snapshot->>'name'),'room',btrim(p_snapshot->>'room'),
  'quantity',(p_snapshot->>'quantity')::numeric,'unit',p_snapshot->>'unit','options',opts,'schema',1);
 IF p_file_id IS NULL THEN
  INSERT INTO public.files(project_id,name,url,type,tab_id,uploader_id,upload_date,version,
   approval_status,material_kind) VALUES(p_project_id,normalized->>'name','','other','PROCUREMENT',
   auth.uid(),clock_timestamp(),1,'pending','PROCUREMENT') RETURNING * INTO f;
  SELECT current_version_id INTO vid FROM public.files WHERE id=f.id;
 ELSE
  SELECT * INTO f FROM public.files WHERE id=p_file_id FOR UPDATE;
  IF NOT FOUND OR f.project_id<>p_project_id OR f.material_kind<>'PROCUREMENT' THEN
   RAISE EXCEPTION 'position_not_found' USING ERRCODE='42501'; END IF;
  IF f.current_version_id IS DISTINCT FROM p_expected_version_id THEN
   RAISE EXCEPTION 'content_version_conflict' USING ERRCODE='22023'; END IF;
  SELECT coalesce(max(sequence_no),0)+1 INTO n FROM public.file_versions WHERE file_id=f.id;
  INSERT INTO public.file_versions(file_id,sequence_no,origin,name,url,type,uploader_id,validation_status)
   VALUES(f.id,n,'STRUCTURED',normalized->>'name','','other',auth.uid(),'PENDING') RETURNING id INTO vid;
  UPDATE public.files SET current_version_id=vid WHERE id=f.id;
 END IF;
 UPDATE public.file_versions SET origin='STRUCTURED',procurement_snapshot=normalized,
  content_sha256=encode(digest(normalized::text,'sha256'),'hex') WHERE id=vid;
 RETURN vid;
END $$;

CREATE OR REPLACE FUNCTION public.procurement_submit(p_version_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.file_versions%ROWTYPE; f public.files%ROWTYPE;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 SELECT * INTO f FROM public.files WHERE id=(SELECT file_id FROM public.file_versions WHERE id=p_version_id) FOR UPDATE;
 IF NOT FOUND OR NOT public.session_is_active() OR f.material_kind<>'PROCUREMENT'
  OR NOT public.can_edit_project_tab(f.project_id,'PROCUREMENT') THEN
  RAISE EXCEPTION 'procurement_submit_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.file_versions WHERE id=p_version_id FOR UPDATE;
 IF f.current_version_id IS DISTINCT FROM v.id THEN RAISE EXCEPTION 'content_version_conflict' USING ERRCODE='22023'; END IF;
 IF v.review_state='SUBMITTED' THEN RETURN; END IF;
 IF v.review_state<>'DRAFT' THEN RAISE EXCEPTION 'create_new_proposal' USING ERRCODE='22023'; END IF;
 PERFORM public.procurement_validate(v.procurement_snapshot);
 UPDATE public.file_versions SET review_state='SUPERSEDED',superseded_at=clock_timestamp()
  WHERE id=f.review_version_id AND review_state='SUBMITTED';
 UPDATE public.file_versions SET review_state='SUBMITTED',client_visible_at=clock_timestamp(),
  submitted_for_review_at=clock_timestamp(),submitted_by=auth.uid() WHERE id=v.id;
 UPDATE public.files SET review_version_id=v.id,approval_status='pending',client_comment=NULL,
  name=v.name,version=v.sequence_no WHERE id=f.id;
 INSERT INTO public.activity_logs(project_id,user_id,action,entity_type,entity_id,details)
  VALUES(f.project_id,auth.uid(),'PROCUREMENT_SUBMITTED','FILE',f.id::text,jsonb_build_object('versionId',v.id));
END $$;

CREATE OR REPLACE FUNCTION public.procurement_decide(p_version_id uuid,p_option_id text,p_replace boolean,p_comment text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.file_versions%ROWTYPE; f public.files%ROWTYPE; result jsonb;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 SELECT * INTO f FROM public.files WHERE id=(SELECT file_id FROM public.file_versions WHERE id=p_version_id) FOR UPDATE;
 IF NOT FOUND OR f.material_kind<>'PROCUREMENT' OR NOT public.session_is_active()
  OR NOT public.can_view_project_tab(f.project_id,'PROCUREMENT')
  OR NOT EXISTS(SELECT 1 FROM public.projects WHERE id=f.project_id AND client_id=auth.uid()) THEN
  RAISE EXCEPTION 'procurement_decision_forbidden' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.file_versions WHERE id=p_version_id FOR UPDATE;
 IF v.review_state='DECIDED' AND v.procurement_option_id IS NOT DISTINCT FROM p_option_id
  AND v.decision_status=(CASE WHEN p_replace THEN 'edits' ELSE 'approved' END)
  AND coalesce(v.decision_comment,'')=coalesce(nullif(btrim(p_comment),''),'') THEN
  RETURN jsonb_build_object('repeated',true); END IF;
 IF f.review_version_id IS DISTINCT FROM v.id OR v.review_state<>'SUBMITTED' THEN
  RAISE EXCEPTION 'review_version_superseded' USING ERRCODE='22023'; END IF;
 IF p_replace THEN
  IF nullif(btrim(p_comment),'') IS NULL THEN RAISE EXCEPTION 'replacement_comment_required' USING ERRCODE='22023'; END IF;
 ELSE
  IF p_option_id IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v.procurement_snapshot->'options') o WHERE o->>'id'=p_option_id) THEN
   RAISE EXCEPTION 'select_published_option' USING ERRCODE='22023'; END IF;
 END IF;
 UPDATE public.file_versions SET procurement_option_id=CASE WHEN p_replace THEN NULL ELSE p_option_id END WHERE id=v.id;
 result:=public.record_file_version_decision(v.id,CASE WHEN p_replace THEN 'edits' ELSE 'approved' END,p_comment);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.procurement_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.procurement_snapshot IS NOT NULL AND (
  NEW.procurement_snapshot IS DISTINCT FROM OLD.procurement_snapshot
  OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256
  OR NEW.file_id IS DISTINCT FROM OLD.file_id OR NEW.origin IS DISTINCT FROM OLD.origin
 ) THEN
  RAISE EXCEPTION 'proposal_snapshot_immutable' USING ERRCODE='42501'; END IF;
 IF OLD.procurement_snapshot IS NOT NULL AND NEW.decision_status='approved'
  AND NEW.procurement_option_id IS NULL THEN
  RAISE EXCEPTION 'select_published_option' USING ERRCODE='22023'; END IF;
 IF NEW.procurement_snapshot IS NOT NULL AND NEW.decision_status='edits'
  AND nullif(btrim(NEW.decision_comment),'') IS NULL THEN
  RAISE EXCEPTION 'replacement_comment_required' USING ERRCODE='22023'; END IF;
 IF OLD.review_state='DECIDED' AND OLD.procurement_snapshot IS NOT NULL
  AND NEW.procurement_option_id IS DISTINCT FROM OLD.procurement_option_id THEN
  RAISE EXCEPTION 'decision_snapshot_immutable' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER procurement_guard BEFORE UPDATE ON public.file_versions FOR EACH ROW EXECUTE FUNCTION public.procurement_guard();

CREATE OR REPLACE FUNCTION public.procurement_ledger_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 SELECT procurement_snapshot,procurement_option_id INTO NEW.procurement_snapshot,NEW.procurement_option_id
  FROM public.file_versions WHERE id=NEW.file_version_id;
 RETURN NEW;
END $$;
CREATE TRIGGER procurement_ledger_snapshot BEFORE INSERT ON public.file_approval_events
 FOR EACH ROW EXECUTE FUNCTION public.procurement_ledger_snapshot();

-- Structured proposals have no unscanned Storage object; file RLS still checks project membership.
DROP POLICY files_content_validation_select ON public.files;
CREATE POLICY files_content_validation_select ON public.files AS RESTRICTIVE FOR SELECT TO authenticated
 USING (content_validation_status IN ('FORMAT_VERIFIED','SCREENED','LEGACY') OR uploader_id=auth.uid()
  OR public.is_platform_admin() OR (material_kind='PROCUREMENT' AND
   (review_version_id IS NOT NULL OR public.can_edit_project_tab(project_id,'PROCUREMENT'))));
REVOKE ALL ON FUNCTION public.procurement_save(uuid,uuid,uuid,jsonb),public.procurement_submit(uuid),
 public.procurement_decide(uuid,text,boolean,text),public.procurement_ledger_snapshot(),public.procurement_guard() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.procurement_save(uuid,uuid,uuid,jsonb),public.procurement_submit(uuid),
 public.procurement_decide(uuid,text,boolean,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
