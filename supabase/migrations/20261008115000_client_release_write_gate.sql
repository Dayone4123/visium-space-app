BEGIN;

CREATE TABLE IF NOT EXISTS public.app_release_control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  minimum_write_protocol integer NOT NULL DEFAULT 1 CHECK (minimum_write_protocol >= 0),
  write_mode text NOT NULL DEFAULT 'OPEN' CHECK (write_mode IN ('OPEN', 'DRAIN', 'BLOCKED')),
  active_release text,
  message text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

INSERT INTO public.app_release_control (singleton, minimum_write_protocol, write_mode, message)
VALUES (true, 1, 'OPEN', '')
ON CONFLICT (singleton) DO NOTHING;

ALTER TABLE public.app_release_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_release_control FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.vizium_request_role()
RETURNS text
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  direct_role text := current_setting('request.jwt.claim.role', true);
  claims jsonb;
BEGIN
  IF NULLIF(direct_role, '') IS NOT NULL THEN
    RETURN direct_role;
  END IF;
  BEGIN
    claims := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb;
    RETURN COALESCE(claims ->> 'role', '');
  EXCEPTION WHEN others THEN
    RETURN '';
  END;
END
$$;

CREATE OR REPLACE FUNCTION public.vizium_request_client_protocol()
RETURNS integer
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  raw_headers text := current_setting('request.headers', true);
  client_info text := '';
  match text[];
BEGIN
  IF NULLIF(raw_headers, '') IS NULL THEN RETURN 0; END IF;
  BEGIN
    client_info := COALESCE((raw_headers::jsonb ->> 'x-client-info'), '');
  EXCEPTION WHEN others THEN
    RETURN 0;
  END;
  match := regexp_match(client_info, '(?:^|[[:space:],;])vizium-protocol/([0-9]+)(?:$|[[:space:],;])');
  IF match IS NULL THEN RETURN 0; END IF;
  RETURN match[1]::integer;
END
$$;

CREATE OR REPLACE FUNCTION public.vizium_client_write_allowed()
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  control public.app_release_control%ROWTYPE;
  request_role text := public.vizium_request_role();
BEGIN
  -- Preserve the originating HTTP role inside SECURITY DEFINER RPCs. An
  -- authenticated request must not inherit the function owner's bypass.
  IF request_role = 'service_role' THEN
    RETURN true;
  END IF;
  IF request_role NOT IN ('anon', 'authenticated') THEN
    RETURN current_user IN ('postgres', 'supabase_admin')
      OR session_user IN ('postgres', 'supabase_admin');
  END IF;
  SELECT * INTO control FROM public.app_release_control WHERE singleton;
  RETURN control.write_mode = 'OPEN'
    AND public.vizium_request_client_protocol() >= control.minimum_write_protocol;
END
$$;

CREATE OR REPLACE FUNCTION public.assert_vizium_client_write_allowed()
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  control public.app_release_control%ROWTYPE;
BEGIN
  IF public.vizium_client_write_allowed() THEN RETURN; END IF;
  SELECT * INTO control FROM public.app_release_control WHERE singleton;
  RAISE EXCEPTION 'VIZIUM_CLIENT_UPGRADE_REQUIRED: %',
    COALESCE(NULLIF(control.message, ''), 'client_write_blocked')
    USING ERRCODE = '55000',
      HINT = format('minimum_protocol=%s write_mode=%s',
        control.minimum_write_protocol, control.write_mode);
END
$$;

CREATE OR REPLACE FUNCTION public.enforce_vizium_client_write_protocol()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM public.assert_vizium_client_write_allowed();
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.get_client_release_state()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT jsonb_build_object(
    'minimumProtocol', minimum_write_protocol,
    'writeMode', write_mode,
    'activeRelease', active_release,
    'message', message
  )
  FROM public.app_release_control
  WHERE singleton
$$;

CREATE OR REPLACE FUNCTION public.set_app_release_control(
  p_minimum_write_protocol integer,
  p_write_mode text,
  p_active_release text DEFAULT NULL,
  p_message text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF public.vizium_request_role() <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'release_control_forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_minimum_write_protocol < 0 OR p_write_mode NOT IN ('OPEN', 'DRAIN', 'BLOCKED') THEN
    RAISE EXCEPTION 'invalid_release_control' USING ERRCODE = '22023';
  END IF;
  UPDATE public.app_release_control
  SET minimum_write_protocol = p_minimum_write_protocol,
      write_mode = p_write_mode,
      active_release = NULLIF(p_active_release, ''),
      message = COALESCE(p_message, ''),
      updated_at = clock_timestamp()
  WHERE singleton;
  RETURN public.get_client_release_state();
END
$$;

REVOKE ALL ON FUNCTION public.vizium_request_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.vizium_request_client_protocol() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.vizium_client_write_allowed() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assert_vizium_client_write_allowed() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_vizium_client_write_protocol() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_client_release_state() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_app_release_control(integer, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_client_release_state() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_app_release_control(integer, text, text, text) TO service_role;

DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT DISTINCT table_schema, table_name
    FROM information_schema.role_table_grants
    WHERE grantee IN ('anon', 'authenticated')
      AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
      AND table_schema IN ('public', 'storage')
      AND NOT (table_schema = 'public' AND table_name = 'app_release_control')
  LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = target.table_schema
        AND c.relname = target.table_name
        AND c.relkind IN ('r', 'p')
    ) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS vizium_client_write_protocol_guard ON %I.%I',
        target.table_schema, target.table_name);
      EXECUTE format(
        'CREATE TRIGGER vizium_client_write_protocol_guard BEFORE INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_vizium_client_write_protocol()',
        target.table_schema, target.table_name
      );
    END IF;
  END LOOP;
END
$$;

COMMENT ON TABLE public.app_release_control IS
  'Runtime write gate for staged client releases. Protocol 1 is the preparatory shell; protocol 2 is content versions.';
COMMENT ON FUNCTION public.vizium_request_client_protocol() IS
  'Parses vizium-protocol/N from the CORS-safe x-client-info request header.';

COMMIT;

NOTIFY pgrst, 'reload schema';
