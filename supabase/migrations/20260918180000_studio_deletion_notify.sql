-- Wave 4C2: studio deletion request / cancel / finalize Telegram event markers.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. Does not backfill historical activity_logs.
-- Does not embed service_role / JWT secrets. No pg_net.

-- ---------------------------------------------------------------------------
-- 1. One marked FINALIZE_ORG_DELETE per organization entity_id
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS activity_logs_marked_finalize_org_uidx
  ON public.activity_logs (entity_id)
  WHERE action = 'FINALIZE_ORG_DELETE'
    AND details->>'telegram_event_version' = '1';

COMMENT ON INDEX public.activity_logs_marked_finalize_org_uidx IS
  'Wave 4C2: one telegram_event_version=1 FINALIZE_ORG_DELETE log per organization.id. Unmarked historical logs are excluded.';

-- Studio DELETE is RPC-only (finalize_organization_deletion). RLS has no DELETE policy,
-- but production still had table-level DELETE for authenticated.
REVOKE DELETE ON TABLE public.organizations FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.organizations TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Request / cancel / finalize RPCs — marked snapshots + row lock
-- Return type changes require DROP + CREATE.
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.request_organization_deletion();
DROP FUNCTION IF EXISTS public.cancel_organization_deletion();
DROP FUNCTION IF EXISTS public.finalize_organization_deletion();

CREATE FUNCTION public.request_organization_deletion()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  uid uuid := auth.uid();
  org_id uuid;
  scheduled timestamptz;
  studio_name text;
  log_id uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT pr.organization_id INTO org_id
  FROM public.profiles pr
  WHERE pr.id = uid;

  IF org_id IS NULL OR NOT public.is_org_director(org_id) THEN
    RAISE EXCEPTION 'Удалить студию может только директор, который её создал';
  END IF;

  SELECT o.deletion_scheduled_at, o.name
  INTO scheduled, studio_name
  FROM public.organizations o
  WHERE o.id = org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Организация не найдена';
  END IF;

  IF scheduled IS NOT NULL THEN
    RETURN jsonb_build_object(
      'scheduled_at', scheduled,
      'notification_event_id', NULL
    );
  END IF;

  scheduled := now() + interval '3 days';
  PERFORM set_config('vizium.allow_org_delete', 'on', true);

  UPDATE public.organizations
  SET
    deletion_requested_at = now(),
    deletion_scheduled_at = scheduled,
    deletion_requested_by = uid
  WHERE id = org_id;

  INSERT INTO public.activity_logs (organization_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    org_id,
    uid,
    'REQUEST_ORG_DELETE',
    'ORGANIZATION',
    org_id::text,
    jsonb_build_object(
      'telegram_event_version', 1,
      'studio_name', NULLIF(btrim(COALESCE(studio_name, '')), ''),
      'telegram_recipient_user_id', uid,
      'scheduled_at', scheduled
    )
  )
  RETURNING id INTO log_id;

  RETURN jsonb_build_object(
    'scheduled_at', scheduled,
    'notification_event_id', log_id
  );
END;
$$;

CREATE FUNCTION public.cancel_organization_deletion()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  uid uuid := auth.uid();
  org_id uuid;
  scheduled timestamptz;
  studio_name text;
  log_id uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT pr.organization_id INTO org_id
  FROM public.profiles pr
  WHERE pr.id = uid;

  IF org_id IS NULL OR NOT public.is_org_director(org_id) THEN
    RAISE EXCEPTION 'Отменить удаление может только директор студии';
  END IF;

  SELECT o.deletion_scheduled_at, o.name
  INTO scheduled, studio_name
  FROM public.organizations o
  WHERE o.id = org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'cancelled', false,
      'notification_event_id', NULL
    );
  END IF;

  IF scheduled IS NULL THEN
    RETURN jsonb_build_object(
      'cancelled', false,
      'notification_event_id', NULL
    );
  END IF;

  PERFORM set_config('vizium.allow_org_delete', 'on', true);

  UPDATE public.organizations
  SET
    deletion_requested_at = NULL,
    deletion_scheduled_at = NULL,
    deletion_requested_by = NULL
  WHERE id = org_id;

  INSERT INTO public.activity_logs (organization_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    org_id,
    uid,
    'CANCEL_ORG_DELETE',
    'ORGANIZATION',
    org_id::text,
    jsonb_build_object(
      'telegram_event_version', 1,
      'studio_name', NULLIF(btrim(COALESCE(studio_name, '')), ''),
      'telegram_recipient_user_id', uid
    )
  )
  RETURNING id INTO log_id;

  RETURN jsonb_build_object(
    'cancelled', true,
    'notification_event_id', log_id
  );
END;
$$;

CREATE FUNCTION public.finalize_organization_deletion()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  uid uuid := auth.uid();
  org_id uuid;
  scheduled timestamptz;
  studio_name text;
  log_id uuid;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  SELECT pr.organization_id INTO org_id
  FROM public.profiles pr
  WHERE pr.id = uid;

  IF org_id IS NULL OR NOT public.is_org_member(org_id) THEN
    RETURN jsonb_build_object(
      'deleted', false,
      'notification_event_id', NULL
    );
  END IF;

  SELECT o.deletion_scheduled_at, o.name
  INTO scheduled, studio_name
  FROM public.organizations o
  WHERE o.id = org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'deleted', false,
      'notification_event_id', NULL
    );
  END IF;

  IF scheduled IS NULL OR scheduled > now() THEN
    RETURN jsonb_build_object(
      'deleted', false,
      'notification_event_id', NULL
    );
  END IF;

  INSERT INTO public.activity_logs (organization_id, user_id, action, entity_type, entity_id, details)
  VALUES (
    org_id,
    uid,
    'FINALIZE_ORG_DELETE',
    'ORGANIZATION',
    org_id::text,
    jsonb_build_object(
      'telegram_event_version', 1,
      'studio_name', NULLIF(btrim(COALESCE(studio_name, '')), ''),
      'telegram_recipient_user_id', uid
    )
  )
  RETURNING id INTO log_id;

  UPDATE public.projects
  SET organization_id = NULL
  WHERE organization_id = org_id;

  UPDATE public.activity_logs
  SET organization_id = NULL
  WHERE organization_id = org_id;

  PERFORM set_config('vizium.allow_org_assign', 'on', true);
  UPDATE public.profiles
  SET
    organization_id = NULL,
    org_role = NULL,
    permissions = '[]'::jsonb
  WHERE organization_id = org_id;

  DELETE FROM public.organizations WHERE id = org_id;

  RETURN jsonb_build_object(
    'deleted', true,
    'notification_event_id', log_id
  );
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'deleted', false,
      'notification_event_id', NULL
    );
END;
$$;

COMMENT ON FUNCTION public.request_organization_deletion() IS
  'Wave 4C2: director-only schedule. Marked REQUEST_ORG_DELETE only on unscheduled→scheduled. FOR UPDATE.';
COMMENT ON FUNCTION public.cancel_organization_deletion() IS
  'Wave 4C2: director-only cancel. Marked CANCEL_ORG_DELETE only on scheduled→unscheduled. FOR UPDATE.';
COMMENT ON FUNCTION public.finalize_organization_deletion() IS
  'Wave 4C2: any is_org_member (unchanged). Marked FINALIZE_ORG_DELETE before DELETE, same transaction. FOR UPDATE. Recipient = actual actor.';

REVOKE ALL ON FUNCTION public.request_organization_deletion() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_organization_deletion() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.finalize_organization_deletion() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_organization_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_organization_deletion() TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_organization_deletion() TO authenticated;

NOTIFY pgrst, 'reload schema';
