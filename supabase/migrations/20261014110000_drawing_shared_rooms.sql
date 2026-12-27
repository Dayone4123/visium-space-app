-- Shared room IDs may be read by a drawing participant without exposing questionnaire answers.
BEGIN;
CREATE FUNCTION public.read_drawing_project_rooms(p_project_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE rooms jsonb;
BEGIN
 IF NOT public.session_is_active() OR NOT public.can_view_project_tab(p_project_id,'DRAWINGS') THEN
  RAISE EXCEPTION 'drawing_forbidden' USING ERRCODE='42501'; END IF;
 SELECT answers->'_selected_rooms' INTO rooms FROM public.project_questionnaires WHERE project_id=p_project_id;
 IF jsonb_typeof(rooms) IS DISTINCT FROM 'array' THEN RETURN '[]'::jsonb; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',r->>'id','type',r->>'type','label',r->>'label'))
  FROM jsonb_array_elements(rooms) r WHERE jsonb_typeof(r)='object' AND r->>'id' IS NOT NULL AND r->>'type' IS NOT NULL),'[]');
END $$;
REVOKE ALL ON FUNCTION public.read_drawing_project_rooms(uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.read_drawing_project_rooms(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
