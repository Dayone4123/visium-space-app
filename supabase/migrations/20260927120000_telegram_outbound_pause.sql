-- Article 12 pause for Telegram claim RPCs.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Legacy claim functions stay paused and do not insert or reclaim queue rows.
-- An older migration that recreates those functions is rewritten back to the stub.
-- Sending claims live on separate functions. Edge calls them only when
-- TELEGRAM_OUTBOUND is exactly "on". This file never sets that value.

CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch_enabled(
  p_event_type text,
  p_entity_id uuid,
  p_recipient_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rec public.telegram_dispatch_log%ROWTYPE;
  jwt_role text;
BEGIN
  IF to_regprocedure('auth.role()') IS NULL THEN
    RETURN 'paused';
  END IF;
  EXECUTE 'SELECT auth.role()' INTO jwt_role;
  IF coalesce(jwt_role, '') IS DISTINCT FROM 'service_role' THEN
    RETURN 'paused';
  END IF;

  IF p_event_type IS NULL OR p_event_type = '' OR p_entity_id IS NULL OR p_recipient_user_id IS NULL THEN
    RETURN 'invalid';
  END IF;

  INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status)
  VALUES (p_event_type, p_entity_id, p_recipient_user_id, 'pending')
  ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING
  RETURNING * INTO rec;

  IF FOUND THEN
    RETURN 'claimed';
  END IF;

  SELECT * INTO rec
  FROM public.telegram_dispatch_log
  WHERE event_type = p_event_type
    AND entity_id = p_entity_id
    AND recipient_user_id = p_recipient_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'invalid';
  END IF;

  IF rec.status = 'sent' THEN
    RETURN 'already_sent';
  END IF;

  IF rec.status = 'failed'
     OR (rec.status = 'pending' AND rec.updated_at < now() - interval '30 seconds') THEN
    UPDATE public.telegram_dispatch_log
    SET status = 'pending',
        last_error = NULL,
        updated_at = now()
    WHERE id = rec.id;
    RETURN 'claimed';
  END IF;

  RETURN 'in_flight';
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch_batch_enabled(
  p_event_type text,
  p_entity_ids uuid[],
  p_recipient_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ids uuid[];
  n int;
  rec public.telegram_dispatch_log%ROWTYPE;
  existing_count int := 0;
  sent_count int := 0;
  has_fresh_pending boolean := false;
  jwt_role text;
BEGIN
  IF to_regprocedure('auth.role()') IS NULL THEN
    RETURN 'paused';
  END IF;
  EXECUTE 'SELECT auth.role()' INTO jwt_role;
  IF coalesce(jwt_role, '') IS DISTINCT FROM 'service_role' THEN
    RETURN 'paused';
  END IF;

  IF p_event_type IS NULL OR p_event_type = '' OR p_recipient_user_id IS NULL THEN
    RETURN 'invalid';
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT x
    FROM unnest(COALESCE(p_entity_ids, ARRAY[]::uuid[])) AS x
    WHERE x IS NOT NULL
    ORDER BY x
  ) INTO ids;

  n := COALESCE(array_length(ids, 1), 0);
  IF n < 1 OR n > 40 THEN
    RETURN 'invalid';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      p_event_type || chr(31) || p_recipient_user_id::text || chr(31) || array_to_string(ids, ','),
      0
    )
  );

  FOR rec IN
    SELECT *
    FROM public.telegram_dispatch_log
    WHERE event_type = p_event_type
      AND recipient_user_id = p_recipient_user_id
      AND entity_id = ANY (ids)
    ORDER BY entity_id
    FOR UPDATE
  LOOP
    existing_count := existing_count + 1;
    IF rec.status = 'sent' THEN
      sent_count := sent_count + 1;
    ELSIF rec.status = 'pending' AND rec.updated_at >= now() - interval '30 seconds' THEN
      has_fresh_pending := true;
    END IF;
  END LOOP;

  IF has_fresh_pending THEN
    RETURN 'in_flight';
  END IF;

  IF existing_count = n AND sent_count = n THEN
    RETURN 'already_sent';
  END IF;

  IF sent_count > 0 THEN
    RETURN 'in_flight';
  END IF;

  INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status, last_error, updated_at)
  SELECT p_event_type, x, p_recipient_user_id, 'pending', NULL, now()
  FROM unnest(ids) AS x
  ON CONFLICT (event_type, entity_id, recipient_user_id)
  DO UPDATE SET
    status = 'pending',
    last_error = NULL,
    updated_at = now();

  RETURN 'claimed';
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch(
  p_event_type text,
  p_entity_id uuid,
  p_recipient_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- telegram_claim_stub
  RETURN 'paused';
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch_batch(
  p_event_type text,
  p_entity_ids uuid[],
  p_recipient_user_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- telegram_claim_stub
  RETURN 'paused';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_telegram_dispatch(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_telegram_dispatch_batch(text, uuid[], uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_telegram_dispatch_enabled(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_telegram_dispatch_batch_enabled(text, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch(text, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch_batch(text, uuid[], uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch_enabled(text, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch_batch_enabled(text, uuid[], uuid) TO service_role;

DROP EVENT TRIGGER IF EXISTS enforce_telegram_outbound_pause;

CREATE OR REPLACE FUNCTION public.enforce_telegram_outbound_pause()
RETURNS event_trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cmd record;
  fn_name text;
  fn_args text;
  fn_body text;
BEGIN
  IF coalesce(current_setting('vizium.telegram_claim_rewrite', true), '') = '1' THEN
    RETURN;
  END IF;
  PERFORM set_config('vizium.telegram_claim_rewrite', '1', true);

  IF TG_TAG IN ('CREATE FUNCTION', 'ALTER FUNCTION') THEN
    FOR cmd IN
      SELECT objid
      FROM pg_event_trigger_ddl_commands()
      WHERE command_tag IN ('CREATE FUNCTION', 'ALTER FUNCTION')
    LOOP
      SELECT p.proname, pg_get_function_identity_arguments(p.oid), p.prosrc
      INTO fn_name, fn_args, fn_body
      FROM pg_proc p
      WHERE p.oid = cmd.objid;

      IF fn_name = 'claim_telegram_dispatch'
         AND fn_args = 'p_event_type text, p_entity_id uuid, p_recipient_user_id uuid'
         AND position('telegram_claim_stub' IN coalesce(fn_body, '')) = 0 THEN
        EXECUTE $stub$
          CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch(
            p_event_type text,
            p_entity_id uuid,
            p_recipient_user_id uuid
          )
          RETURNS text
          LANGUAGE plpgsql
          SECURITY DEFINER
          SET search_path = public
          AS $body$
          BEGIN
            -- telegram_claim_stub
            RETURN 'paused';
          END;
          $body$
        $stub$;
      ELSIF fn_name = 'claim_telegram_dispatch_batch'
         AND fn_args = 'p_event_type text, p_entity_ids uuid[], p_recipient_user_id uuid'
         AND position('telegram_claim_stub' IN coalesce(fn_body, '')) = 0 THEN
        EXECUTE $stub$
          CREATE OR REPLACE FUNCTION public.claim_telegram_dispatch_batch(
            p_event_type text,
            p_entity_ids uuid[],
            p_recipient_user_id uuid
          )
          RETURNS text
          LANGUAGE plpgsql
          SECURITY DEFINER
          SET search_path = public
          AS $body$
          BEGIN
            -- telegram_claim_stub
            RETURN 'paused';
          END;
          $body$
        $stub$;
      END IF;
    END LOOP;
  END IF;

  EXECUTE 'REVOKE ALL ON FUNCTION public.claim_telegram_dispatch(text, uuid, uuid) FROM PUBLIC, anon, authenticated';
  EXECUTE 'REVOKE ALL ON FUNCTION public.claim_telegram_dispatch_batch(text, uuid[], uuid) FROM PUBLIC, anon, authenticated';
  EXECUTE 'REVOKE ALL ON FUNCTION public.claim_telegram_dispatch_enabled(text, uuid, uuid) FROM PUBLIC, anon, authenticated';
  EXECUTE 'REVOKE ALL ON FUNCTION public.claim_telegram_dispatch_batch_enabled(text, uuid[], uuid) FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch(text, uuid, uuid) TO service_role';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch_batch(text, uuid[], uuid) TO service_role';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch_enabled(text, uuid, uuid) TO service_role';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.claim_telegram_dispatch_batch_enabled(text, uuid[], uuid) TO service_role';
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_telegram_outbound_pause() FROM PUBLIC, anon, authenticated;

CREATE EVENT TRIGGER enforce_telegram_outbound_pause
  ON ddl_command_end
  WHEN TAG IN ('CREATE FUNCTION', 'ALTER FUNCTION')
  EXECUTE FUNCTION public.enforce_telegram_outbound_pause();

DO $$
DECLARE
  legacy_body text;
  batch_body text;
BEGIN
  SELECT p.prosrc INTO legacy_body
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'claim_telegram_dispatch'
    AND pg_get_function_identity_arguments(p.oid) = 'p_event_type text, p_entity_id uuid, p_recipient_user_id uuid';
  SELECT p.prosrc INTO batch_body
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname = 'claim_telegram_dispatch_batch'
    AND pg_get_function_identity_arguments(p.oid) = 'p_event_type text, p_entity_ids uuid[], p_recipient_user_id uuid';
  IF position('telegram_claim_stub' IN coalesce(legacy_body, '')) = 0
     OR position('telegram_claim_stub' IN coalesce(batch_body, '')) = 0 THEN
    RAISE EXCEPTION 'telegram claim stub missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_event_trigger WHERE evtname = 'enforce_telegram_outbound_pause'
  ) THEN
    RAISE EXCEPTION 'telegram claim pause trigger missing';
  END IF;
END
$$;
