BEGIN;
ALTER TABLE public.file_comments ADD COLUMN IF NOT EXISTS image_paths text[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.guard_layout_comment_examples()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE f public.files; image text; prefix text;
BEGIN
 IF TG_OP='UPDATE' AND cardinality(OLD.image_paths)>0 AND
   (NEW.image_paths IS DISTINCT FROM OLD.image_paths OR NEW.file_id IS DISTINCT FROM OLD.file_id
    OR NEW.file_version_id IS DISTINCT FROM OLD.file_version_id OR NEW.author_id IS DISTINCT FROM OLD.author_id) THEN
   RAISE EXCEPTION 'layout_examples_are_immutable' USING ERRCODE='42501';
 END IF;
 IF TG_OP='UPDATE' AND NEW.image_paths IS NOT DISTINCT FROM OLD.image_paths THEN RETURN NEW; END IF;
 IF cardinality(NEW.image_paths)=0 THEN RETURN NEW; END IF;
 SELECT fl.* INTO f FROM public.files fl JOIN public.file_versions v ON v.file_id=fl.id WHERE fl.id=NEW.file_id AND v.id=NEW.file_version_id;
 IF f.id IS NULL OR f.tab_id<>'LAYOUTS' OR NEW.author_id IS DISTINCT FROM auth.uid()
 OR NOT public.session_is_active() OR NOT public.can_view_project_tab(f.project_id,f.tab_id)
 OR NOT public.can_edit_project_tab(f.project_id,f.tab_id)
 OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND upper(role)='DESIGNER')
 THEN RAISE EXCEPTION 'layout_examples_forbidden' USING ERRCODE='42501'; END IF;
 IF cardinality(NEW.image_paths)>6 OR array_ndims(NEW.image_paths)<>1
 OR (SELECT count(DISTINCT path) FROM unnest(NEW.image_paths) path)<>cardinality(NEW.image_paths)
 THEN RAISE EXCEPTION 'invalid_layout_examples' USING ERRCODE='23514'; END IF;
 prefix:=auth.uid()::text||'/projects/'||f.project_id::text||'/LAYOUTS/layout-examples/'||NEW.id::text||'/';
 FOREACH image IN ARRAY NEW.image_paths LOOP
   IF image IS NULL OR left(image,length(prefix))<>prefix OR substring(image FROM length(prefix)+1) !~ '^[0-5]\.(jpg|png|webp)$'
   OR NOT EXISTS(SELECT 1 FROM public.storage_object_validations val JOIN storage.objects obj ON obj.id=val.storage_object_id
     WHERE val.bucket_id='project-files' AND obj.bucket_id=val.bucket_id AND obj.name=image AND val.object_name=image
       AND val.uploaded_by=auth.uid() AND val.status IN ('FORMAT_VERIFIED','SCREENED')
       AND val.sha256 ~ '^[0-9a-f]{64}$' AND val.byte_size BETWEEN 1 AND 10485760
       AND obj.metadata->>'mimetype' IN ('image/jpeg','image/png','image/webp'))
   THEN RAISE EXCEPTION 'layout_example_not_verified' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_layout_comment_examples() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS layout_comment_examples_guard ON public.file_comments;
CREATE TRIGGER layout_comment_examples_guard BEFORE INSERT OR UPDATE ON public.file_comments FOR EACH ROW EXECUTE FUNCTION public.guard_layout_comment_examples();

CREATE OR REPLACE FUNCTION public.can_read_layout_example(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT p_name NOT LIKE '%/layout-examples/%' OR (public.session_is_active() AND EXISTS (
   SELECT 1 FROM public.file_comments c JOIN public.files f ON f.id=c.file_id
   JOIN public.file_versions v ON v.id=c.file_version_id AND v.file_id=f.id
   JOIN public.projects p ON p.id=f.project_id JOIN public.profiles a ON a.id=auth.uid()
   WHERE p_name=ANY(c.image_paths) AND f.tab_id='LAYOUTS' AND public.can_view_project_tab(f.project_id,f.tab_id)
     AND public.staff_can_touch_project(f.project_id)
     AND (p.designer_id=auth.uid() OR p.client_id=auth.uid() OR upper(a.role)='ADMIN')
     AND (upper(a.role)<>'CLIENT' OR (p.client_id=auth.uid() AND v.client_visible_at IS NOT NULL))
 ));
$$;
CREATE OR REPLACE FUNCTION public.layout_example_is_attached(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.file_comments WHERE p_name=ANY(image_paths));
$$;
REVOKE ALL ON FUNCTION public.can_read_layout_example(text),public.layout_example_is_attached(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.can_read_layout_example(text),public.layout_example_is_attached(text) TO authenticated,service_role;
DROP POLICY IF EXISTS layout_examples_private_read ON storage.objects;
CREATE POLICY layout_examples_private_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
 USING(bucket_id<>'project-files' OR public.can_read_layout_example(name));
DROP POLICY IF EXISTS layout_examples_keep_image ON storage.objects;
CREATE POLICY layout_examples_keep_image ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(bucket_id<>'project-files' OR NOT public.layout_example_is_attached(name));
DROP POLICY IF EXISTS layout_examples_no_overwrite ON storage.objects;
CREATE POLICY layout_examples_no_overwrite ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(bucket_id<>'project-files' OR NOT public.layout_example_is_attached(name))
 WITH CHECK(bucket_id<>'project-files' OR NOT public.layout_example_is_attached(name));

-- Existing collector lists the project's objects. Include former comment authors
-- in its strict owner-prefix allowlist without admitting any other project.
DO $$ DECLARE definition text; needle text:='SELECT v.uploader_id FROM public.file_versions v JOIN public.files f ON f.id=v.file_id WHERE f.project_id=p_project_id';
BEGIN
 definition:=pg_get_functiondef('public.project_deletion_collect_sources(uuid)'::regprocedure);
 IF position('layout_example_authors' IN definition)=0 THEN
   IF position(needle IN definition)=0 THEN RAISE EXCEPTION 'layout_archive_collector_shape_changed'; END IF;
   EXECUTE replace(definition,needle,needle||E'\n    UNION\n    SELECT fc.author_id FROM public.file_comments fc JOIN public.files ff ON ff.id=fc.file_id WHERE ff.project_id=p_project_id AND cardinality(fc.image_paths)>0 -- layout_example_authors');
 END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
