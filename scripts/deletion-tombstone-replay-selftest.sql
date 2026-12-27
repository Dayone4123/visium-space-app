BEGIN;
DO $$
DECLARE
  designer uuid := 'd7100000-0000-4000-8000-000000000001';
  client_id uuid := 'd7100000-0000-4000-8000-000000000002';
  project_id uuid := 'd7100000-0000-4000-8000-000000000003';
  tombstone_id uuid := 'd7100000-0000-4000-8000-000000000004';
  result jsonb;
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
  VALUES
    (designer, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'tombstone-designer@example.invalid', crypt('probe', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), false, false),
    (client_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'tombstone-client@example.invalid', crypt('probe', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(), false, false);
  INSERT INTO public.profiles (id, email, name, role, permissions, consent_privacy, consent_terms, consent_data_transfer, consent_marketing)
  VALUES
    (designer, 'tombstone-designer@example.invalid', 'Tombstone Designer', 'DESIGNER', '[]', true, true, true, false),
    (client_id, 'tombstone-client@example.invalid', 'Tombstone Client', 'CLIENT', '[]', true, true, true, false);
  PERFORM set_config('request.jwt.claim.sub', designer::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', designer, 'role', 'authenticated', 'aal', 'aal1')::text,
    true
  );
  INSERT INTO public.projects (id, name, designer_id, client_id)
  VALUES (project_id, 'Tombstone replay probe', designer, client_id);
  result := public.reapply_deletion_tombstones(jsonb_build_array(jsonb_build_object(
    'id', tombstone_id, 'kind', 'designer_project', 'entity_type', 'PROJECT',
    'entity_id', project_id, 'target_user_id', client_id, 'target_project_id', project_id,
    'created_at', clock_timestamp()
  )));
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = project_id) THEN RAISE EXCEPTION 'project_restored_after_tombstone'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.deletion_archives WHERE id = tombstone_id AND status = 'COMPLETED') THEN
    RAISE EXCEPTION 'tombstone_archive_missing';
  END IF;
  IF (result->>'processed')::integer <> 1 THEN RAISE EXCEPTION 'tombstone_count'; END IF;
  RAISE NOTICE 'DELETION_TOMBSTONE_REPLAY_SELFTEST_OK';
END $$;
ROLLBACK;
