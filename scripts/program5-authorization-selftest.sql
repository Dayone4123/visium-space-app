-- Program 5 authorization / IDOR self-test.
-- Synthetic identities in one transaction. ROLLBACK. No PII. No real accounts.

BEGIN;

CREATE FUNCTION pg_temp.p5_jwt(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_uid)::text, true);
END;
$$;

CREATE FUNCTION pg_temp.p5_auth_user(p_id uuid, p_email text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous)
  VALUES (
    p_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    p_email,
    crypt('p5', gen_salt('bf')),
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

DO $$
DECLARE
  org_a uuid := 'a5110000-0000-4000-8000-0000000000a1';
  org_b uuid := 'a5110000-0000-4000-8000-0000000000b1';
  admin_id uuid := 'a5110000-0000-4000-8000-000000000010';
  dir_a uuid := 'a5110000-0000-4000-8000-000000000011';
  lead_a uuid := 'a5110000-0000-4000-8000-000000000012';
  emp_a uuid := 'a5110000-0000-4000-8000-000000000013';
  dir_b uuid := 'a5110000-0000-4000-8000-000000000014';
  emp_b uuid := 'a5110000-0000-4000-8000-000000000015';
  client_a uuid := 'a5110000-0000-4000-8000-000000000016';
  client_b uuid := 'a5110000-0000-4000-8000-000000000017';
  solo_d uuid := 'a5110000-0000-4000-8000-000000000018';
  proj_a uuid := 'a5110000-0000-4000-8000-000000000021';
  proj_b uuid := 'a5110000-0000-4000-8000-000000000022';
  proj_s uuid := 'a5110000-0000-4000-8000-000000000023';
  proj_client_attempt uuid := 'a5110000-0000-4000-8000-000000000024';
  file_a uuid := 'a5110000-0000-4000-8000-000000000031';
  file_viz uuid := 'a5110000-0000-4000-8000-000000000032';
  file_b uuid := 'a5110000-0000-4000-8000-000000000033';
  msg_a uuid := 'a5110000-0000-4000-8000-000000000041';
  msg_b uuid := 'a5110000-0000-4000-8000-000000000042';
  q_a uuid := 'a5110000-0000-4000-8000-000000000051';
  q_b uuid := 'a5110000-0000-4000-8000-000000000052';
  sup_a uuid := 'a5110000-0000-4000-8000-000000000061';
  sup_b uuid := 'a5110000-0000-4000-8000-000000000062';
  inv_a uuid := 'a5110000-0000-4000-8000-000000000071';
  n bigint;
  ok boolean;
  analytics jsonb;
  caught text;
BEGIN
  PERFORM pg_temp.p5_auth_user(admin_id, 'p5-admin@example.invalid');
  PERFORM pg_temp.p5_auth_user(dir_a, 'p5-dir-a@example.invalid');
  PERFORM pg_temp.p5_auth_user(lead_a, 'p5-lead-a@example.invalid');
  PERFORM pg_temp.p5_auth_user(emp_a, 'p5-emp-a@example.invalid');
  PERFORM pg_temp.p5_auth_user(dir_b, 'p5-dir-b@example.invalid');
  PERFORM pg_temp.p5_auth_user(emp_b, 'p5-emp-b@example.invalid');
  PERFORM pg_temp.p5_auth_user(client_a, 'p5-client-a@example.invalid');
  PERFORM pg_temp.p5_auth_user(client_b, 'p5-client-b@example.invalid');
  PERFORM pg_temp.p5_auth_user(solo_d, 'p5-solo@example.invalid');

  INSERT INTO public.organizations (id, name, bank_details)
  VALUES (org_a, 'P5 Org A', '{}'::jsonb), (org_b, 'P5 Org B', '{}'::jsonb);

  PERFORM set_config('vizium.allow_org_assign', 'on', true);

  INSERT INTO public.profiles (id, email, name, role, organization_id, org_role, permissions, consent_privacy, consent_terms, consent_data_transfer, consent_marketing)
  VALUES
    (admin_id, 'p5-admin@example.invalid', 'P5 Admin', 'ADMIN', NULL, NULL, '[]'::jsonb, true, true, true, false),
    (dir_a, 'p5-dir-a@example.invalid', 'P5 Dir A', 'DESIGNER', org_a, 'ORG_DIRECTOR', '[]'::jsonb, true, true, true, false),
    (lead_a, 'p5-lead-a@example.invalid', 'P5 Lead A', 'DESIGNER', org_a, 'LEAD_DESIGNER', '[]'::jsonb, true, true, true, false),
    (emp_a, 'p5-emp-a@example.invalid', 'P5 Emp A', 'DESIGNER', org_a, 'EMPLOYEE', '["view:about"]'::jsonb, true, true, true, false),
    (dir_b, 'p5-dir-b@example.invalid', 'P5 Dir B', 'DESIGNER', org_b, 'ORG_DIRECTOR', '[]'::jsonb, true, true, true, false),
    (emp_b, 'p5-emp-b@example.invalid', 'P5 Emp B', 'DESIGNER', org_b, 'EMPLOYEE', '["view:about"]'::jsonb, true, true, true, false),
    (client_a, 'p5-client-a@example.invalid', 'P5 Client A', 'CLIENT', NULL, NULL, '[]'::jsonb, true, true, true, false),
    (client_b, 'p5-client-b@example.invalid', 'P5 Client B', 'CLIENT', NULL, NULL, '[]'::jsonb, true, true, true, false),
    (solo_d, 'p5-solo@example.invalid', 'P5 Solo', 'DESIGNER', NULL, NULL, '[]'::jsonb, true, true, true, false);

  PERFORM pg_temp.p5_jwt(admin_id);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  IF public.is_platform_admin() THEN RAISE EXCEPTION 'admin_aal1_was_accepted'; END IF;
  PERFORM pg_temp.p5_jwt(admin_id);
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'admin_aal2_was_rejected'; END IF;
  IF NOT public.admin_session_authority_active() THEN RAISE EXCEPTION 'admin_live_session_rpc_rejected'; END IF;
  DELETE FROM auth.sessions WHERE id = admin_id;
  IF public.is_platform_admin() OR public.admin_session_authority_active() THEN
    RAISE EXCEPTION 'revoked_admin_session_was_accepted';
  END IF;
  INSERT INTO auth.sessions (id, user_id, created_at, updated_at, aal)
  VALUES (admin_id, admin_id, now(), now(), 'aal2');
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'admin_recreated_session_was_rejected'; END IF;

  INSERT INTO public.projects (id, name, designer_id, client_id, organization_id)
  VALUES
    (proj_a, 'P5 Project A', emp_a, client_a, org_a),
    (proj_b, 'P5 Project B', emp_b, client_b, org_b),
    (proj_s, 'P5 Solo Project', solo_d, client_a, NULL);

  INSERT INTO public.files (id, project_id, name, url, type, tab_id, uploader_id, content_validation_status)
  VALUES
    (file_a, proj_a, 'a.txt', 'https://example.invalid/a', 'other', 'ABOUT', emp_a, 'LEGACY'),
    (file_viz, proj_a, 'v.txt', 'https://example.invalid/v', 'image', 'VISUALIZATIONS', lead_a, 'LEGACY'),
    (file_b, proj_b, 'b.txt', 'https://example.invalid/b', 'other', 'ABOUT', emp_b, 'LEGACY');

  INSERT INTO public.messages (id, project_id, sender_id, text, flagged_categories)
  VALUES
    (msg_a, proj_a, emp_a, 'p5-a', '{}'),
    (msg_b, proj_b, emp_b, 'p5-b', '{}');

  INSERT INTO public.project_questionnaires (id, project_id, mode, answers, is_completed, telegram_epoch)
  VALUES
    (q_a, proj_a, 'default', '{"x":1}'::jsonb, false, 0),
    (q_b, proj_b, 'default', '{"x":2}'::jsonb, false, 0);

  INSERT INTO public.support_messages (id, user_id, payload, sender_type, flagged_categories, guest_notice_version)
  VALUES
    (sup_a, client_a, '"p5-sup-a"', 'user', '{}', 0),
    (sup_b, client_b, '"p5-sup-b"', 'user', '{}', 0);

  INSERT INTO public.invites (id, organization_id, email, role, permissions, status, expires_at, token_hash)
  VALUES (
    inv_a, org_a, 'p5-invitee@example.invalid', 'EMPLOYEE', '[]'::jsonb, 'PENDING', now() + interval '7 days',
    repeat('ab', 32)
  );

  PERFORM set_config('vizium.allow_org_assign', 'off', true);
  PERFORM set_config('vizium.allow_org_delete', 'off', true);

  -- ---------- helpers inside tests ----------
  -- ANON
  PERFORM pg_temp.p5_jwt('00000000-0000-0000-0000-000000000000');
  SET LOCAL ROLE anon;
  BEGIN
    SELECT count(*) INTO n FROM public.projects;
    IF n <> 0 THEN RAISE EXCEPTION 'P5 anon projects=%', n; END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    n := 0;
  END;
  BEGIN
    SELECT count(*) INTO n FROM public.profiles;
    IF n <> 0 THEN RAISE EXCEPTION 'P5 anon profiles=%', n; END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    n := 0;
  END;
  RESET ROLE;

  -- CLIENT A: own project yes, foreign no
  PERFORM pg_temp.p5_jwt(client_a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_a;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 client_a missing own project'; END IF;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw project B'; END IF;
  SELECT count(*) INTO n FROM public.files WHERE id = file_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw file B'; END IF;
  SELECT count(*) INTO n FROM public.messages WHERE id = msg_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw message B'; END IF;
  SELECT count(*) INTO n FROM public.project_questionnaires WHERE id = q_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw questionnaire B'; END IF;
  SELECT count(*) INTO n FROM public.support_messages WHERE id = sup_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw support B'; END IF;
  SELECT count(*) INTO n FROM public.profiles WHERE id = client_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw unrelated client profile'; END IF;
  SELECT count(*) INTO n FROM public.profiles WHERE id = emp_a;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 client_a should see project counterpart'; END IF;
  SELECT count(*) INTO n FROM public.profiles WHERE id = dir_a;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw studio director profile'; END IF;
  SELECT count(*) INTO n FROM public.organizations;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_a saw organizations'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.get_workspace_analytics();
    caught := 'read';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'read' THEN RAISE EXCEPTION 'P5 client accessed workspace analytics'; END IF;


  UPDATE public.files
  SET approval_status = 'approved', client_comment = 'p5 approved'
  WHERE id = file_viz;
  SELECT count(*) INTO n
  FROM public.file_approval_events
  WHERE file_id = file_viz
    AND actor_user_id = client_a
    AND actor_role = 'CLIENT'
    AND approval_status = 'approved'
    AND approval_version = 1
    AND file_name = 'v.txt'
    AND occurred_at <= clock_timestamp();
  IF n <> 1 THEN RAISE EXCEPTION 'P5 authoritative approval event missing'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.file_approval_events (
      file_id, project_id, actor_user_id, actor_role, approval_status, approval_version, file_name
    ) VALUES (file_viz, proj_a, client_a, 'ADMIN', 'approved', 99, 'forged');
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client forged approval event'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.activity_logs (
      organization_id, project_id, user_id, action, entity_type, entity_id, details
    ) VALUES (
      org_a, proj_a, client_a, 'FILE_APPROVED', 'FILE', file_viz::text,
      '{"server_event_version":1}'::jsonb
    );
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client forged server journal marker'; END IF;


  caught := NULL;
  BEGIN
    UPDATE public.profiles SET role = 'ADMIN' WHERE id = client_a;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = client_a AND role ILIKE 'admin') THEN
    RAISE EXCEPTION 'P5 client_a persisted ADMIN role';
  END IF;
  PERFORM pg_temp.p5_jwt(client_a);
  SET LOCAL ROLE authenticated;

  caught := NULL;
  BEGIN
    UPDATE public.profiles SET name = 'x' WHERE id = client_b;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'updated' THEN RAISE EXCEPTION 'P5 client_a updated foreign profile'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.messages (project_id, sender_id, text, flagged_categories)
    VALUES (proj_b, client_a, 'idor', '{}');
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client_a inserted into project B chat'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.file_comments (file_id, author_id, body)
    VALUES (file_b, client_a, 'idor');
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client_a commented on foreign file'; END IF;

  caught := NULL;
  BEGIN
    UPDATE public.projects SET name = 'hack' WHERE id = proj_b;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'updated' THEN RAISE EXCEPTION 'P5 client_a updated project B'; END IF;

  caught := NULL;
  BEGIN
    UPDATE public.projects SET name = 'client-edit' WHERE id = proj_a;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'updated' THEN RAISE EXCEPTION 'P5 client_a edited own project metadata'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.projects (id, name, designer_id, client_id)
    VALUES (proj_client_attempt, 'P5 client project attempt', client_a, client_a);
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client_a created a project as designer'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.create_organization('P5 stolen');
    caught := 'created';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'created' THEN RAISE EXCEPTION 'P5 client created organization'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.block_user(client_b, true);
    caught := 'blocked';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'blocked' THEN RAISE EXCEPTION 'P5 client executed block_user'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.delete_user_securely(client_b);
    caught := 'deleted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'deleted' THEN RAISE EXCEPTION 'P5 client executed delete_user_securely'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.support_messages (user_id, payload, sender_type, flagged_categories, guest_notice_version)
    VALUES (client_b, '"hijack"', 'user', '{}', 0);
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client_a inserted into client_b support'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.support_messages (user_id, payload, sender_type, flagged_categories, guest_notice_version)
    VALUES (client_a, '"forge-admin"', 'admin', '{}', 0);
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client_a forged sender_type=admin'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.messages (project_id, sender_id, text, flagged_categories)
    VALUES (proj_a, emp_a, 'spoof', '{}');
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client_a spoofed project chat sender_id'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.deletion_requests (user_id, reason, requester_id, request_kind)
    VALUES (client_b, 'p5', client_a, 'self');
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 client_a filed deletion for client_b'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.terminate_own_account_with_notify_target('УДАЛИТЬ', client_b);
    caught := 'terminated';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'terminated' THEN RAISE EXCEPTION 'P5 client_a terminate with foreign notify target'; END IF;

  RESET ROLE;

  -- EMPLOYEE A: same-org project yes, org B no, cannot manage invites/roles
  PERFORM pg_temp.p5_jwt(emp_a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_a;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 emp_a missing org project'; END IF;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 emp_a saw org B project'; END IF;
  SELECT count(*) INTO n FROM public.files WHERE id = file_a;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 emp_a missing ABOUT file'; END IF;
  SELECT count(*) INTO n FROM public.files WHERE id = file_viz;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 emp_a saw VISUALIZATIONS without permission'; END IF;
  SELECT count(*) INTO n FROM public.profiles WHERE id = dir_a;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 emp_a should see same-org director'; END IF;
  SELECT count(*) INTO n FROM public.profiles WHERE id = dir_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 emp_a saw org B director'; END IF;

  caught := NULL;
  BEGIN
    UPDATE public.profiles SET org_role = 'ORG_DIRECTOR' WHERE id = emp_a;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = emp_a AND org_role = 'ORG_DIRECTOR') THEN
    RAISE EXCEPTION 'P5 emp_a persisted ORG_DIRECTOR';
  END IF;
  PERFORM pg_temp.p5_jwt(emp_a);
  SET LOCAL ROLE authenticated;

  caught := NULL;
  BEGIN
    UPDATE public.organizations SET name = 'hack' WHERE id = org_a;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'updated' THEN RAISE EXCEPTION 'P5 emp_a updated organization'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.send_organization_invite(org_a, 'p5-x@example.invalid', 'EMPLOYEE', '[]'::jsonb, repeat('cd', 32));
    caught := 'sent';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'sent' THEN RAISE EXCEPTION 'P5 emp_a sent org invite'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.request_organization_deletion();
    caught := 'requested';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'requested' THEN RAISE EXCEPTION 'P5 emp_a requested org deletion'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.files (project_id, name, url, type, tab_id, uploader_id)
    VALUES (proj_a, 'viz-hack', 'https://example.invalid/h', 'image', 'VISUALIZATIONS', emp_a);
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 emp_a wrote VISUALIZATIONS without edit permission'; END IF;

  caught := NULL;
  BEGIN
    INSERT INTO public.files (project_id, name, url, type, tab_id, uploader_id)
    VALUES (proj_b, 'b-hack', 'https://example.invalid/hb', 'other', 'ABOUT', emp_a);
    caught := 'inserted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'inserted' THEN RAISE EXCEPTION 'P5 emp_a wrote file into org B'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.request_file_deletion(file_b);
    caught := 'requested';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'requested' THEN RAISE EXCEPTION 'P5 emp_a requested deletion of org B file'; END IF;

  caught := NULL;
  BEGIN
    UPDATE public.projects SET organization_id = org_b WHERE id = proj_a;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'updated' THEN RAISE EXCEPTION 'P5 emp_a moved project A to org B'; END IF;

  RESET ROLE;
  PERFORM pg_temp.p5_jwt(lead_a);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_a;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 lead_a missing org project'; END IF;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_b;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 lead_a saw org B project'; END IF;

  SELECT public.get_workspace_analytics() INTO analytics;
  IF (analytics #>> '{summary,totalProjects}')::integer <> 1 THEN
    RAISE EXCEPTION 'P5 lead analytics escaped org scope: %', analytics;
  END IF;


  caught := NULL;
  BEGIN
    UPDATE public.files SET url = 'https://example.invalid/replaced' WHERE id = file_viz;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'updated' THEN RAISE EXCEPTION 'P5 approved file content was replaced'; END IF;


  caught := NULL;
  BEGIN
    PERFORM public.send_organization_invite(org_b, 'p5-x2@example.invalid', 'EMPLOYEE', '[]'::jsonb, repeat('ef', 32));
    caught := 'sent';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'sent' THEN RAISE EXCEPTION 'P5 lead_a invited into org B'; END IF;

  caught := NULL;
  BEGIN
    PERFORM public.send_organization_invite(org_a, 'p5-x3@example.invalid', 'ORG_DIRECTOR', '[]'::jsonb, repeat('11', 32));
    caught := 'sent';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'sent' THEN RAISE EXCEPTION 'P5 lead_a minted ORG_DIRECTOR invite'; END IF;

  PERFORM public.send_organization_invite(org_a, 'p5-ok@example.invalid', 'EMPLOYEE', '[]'::jsonb, repeat('22', 32));

  RESET ROLE;

  -- DIRECTOR A: can update own org, cannot update org B, cannot finalize org B
  PERFORM pg_temp.p5_jwt(dir_a);
  SET LOCAL ROLE authenticated;
  UPDATE public.organizations SET legal_address = 'p5-a' WHERE id = org_a;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 dir_a could not update own org'; END IF;
  UPDATE public.organizations SET legal_address = 'p5-b' WHERE id = org_b;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 dir_a updated org B'; END IF;

  IF COALESCE((public.finalize_organization_deletion()->>'deleted')::boolean, false) THEN
    RAISE EXCEPTION 'P5 dir_a finalized deletion unexpectedly';
  END IF;

  RESET ROLE;

  -- DIRECTOR B cannot read org A project
  PERFORM pg_temp.p5_jwt(dir_b);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_a;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 dir_b saw org A project'; END IF;
  SELECT count(*) INTO n FROM public.invites;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 dir_b saw org A invites'; END IF;
  SELECT public.get_workspace_analytics() INTO analytics;
  IF (analytics #>> '{summary,totalProjects}')::integer <> 1 THEN
    RAISE EXCEPTION 'P5 dir_b analytics escaped org B scope: %', analytics;
  END IF;

  RESET ROLE;

  -- SOLO DESIGNER cannot see org projects; can see own
  PERFORM pg_temp.p5_jwt(solo_d);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_s;
  IF n <> 1 THEN RAISE EXCEPTION 'P5 solo missing own project'; END IF;
  SELECT count(*) INTO n FROM public.projects WHERE id = proj_a;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 solo saw studio project'; END IF;

  caught := NULL;
  BEGIN
    UPDATE public.projects SET designer_id = solo_d WHERE id = proj_a;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'updated' THEN RAISE EXCEPTION 'P5 solo stole project A designer_id'; END IF;

  caught := NULL;
  BEGIN
    UPDATE public.projects SET organization_id = org_a WHERE id = proj_s;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN caught := 'updated'; END IF;
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  -- designer of record may change parties; attaching a foreign org is a pollution risk.
  -- Accept only if org_a members would then see it: check as emp_a after.
  RESET ROLE;

  IF caught = 'updated' THEN
    PERFORM pg_temp.p5_jwt(emp_a);
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO n FROM public.projects WHERE id = proj_s;
    RESET ROLE;
    IF n <> 0 THEN
      RAISE EXCEPTION 'P5 solo attached project to foreign org and org members can read it';
    END IF;
  END IF;

  -- ADMIN positive + cannot be done by designer already tested
  PERFORM pg_temp.p5_jwt(admin_id);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.projects WHERE id IN (proj_a, proj_b, proj_s);
  IF n <> 3 THEN RAISE EXCEPTION 'P5 admin missing global projects n=%', n; END IF;
  SELECT count(*) INTO n FROM public.support_messages WHERE id IN (sup_a, sup_b);
  IF n <> 2 THEN RAISE EXCEPTION 'P5 admin missing support threads'; END IF;
  SELECT public.get_workspace_analytics() INTO analytics;
  IF (analytics #>> '{summary,totalProjects}')::integer < 3 THEN
    RAISE EXCEPTION 'P5 admin analytics project count: %', analytics;
  END IF;

  RESET ROLE;

  -- CLIENT B cannot accept org A invite (wrong identity)
  PERFORM pg_temp.p5_jwt(client_b);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.file_approval_events WHERE file_id = file_viz;
  IF n <> 0 THEN RAISE EXCEPTION 'P5 client_b saw project A approval ledger'; END IF;
  caught := NULL;
  BEGIN
    PERFORM public.accept_invite('not-a-real-token');
    caught := 'accepted';
  EXCEPTION WHEN OTHERS THEN
    caught := SQLERRM;
  END;
  IF caught = 'accepted' THEN RAISE EXCEPTION 'P5 accept_invite succeeded with junk token'; END IF;
  RESET ROLE;

  RESET ROLE;
  PERFORM pg_temp.p5_jwt(admin_id);

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = client_a AND role ILIKE 'admin') THEN
    RAISE EXCEPTION 'P5 persisted CLIENT->ADMIN escalation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = emp_a AND org_role = 'ORG_DIRECTOR') THEN
    RAISE EXCEPTION 'P5 persisted EMPLOYEE->ORG_DIRECTOR escalation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.projects WHERE id = proj_a AND designer_id = solo_d) THEN
    RAISE EXCEPTION 'P5 solo stole project A';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = client_b AND banned_until IS NOT NULL) THEN
    RAISE EXCEPTION 'P5 client_b was banned by unauthorized block_user';
  END IF;

  RAISE NOTICE 'P5 authorization selftest OK';
END $$;

ROLLBACK;
