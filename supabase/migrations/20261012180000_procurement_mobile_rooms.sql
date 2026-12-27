BEGIN;
CREATE OR REPLACE FUNCTION public.procurement_validate(p jsonb) RETURNS void
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE o jsonb; ids text[] := '{}';
BEGIN
 IF jsonb_typeof(p)<>'object' OR octet_length(p::text)>30000
  OR length(coalesce(p->>'name','')) NOT BETWEEN 1 AND 200
  OR length(coalesce(p->>'room','')) NOT BETWEEN 1 AND 200
  OR (p->>'quantity')::numeric<=0 OR (p->>'quantity') IS NULL
  OR (p->>'quantity')::numeric>1000000 OR round((p->>'quantity')::numeric,3)<>(p->>'quantity')::numeric
  OR p->>'unit' NOT IN ('шт.','комплект','м','пог. м','м²') OR p->>'unit' IS NULL
  OR (p->>'unit' IN ('шт.','комплект') AND (p->>'quantity')::numeric<>trunc((p->>'quantity')::numeric))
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
   RAISE EXCEPTION 'invalid_procurement_option' USING ERRCODE='22023'; END IF;
  IF o->>'price' IS NOT NULL THEN PERFORM (o->>'checkedAt')::date; END IF;
  ids:=array_append(ids,o->>'id');
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.procurement_validate(jsonb) FROM PUBLIC,anon,authenticated;

-- Same source, IDs and shape used by QuestionnaireWizard; no separate room registry.
CREATE OR REPLACE FUNCTION public.add_project_brief_room(p_project_id uuid,p_type text,p_label text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q public.project_questionnaires%ROWTYPE; rooms jsonb; next_id text; max_count int; count_type int;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF NOT public.session_is_active() OR NOT public.can_edit_project_tab(p_project_id,'QUESTIONNAIRE')
  OR NOT public.can_edit_project_tab(p_project_id,'PROCUREMENT') THEN
  RAISE EXCEPTION 'room_edit_forbidden' USING ERRCODE='42501'; END IF;
 IF length(coalesce(p_label,''))>120 THEN RAISE EXCEPTION 'room_label_too_long' USING ERRCODE='22023'; END IF;
 max_count:=CASE p_type WHEN 'hallway' THEN 2 WHEN 'kitchen_living' THEN 2 WHEN 'kitchen' THEN 2
  WHEN 'dining' THEN 2 WHEN 'living_room' THEN 2 WHEN 'bedroom' THEN 5 WHEN 'kids_room' THEN 5
  WHEN 'bathroom' THEN 6 WHEN 'wardrobe_room' THEN 4 WHEN 'office' THEN 2 WHEN 'laundry' THEN 2
  WHEN 'stairs' THEN 2 WHEN 'terrace' THEN 4 WHEN 'other' THEN 6 ELSE NULL END;
 IF max_count IS NULL OR (p_type='other' AND nullif(btrim(p_label),'') IS NULL) THEN
  RAISE EXCEPTION 'invalid_room' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.projects WHERE id=p_project_id FOR UPDATE;
 SELECT * INTO q FROM public.project_questionnaires WHERE project_id=p_project_id FOR UPDATE;
 IF NOT FOUND THEN
  INSERT INTO public.project_questionnaires(project_id,mode,answers,current_step,is_completed)
   VALUES(p_project_id,'default','{}',0,false) RETURNING * INTO q;
 END IF;
 rooms:=coalesce(q.answers->'_selected_rooms','[]'::jsonb);
 IF jsonb_typeof(rooms)<>'array' THEN RAISE EXCEPTION 'invalid_existing_rooms' USING ERRCODE='22023'; END IF;
 -- Repeated request for a labelled room is idempotent; ambiguous existing matches fail.
 IF nullif(btrim(p_label),'') IS NOT NULL THEN
  SELECT count(*),min(r->>'id') INTO count_type,next_id FROM jsonb_array_elements(rooms) r
   WHERE r->>'type'=p_type AND lower(btrim(r->>'label'))=lower(btrim(p_label));
  IF count_type>1 THEN RAISE EXCEPTION 'ambiguous_room' USING ERRCODE='22023'; END IF;
  IF count_type=1 THEN RETURN next_id; END IF;
 END IF;
 SELECT count(*) INTO count_type FROM jsonb_array_elements(rooms) r WHERE r->>'type'=p_type;
 IF count_type>=max_count THEN RAISE EXCEPTION 'room_limit_reached' USING ERRCODE='22023'; END IF;
 next_id:=p_type||'_'||gen_random_uuid()::text;
 UPDATE public.project_questionnaires SET answers=jsonb_set(coalesce(answers,'{}'::jsonb),'{_selected_rooms}',
  rooms||jsonb_build_array(jsonb_build_object('id',next_id,'type',p_type,'label',btrim(coalesce(p_label,'')),'index',count_type+1))),
  updated_at=clock_timestamp() WHERE id=q.id;
 RETURN next_id;
END $$;
REVOKE ALL ON FUNCTION public.add_project_brief_room(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.add_project_brief_room(uuid,text,text) TO authenticated;

-- Extend the existing save function with a validated shared-room reference.
DO $$
DECLARE body text;
BEGIN
 SELECT pg_get_functiondef('public.procurement_save(uuid,uuid,uuid,jsonb)'::regprocedure) INTO body;
 IF position('''roomId''' in body)=0 THEN
  body:=replace(body,'PERFORM public.procurement_validate(p_snapshot);',
   'PERFORM public.procurement_validate(p_snapshot);
    IF nullif(p_snapshot->>''roomId'','''') IS NOT NULL AND NOT EXISTS(
     SELECT 1 FROM public.project_questionnaires q, jsonb_array_elements(coalesce(q.answers->''_selected_rooms'',''[]''::jsonb)) r
     WHERE q.project_id=p_project_id AND r->>''id''=p_snapshot->>''roomId''
    ) THEN RAISE EXCEPTION ''room_not_in_project'' USING ERRCODE=''22023''; END IF;');
  body:=replace(body,'''quantity'',(p_snapshot->>''quantity'')::numeric',
   '''roomId'',nullif(p_snapshot->>''roomId'',''''),''quantity'',(p_snapshot->>''quantity'')::numeric');
  EXECUTE body;
 END IF;
END $$;
COMMIT;
NOTIFY pgrst,'reload schema';
