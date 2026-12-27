-- Service-only, idempotent replay of externally preserved deletion tombstones.
CREATE OR REPLACE FUNCTION public.reapply_deletion_tombstones(p_tombstones jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  item jsonb;
  v_id uuid;
  v_user uuid;
  v_project uuid;
  v_entity text;
  applied integer := 0;
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_tombstones) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid_tombstone_payload';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_tombstones)
  LOOP
    v_id := (item->>'id')::uuid;
    v_user := NULLIF(item->>'target_user_id', '')::uuid;
    v_project := NULLIF(item->>'target_project_id', '')::uuid;
    v_entity := upper(COALESCE(item->>'entity_type', ''));
    IF v_entity = 'PROJECT' AND v_project IS NOT NULL THEN
      DELETE FROM public.file_comments fc USING public.files f
      WHERE fc.file_id = f.id AND f.project_id = v_project;
      DELETE FROM public.files WHERE project_id = v_project;
      DELETE FROM public.messages WHERE project_id = v_project;
      DELETE FROM public.project_questionnaires WHERE project_id = v_project;
      DELETE FROM public.registration_notify_targets WHERE project_id = v_project;
      DELETE FROM public.projects WHERE id = v_project;
    ELSIF v_entity IN ('CLIENT', 'DESIGNER') AND v_user IS NOT NULL THEN
      PERFORM public.delete_user_internal(v_user);
    ELSE
      RAISE EXCEPTION 'invalid_tombstone_target';
    END IF;
    INSERT INTO public.deletion_archives (
      id, request_id, kind, target_user_id, target_project_id, entity_type,
      entity_id, operation_key, status, snapshot, created_at
    ) VALUES (
      v_id, NULL, COALESCE(NULLIF(item->>'kind', ''), 'replayed'), v_user, v_project, v_entity,
      COALESCE(NULLIF(item->>'entity_id', ''), COALESCE(v_project::text, v_user::text)),
      'tombstone-replay:' || v_id::text, 'COMPLETED',
      jsonb_build_object('operation', 'external_tombstone_replay', 'source_created_at', item->>'created_at'),
      COALESCE(NULLIF(item->>'created_at', '')::timestamptz, clock_timestamp())
    ) ON CONFLICT (id) DO NOTHING;
    applied := applied + 1;
  END LOOP;
  RETURN jsonb_build_object('processed', applied, 'server_time', clock_timestamp());
END;
$$;
REVOKE ALL ON FUNCTION public.reapply_deletion_tombstones(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reapply_deletion_tombstones(jsonb) TO service_role;
COMMENT ON FUNCTION public.reapply_deletion_tombstones(jsonb) IS
  'Reapplies encrypted external deletion tombstones before a restored database can be activated.';

NOTIFY pgrst, 'reload schema';
