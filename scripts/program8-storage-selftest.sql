-- Program 8 storage authorization self-test.
-- Synthetic identities in one transaction. ROLLBACK. No PII. No real objects left.

BEGIN;

CREATE FUNCTION pg_temp.p8_jwt(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_uid)::text, true);
END;
$$;

CREATE FUNCTION pg_temp.p8_auth_user(p_id uuid, p_email text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
  VALUES (
    p_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    p_email,
    crypt('p8', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now(),
    false,
    false
  );
  INSERT INTO auth.sessions (id, user_id, created_at, updated_at, aal)
  VALUES (p_id, p_id, now(), now(), 'aal2');
END;
$$;

CREATE FUNCTION pg_temp.p8_expect_fail(p_label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'P8 unexpected success: %', p_label;
END;
$$;

DO $$
DECLARE
  admin_id uuid := 'a8110000-0000-4000-8000-000000000010';
  des_a uuid := 'a8110000-0000-4000-8000-000000000011';
  des_b uuid := 'a8110000-0000-4000-8000-000000000012';
  client_a uuid := 'a8110000-0000-4000-8000-000000000016';
  client_b uuid := 'a8110000-0000-4000-8000-000000000017';
  proj_a uuid := 'a8110000-0000-4000-8000-000000000021';
  proj_b uuid := 'a8110000-0000-4000-8000-000000000022';
  file_a uuid := 'a8110000-0000-4000-8000-000000000031';
  obj_a text;
  obj_b text;
  guest_obj text;
  av_own text;
  av_other text;
  av_designer text;
  n bigint;
  pub boolean;
  lim bigint;
  mime text[];
  pol_cmd text;
  caught text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM storage.buckets WHERE id = 'projects' AND public
  ) THEN
    RAISE EXCEPTION 'P8 projects bucket still public';
  END IF;
  IF EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id IN ('project-files', 'chat-attachments', 'consent-logs', 'deletion-archive', 'legacy-yandex-archive')
      AND public
  ) THEN
    RAISE EXCEPTION 'P8 private bucket marked public';
  END IF;
  SELECT public, file_size_limit, allowed_mime_types
    INTO pub, lim, mime
  FROM storage.buckets
  WHERE id = 'avatars';
  IF pub IS DISTINCT FROM false THEN RAISE EXCEPTION 'P8 avatars must be private'; END IF;
  IF lim IS DISTINCT FROM 5242880 THEN RAISE EXCEPTION 'P8 avatars size %', lim; END IF;
  IF mime IS DISTINCT FROM ARRAY['image/jpeg', 'image/png', 'image/webp']::text[] THEN
    RAISE EXCEPTION 'P8 avatars mime allow-list';
  END IF;
  SELECT file_size_limit INTO lim FROM storage.buckets WHERE id = 'project-files';
  IF lim IS DISTINCT FROM 73400320 THEN RAISE EXCEPTION 'P8 project-files size %', lim; END IF;
  SELECT file_size_limit INTO lim FROM storage.buckets WHERE id = 'chat-attachments';
  IF lim IS DISTINCT FROM 73400320 THEN RAISE EXCEPTION 'P8 chat-attachments size %', lim; END IF;
  SELECT file_size_limit INTO lim FROM storage.buckets WHERE id = 'consent-logs';
  IF lim IS DISTINCT FROM 10485760 THEN RAISE EXCEPTION 'P8 consent-logs size %', lim; END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND (qual = 'true' OR with_check = 'true')
  ) THEN
    RAISE EXCEPTION 'P8 storage.objects policy USING/CHECK true';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname IN ('anon_guest_chat_insert', 'anon_guest_chat_select')
  ) THEN
    RAISE EXCEPTION 'P8 anon guest chat policies present';
  END IF;

  SELECT p.cmd INTO pol_cmd
  FROM pg_policies p
  WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
    AND p.policyname = 'org_approvers_storage_project_files';
  IF pol_cmd IS DISTINCT FROM 'DELETE' THEN
    RAISE EXCEPTION 'P8 org_approvers cmd=%', pol_cmd;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'files_protect_storage_path'
  ) THEN
    RAISE EXCEPTION 'P8 files_protect_storage_path missing';
  END IF;

  PERFORM pg_temp.p8_auth_user(admin_id, 'p8-admin@example.invalid');
  PERFORM pg_temp.p8_auth_user(des_a, 'p8-des-a@example.invalid');
  PERFORM pg_temp.p8_auth_user(des_b, 'p8-des-b@example.invalid');
  PERFORM pg_temp.p8_auth_user(client_a, 'p8-client-a@example.invalid');
  PERFORM pg_temp.p8_auth_user(client_b, 'p8-client-b@example.invalid');

  -- profiles_protect_insert_role rewrites ADMIN unless this fixture bypass is on.
  PERFORM set_config('vizium.allow_org_assign', 'on', true);
  INSERT INTO public.profiles (id, email, name, role, permissions, consent_privacy, consent_terms, consent_data_transfer, consent_marketing)
  VALUES
    (admin_id, 'p8-admin@example.invalid', 'P8 Admin', 'ADMIN', '[]'::jsonb, true, true, true, false),
    (des_a, 'p8-des-a@example.invalid', 'P8 Des A', 'DESIGNER', '[]'::jsonb, true, true, true, false),
    (des_b, 'p8-des-b@example.invalid', 'P8 Des B', 'DESIGNER', '[]'::jsonb, true, true, true, false),
    (client_a, 'p8-client-a@example.invalid', 'P8 Client A', 'CLIENT', '[]'::jsonb, true, true, true, false),
    (client_b, 'p8-client-b@example.invalid', 'P8 Client B', 'CLIENT', '[]'::jsonb, true, true, true, false);
  PERFORM set_config('vizium.allow_org_assign', 'off', true);

  PERFORM pg_temp.p8_jwt(des_a);
  INSERT INTO public.projects (id, name, designer_id, client_id)
  VALUES (proj_a, 'P8 Project A', des_a, client_a);
  PERFORM pg_temp.p8_jwt(des_b);
  INSERT INTO public.projects (id, name, designer_id, client_id)
  VALUES (proj_b, 'P8 Project B', des_b, client_b);
  PERFORM pg_temp.p8_jwt(admin_id);

  obj_a := client_a::text || '/projects/' || proj_a::text || '/ABOUT/audit-program8.txt';
  obj_b := client_b::text || '/projects/' || proj_b::text || '/ABOUT/audit-program8.txt';
  guest_obj := 'guests/' || client_a::text || '/support/audit-program8.txt';
  av_own := client_a::text || '/p8own.jpg';
  av_other := client_b::text || '/p8other.jpg';
  av_designer := des_a::text || '/p8designer.jpg';

  INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata)
  VALUES
    ('project-files', obj_a, client_a, client_a::text, '{"mimetype":"text/plain","size":12}'::jsonb),
    ('project-files', obj_b, client_b, client_b::text, '{"mimetype":"text/plain","size":12}'::jsonb),
    ('chat-attachments', guest_obj, NULL, NULL, '{"mimetype":"text/plain","size":12}'::jsonb),
    ('avatars', av_own, client_a, client_a::text, '{"mimetype":"image/jpeg","size":1}'::jsonb),
    ('avatars', av_other, client_b, client_b::text, '{"mimetype":"image/jpeg","size":1}'::jsonb),
    ('avatars', av_designer, des_a, des_a::text, '{"mimetype":"image/jpeg","size":1}'::jsonb);

  -- Synthetic fixture objects represent already released legacy data. New
  -- browser uploads remain PENDING until the validation Edge Function runs.
  UPDATE public.storage_object_validations
  SET status = 'LEGACY', validated_at = clock_timestamp()
  WHERE object_name IN (obj_a, obj_b, guest_obj, av_own, av_other, av_designer);

  INSERT INTO public.files (id, project_id, name, url, type, tab_id, uploader_id, storage_path)
  VALUES (
    file_a, proj_a, 'audit-program8.txt', 'https://example.invalid/a', 'other', 'ABOUT', des_a, obj_a
  );

  -- ANON
  PERFORM pg_temp.p8_jwt('00000000-0000-0000-0000-000000000000');
  SET LOCAL ROLE anon;
  SELECT count(*) INTO n FROM storage.objects WHERE name IN (obj_a, obj_b, guest_obj);
  IF n <> 0 THEN RAISE EXCEPTION 'P8 anon storage.objects=%', n; END IF;
  SELECT count(*) INTO n FROM storage.buckets;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 anon buckets=%', n; END IF;
  RESET ROLE;

  -- AVATARS. Fixture rows are metadata only and disappear with ROLLBACK.
  -- Proven here: the RLS authorization predicate and the ban on direct SQL DELETE.
  -- This does not prove an HTTP Storage API delete.
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'storage'
      AND c.relname = 'objects'
      AND p.proname = 'protect_delete'
      AND NOT t.tgisinternal
      AND t.tgenabled = 'O'
      AND (t.tgtype & 2) = 2
      AND (t.tgtype & 8) = 8
  ) THEN
    RAISE EXCEPTION 'P8 protect_delete trigger missing';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles r ON r.oid = ANY (pol.polroles)
    WHERE n.nspname = 'storage'
      AND c.relname = 'objects'
      AND pol.polcmd IN ('*', 'd')
      AND r.rolname IN ('anon', 'public')
  ) THEN
    RAISE EXCEPTION 'P8 public storage delete policy';
  END IF;
  IF (
    SELECT count(DISTINCT pol.polname || ':' || proc.proname)
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles r ON r.oid = ANY (pol.polroles)
    JOIN pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = pol.oid
    JOIN pg_proc proc ON proc.oid = d.refobjid
    WHERE n.nspname = 'storage'
      AND c.relname = 'objects'
      AND pol.polname IN ('users_insert_own_storage_prefix', 'users_delete_own_storage_prefix')
      AND pol.polcmd IN ('a', 'd')
      AND r.rolname = 'authenticated'
      AND proc.proname = 'can_write_own_storage_prefix'
  ) <> 2 THEN
    RAISE EXCEPTION 'P8 owner storage policy shape';
  END IF;
  IF (
    SELECT count(DISTINCT pol.polname || ':' || proc.proname)
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles r ON r.oid = ANY (pol.polroles)
    JOIN pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = pol.oid
    JOIN pg_proc proc ON proc.oid = d.refobjid
    WHERE n.nspname = 'storage'
      AND c.relname = 'objects'
      AND pol.polname IN ('admins_insert_storage', 'admins_delete_storage')
      AND pol.polcmd IN ('a', 'd')
      AND r.rolname = 'authenticated'
      AND proc.proname IN ('is_platform_admin', 'session_is_active')
  ) <> 4 THEN
    RAISE EXCEPTION 'P8 admin storage policy shape';
  END IF;

  PERFORM pg_temp.p8_jwt(client_a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_own;
  IF n <> 1 THEN RAISE EXCEPTION 'P8 owner cannot read own avatar'; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_other;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 owner can read unrelated avatar'; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_designer;
  IF n <> 1 THEN RAISE EXCEPTION 'P8 client cannot read assigned designer avatar'; END IF;
  SELECT count(*) INTO n FROM storage.objects
  WHERE bucket_id = 'avatars' AND name IN (av_own, av_other, av_designer);
  IF n <> 2 THEN RAISE EXCEPTION 'P8 project counterpart avatar list=%', n; END IF;
  IF NOT public.can_write_own_storage_prefix(av_own) OR public.can_write_own_storage_prefix(av_other) THEN
    RAISE EXCEPTION 'P8 owner prefix predicate';
  END IF;
  IF public.is_platform_admin() THEN RAISE EXCEPTION 'P8 owner admin predicate'; END IF;
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata)
  VALUES ('avatars', client_a::text || '/p8extra.jpg', client_a, client_a::text, '{"mimetype":"image/jpeg","size":1}'::jsonb);
  UPDATE storage.objects
  SET metadata = '{"mimetype":"image/jpeg","size":2}'::jsonb
  WHERE bucket_id = 'avatars' AND name = client_a::text || '/p8extra.jpg';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 owner avatar overwrite allowed=%', n; END IF;
  UPDATE storage.objects
  SET metadata = '{"mimetype":"image/jpeg","size":9}'::jsonb
  WHERE bucket_id = 'avatars' AND name = av_other;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 owner updated foreign avatar'; END IF;
  caught := NULL;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_own;
    PERFORM pg_temp.p8_expect_fail('owner direct avatar delete');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%Direct deletion from storage tables is not allowed%' THEN
      RAISE EXCEPTION 'P8 owner direct avatar delete unexpected';
    END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 protect_delete did not block owner'; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_own;
  IF n <> 1 THEN RAISE EXCEPTION 'P8 owner direct delete removed avatar row'; END IF;
  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata)
    VALUES ('avatars', client_b::text || '/p8denied.jpg', client_a, client_a::text, '{"mimetype":"image/jpeg","size":1}'::jsonb);
    PERFORM pg_temp.p8_expect_fail('owner insert foreign avatar');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 owner foreign avatar insert not denied'; END IF;
  RESET ROLE;

  PERFORM pg_temp.p8_jwt(admin_id);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects
  WHERE bucket_id = 'avatars' AND name IN (av_own, av_other, av_designer);
  IF n <> 3 THEN RAISE EXCEPTION 'P8 admin avatar read=%', n; END IF;
  IF NOT public.is_platform_admin() OR NOT public.session_is_active() THEN
    RAISE EXCEPTION 'P8 admin predicate';
  END IF;
  IF public.can_write_own_storage_prefix(av_own) THEN
    RAISE EXCEPTION 'P8 admin used owner predicate for foreign prefix';
  END IF;
  INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata)
  VALUES ('avatars', client_a::text || '/p8admin.jpg', admin_id, admin_id::text, '{"mimetype":"image/jpeg","size":1}'::jsonb);
  caught := NULL;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_own;
    PERFORM pg_temp.p8_expect_fail('admin direct avatar delete');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    IF SQLERRM NOT LIKE '%Direct deletion from storage tables is not allowed%' THEN
      RAISE EXCEPTION 'P8 admin direct avatar delete unexpected';
    END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 protect_delete did not block admin'; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_own;
  IF n <> 1 THEN RAISE EXCEPTION 'P8 admin direct delete removed avatar row'; END IF;
  RESET ROLE;

  PERFORM pg_temp.p8_jwt(client_b);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_own;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 stranger read avatar'; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_other;
  IF n <> 1 THEN RAISE EXCEPTION 'P8 stranger missing own avatar'; END IF;
  SELECT count(*) INTO n FROM storage.objects
  WHERE bucket_id = 'avatars' AND name IN (av_own, av_other, av_designer);
  IF n <> 1 THEN RAISE EXCEPTION 'P8 unrelated avatar list=%', n; END IF;
  IF public.can_write_own_storage_prefix(av_own) OR public.is_platform_admin() THEN
    RAISE EXCEPTION 'P8 stranger delete predicate';
  END IF;
  IF NOT public.can_write_own_storage_prefix(av_other) THEN
    RAISE EXCEPTION 'P8 stranger missing own predicate';
  END IF;
  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('avatars', av_own, '{"mimetype":"image/jpeg","size":1}'::jsonb);
    PERFORM pg_temp.p8_expect_fail('stranger insert avatar');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 stranger avatar insert not denied'; END IF;
  UPDATE storage.objects
  SET metadata = '{"mimetype":"image/jpeg","size":9}'::jsonb
  WHERE bucket_id = 'avatars' AND name = av_own;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 stranger updated avatar'; END IF;
  RESET ROLE;

  PERFORM pg_temp.p8_jwt('00000000-0000-0000-0000-000000000000');
  SET LOCAL ROLE anon;
  SELECT count(*) INTO n FROM storage.objects
  WHERE bucket_id = 'avatars' AND name IN (av_own, av_other, av_designer);
  IF n <> 0 THEN RAISE EXCEPTION 'P8 anon avatar rows=%', n; END IF;
  RESET ROLE;

  -- CLIENT B cannot read A
  PERFORM pg_temp.p8_jwt(client_b);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects WHERE name = obj_a AND bucket_id = 'project-files';
  IF n <> 0 THEN RAISE EXCEPTION 'P8 client_b read A'; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE name = guest_obj;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 client_b read guest object'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('project-files', obj_a, '{"mimetype":"text/plain"}'::jsonb);
    PERFORM pg_temp.p8_expect_fail('client_b overwrite A');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 client_b overwrite not denied'; END IF;

  caught := NULL;
  BEGIN
    DELETE FROM storage.objects WHERE bucket_id = 'project-files' AND name = obj_a;
    IF FOUND THEN PERFORM pg_temp.p8_expect_fail('client_b delete A'); END IF;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;

  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES (
      'project-files',
      client_b::text || '/projects/' || proj_a::text || '/ABOUT/p8-inject.txt',
      '{"mimetype":"text/plain"}'::jsonb
    );
    PERFORM pg_temp.p8_expect_fail('client_b inject proj_a path');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 client_b path inject not denied'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES (
      'projects',
      client_b::text || '/projects/' || proj_b::text || '/ABOUT/legacy.txt',
      '{"mimetype":"text/plain"}'::jsonb
    );
    PERFORM pg_temp.p8_expect_fail('client_b write public-legacy bucket');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 client_b projects-bucket insert not denied'; END IF;
  RESET ROLE;

  -- CLIENT A can read own project object, not B
  PERFORM pg_temp.p8_jwt(client_a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects WHERE name = obj_a AND bucket_id = 'project-files';
  IF n <> 1 THEN RAISE EXCEPTION 'P8 client_a missing own object'; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE name = obj_b AND bucket_id = 'project-files';
  IF n <> 0 THEN RAISE EXCEPTION 'P8 client_a read B'; END IF;
  RESET ROLE;

  -- DESIGNER B cannot read A / cannot write A folder / cannot write leftover projects bucket
  PERFORM pg_temp.p8_jwt(des_b);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects WHERE name = obj_a AND bucket_id = 'project-files';
  IF n <> 0 THEN RAISE EXCEPTION 'P8 designer_b read A'; END IF;
  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES ('project-files', obj_a, '{"mimetype":"text/plain"}'::jsonb);
    PERFORM pg_temp.p8_expect_fail('designer_b overwrite A');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 designer_b overwrite not denied'; END IF;
  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES (
      'projects',
      client_a::text || '/projects/' || proj_a::text || '/ABOUT/p8-legacy.txt',
      '{"mimetype":"text/plain"}'::jsonb
    );
    PERFORM pg_temp.p8_expect_fail('designer_b write leftover projects bucket');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 designer leftover-bucket write not denied'; END IF;
  RESET ROLE;

  -- DESIGNER A can read A and write client folder; cannot retarget files.storage_path
  PERFORM pg_temp.p8_jwt(des_a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects WHERE name = obj_a AND bucket_id = 'project-files';
  IF n <> 1 THEN RAISE EXCEPTION 'P8 designer_a missing object A'; END IF;
  INSERT INTO storage.objects (bucket_id, name, metadata)
  VALUES (
    'project-files',
    client_a::text || '/projects/' || proj_a::text || '/ABOUT/p8-des-ok.txt',
    '{"mimetype":"text/plain"}'::jsonb
  );
  caught := NULL;
  BEGIN
    UPDATE public.files SET storage_path = obj_b WHERE id = file_a;
    PERFORM pg_temp.p8_expect_fail('designer_a retarget storage_path');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 storage_path retarget not denied'; END IF;
  RESET ROLE;

  -- SVG/html blocked
  PERFORM pg_temp.p8_jwt(client_a);
  SET LOCAL ROLE authenticated;
  caught := NULL;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, metadata)
    VALUES (
      'avatars',
      client_a::text || '/p8.svg',
      '{"mimetype":"image/svg+xml"}'::jsonb
    );
    PERFORM pg_temp.p8_expect_fail('svg upload');
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'P8 unexpected success%' THEN RAISE; END IF;
    caught := SQLSTATE;
  END;
  IF caught IS NULL THEN RAISE EXCEPTION 'P8 svg upload not denied'; END IF;
  RESET ROLE;

  -- Removing the participant immediately revokes counterpart avatar access.
  PERFORM pg_temp.p8_jwt(admin_id);
  SET LOCAL ROLE authenticated;
  UPDATE public.projects SET client_id = NULL WHERE id = proj_a;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'P8 admin could not remove project client'; END IF;
  RESET ROLE;

  PERFORM pg_temp.p8_jwt(client_a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'avatars' AND name = av_designer;
  IF n <> 0 THEN RAISE EXCEPTION 'P8 removed client retained designer avatar access'; END IF;
  RESET ROLE;

  -- function search_path on new definer helper
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('can_write_own_storage_prefix', 'can_read_avatar_storage')
      AND p.prosecdef
      AND (
        p.proconfig IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
          WHERE cfg LIKE 'search_path=%'
        )
      )
  ) THEN
    RAISE EXCEPTION 'P8 storage helper missing search_path';
  END IF;
END;
$$;

ROLLBACK;
