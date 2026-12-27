-- Additive organization metadata. No content, Storage paths or approvals are updated.
BEGIN;
CREATE TABLE public.project_drawing_types (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX project_drawing_types_name ON public.project_drawing_types(project_id,lower(btrim(name)));
CREATE TABLE public.drawing_classifications (
 file_id uuid PRIMARY KEY REFERENCES public.files(id) ON DELETE CASCADE,
 project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
 type_key text,
 room_ids text[] NOT NULL DEFAULT '{}',
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (cardinality(room_ids)<=100)
);
ALTER TABLE public.project_drawing_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_drawing_types FORCE ROW LEVEL SECURITY;
ALTER TABLE public.drawing_classifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drawing_classifications FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_drawing_types, public.drawing_classifications FROM anon,authenticated;
GRANT SELECT ON public.project_drawing_types, public.drawing_classifications TO authenticated;
CREATE POLICY drawing_types_read ON public.project_drawing_types FOR SELECT TO authenticated
 USING (public.session_is_active() AND public.can_view_project_tab(project_id,'DRAWINGS'));
-- The files RLS is applied to this EXISTS: invisible drafts cannot leak classification or room IDs.
CREATE POLICY drawing_classifications_read ON public.drawing_classifications FOR SELECT TO authenticated
 USING (public.session_is_active() AND EXISTS (SELECT 1 FROM public.files f WHERE f.id=file_id AND f.project_id=drawing_classifications.project_id));

CREATE FUNCTION public.add_project_drawing_type(p_project_id uuid,p_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result uuid;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 IF NOT public.session_is_active() OR NOT public.can_edit_project_tab(p_project_id,'DRAWINGS') THEN
  RAISE EXCEPTION 'drawing_forbidden' USING ERRCODE='42501'; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN
  RAISE EXCEPTION 'drawing_type_invalid' USING ERRCODE='22023'; END IF;
 INSERT INTO public.project_drawing_types(project_id,name) VALUES(p_project_id,btrim(p_name))
 ON CONFLICT(project_id,lower(btrim(name))) DO UPDATE SET name=project_drawing_types.name RETURNING id INTO result;
 RETURN result;
END $$;

CREATE FUNCTION public.classify_project_drawing(p_file_id uuid,p_type_key text,p_room_ids text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f public.files%ROWTYPE; r text; answers jsonb;
BEGIN
 PERFORM public.assert_vizium_client_write_allowed();
 SELECT * INTO f FROM public.files WHERE id=p_file_id FOR UPDATE;
 IF NOT FOUND OR f.tab_id<>'DRAWINGS' OR NOT public.session_is_active()
  OR NOT public.can_edit_project_tab(f.project_id,'DRAWINGS') THEN
  RAISE EXCEPTION 'drawing_forbidden' USING ERRCODE='42501'; END IF;
 IF p_type_key IS NOT NULL AND p_type_key NOT IN (
 'register','measurement','furniture','walls','structures','floor_heating','plumbing','flooring',
 'ceilings','lighting','lighting_groups','electrical','elevations_register','elevations')
 AND NOT EXISTS(SELECT 1 FROM public.project_drawing_types t WHERE t.project_id=f.project_id AND t.id::text=p_type_key)
 THEN RAISE EXCEPTION 'drawing_type_invalid' USING ERRCODE='22023'; END IF;
 IF p_room_ids IS NULL OR cardinality(p_room_ids)>100 THEN RAISE EXCEPTION 'drawing_rooms_invalid' USING ERRCODE='22023'; END IF;
 SELECT q.answers INTO answers FROM public.project_questionnaires q WHERE q.project_id=f.project_id;
 FOREACH r IN ARRAY p_room_ids LOOP
  IF r IS NULL OR NOT (
   EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(answers->'_selected_rooms','[]')) x WHERE x->>'id'=r)
   OR (left(r,6)='album:' AND (
    EXISTS(SELECT 1 FROM public.projects p WHERE p.id=f.project_id AND
      (to_jsonb(p)->'visualization_rooms' ? substring(r from 7) OR to_jsonb(p)->'layout_rooms' ? substring(r from 7) OR to_jsonb(p)->'drawing_rooms' ? substring(r from 7)))
    OR EXISTS(SELECT 1 FROM public.files x WHERE x.project_id=f.project_id AND x.room=substring(r from 7))
   ))) THEN RAISE EXCEPTION 'drawing_room_invalid' USING ERRCODE='22023'; END IF;
 END LOOP;
 INSERT INTO public.drawing_classifications(file_id,project_id,type_key,room_ids)
 VALUES(f.id,f.project_id,p_type_key,ARRAY(SELECT DISTINCT unnest(p_room_ids)))
 ON CONFLICT(file_id) DO UPDATE SET type_key=excluded.type_key,room_ids=excluded.room_ids,updated_at=now();
 INSERT INTO public.activity_logs(project_id,user_id,action,entity_type,entity_id,details)
 VALUES(f.project_id,auth.uid(),'UPDATE','FILE',f.id::text,jsonb_build_object('operation','drawing_classification'));
END $$;
REVOKE ALL ON FUNCTION public.add_project_drawing_type(uuid,text), public.classify_project_drawing(uuid,text,text[]) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.add_project_drawing_type(uuid,text), public.classify_project_drawing(uuid,text,text[]) TO authenticated;
COMMIT;
