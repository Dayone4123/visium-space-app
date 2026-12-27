-- Clients author remarks; designers respond in version discussion and resolve them.
BEGIN;
CREATE OR REPLACE FUNCTION public.create_file_remark(
  p_file_version_id uuid,
  p_body text,
  p_source_remark_id uuid DEFAULT NULL
)
RETURNS public.file_remarks
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v public.file_versions%ROWTYPE;
  f public.files%ROWTYPE;
  actor public.profiles%ROWTYPE;
  source public.file_remarks%ROWTYPE;
  created public.file_remarks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid_remark_body' USING ERRCODE = '22023';
  END IF;
  -- Serialize remark creation with submit/decision so an approval cannot commit
  -- between the open-remark check and this insert.
  SELECT * INTO v FROM public.file_versions WHERE id = p_file_version_id FOR UPDATE;
  SELECT * INTO f FROM public.files WHERE id = v.file_id;
  SELECT * INTO actor FROM public.profiles WHERE id = auth.uid();
  IF v.id IS NULL OR f.id IS NULL OR actor.id IS NULL OR upper(actor.role) <> 'CLIENT'
     OR NOT public.can_view_project_tab(f.project_id, f.tab_id)
     OR (
       upper(actor.role) = 'CLIENT'
       AND (
         v.client_visible_at IS NULL
         OR f.review_version_id IS DISTINCT FROM v.id
         OR v.review_state <> 'SUBMITTED'
         OR NOT EXISTS (
           SELECT 1 FROM public.projects p
           WHERE p.id = f.project_id AND p.client_id = auth.uid()
         )
       )
     ) THEN
    RAISE EXCEPTION 'remark_forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_source_remark_id IS NOT NULL THEN
    SELECT * INTO source FROM public.file_remarks WHERE id = p_source_remark_id;
    IF source.id IS NULL OR source.file_id <> f.id THEN
      RAISE EXCEPTION 'source_remark_mismatch' USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.file_remarks (
    file_id, file_version_id, project_id, author_user_id, author_role,
    body, status, source_remark_id
  ) VALUES (
    f.id, v.id, f.project_id, auth.uid(), actor.role,
    btrim(p_body), 'OPEN', p_source_remark_id
  ) RETURNING * INTO created;
  INSERT INTO public.file_remark_events (
    remark_id, actor_user_id, actor_role, event_type, from_status, to_status
  ) VALUES (created.id, auth.uid(), actor.role, 'CREATED', NULL, 'OPEN');
  RETURN created;
END
$$;

COMMIT;
