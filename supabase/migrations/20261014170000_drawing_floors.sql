BEGIN;
ALTER TABLE public.project_drawing_types ADD COLUMN uses_rooms boolean NOT NULL DEFAULT false;
ALTER TABLE public.drawing_classifications ADD COLUMN floor_label text CHECK(floor_label IS NULL OR length(btrim(floor_label)) BETWEEN 1 AND 60);
CREATE FUNCTION public.configure_project_drawing_type(p_project_id uuid,p_name text,p_uses_rooms boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result uuid; BEGIN
 result:=public.add_project_drawing_type(p_project_id,p_name);
 UPDATE public.project_drawing_types SET uses_rooms=coalesce(p_uses_rooms,false) WHERE project_id=p_project_id AND id=result;
 RETURN result;
END $$;
CREATE FUNCTION public.classify_project_drawing_details(p_file_id uuid,p_type_key text,p_room_ids text[],p_floor_label text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF p_floor_label IS NOT NULL AND length(btrim(p_floor_label))>60 THEN RAISE EXCEPTION 'drawing_floor_invalid' USING ERRCODE='22023';END IF;
 PERFORM public.classify_project_drawing(p_file_id,p_type_key,p_room_ids);
 UPDATE public.drawing_classifications SET floor_label=nullif(btrim(p_floor_label),'') WHERE file_id=p_file_id;
END $$;
REVOKE ALL ON FUNCTION public.configure_project_drawing_type(uuid,text,boolean),public.classify_project_drawing_details(uuid,text,text[],text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.configure_project_drawing_type(uuid,text,boolean),public.classify_project_drawing_details(uuid,text,text[],text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
