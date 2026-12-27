-- Local schema matching the pre-fix user-deletion path. Not for production.
DO $$ BEGIN
  IF current_database() NOT IN ('vizium_del_clean', 'vizium_del_broken') THEN
    RAISE EXCEPTION 'refusing regression outside local databases';
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text,
  name text
);

CREATE TABLE IF NOT EXISTS public.files (
  id uuid PRIMARY KEY,
  uploader_id uuid
);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY,
  sender_id uuid
);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY,
  user_id uuid
);

CREATE TABLE IF NOT EXISTS public.deletion_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  requester_id uuid,
  request_kind text NOT NULL,
  target_project_id uuid,
  status text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deletion_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT deletion_requests_kind_check CHECK (request_kind IN ('self', 'designer_client', 'designer_project'))
);

CREATE OR REPLACE FUNCTION public.deletion_requests_protect_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF OLD.status IS NOT DISTINCT FROM 'pending'
     AND NEW.status IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'deletion_request_terminal_status' USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS deletion_requests_protect_status ON public.deletion_requests;
CREATE TRIGGER deletion_requests_protect_status
  BEFORE UPDATE ON public.deletion_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.deletion_requests_protect_status();

CREATE TABLE IF NOT EXISTS public.deletion_archives (
  id uuid PRIMARY KEY,
  request_id uuid REFERENCES public.deletion_requests(id) ON DELETE SET NULL,
  kind text NOT NULL,
  target_user_id uuid,
  target_project_id uuid,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  entity_type text,
  entity_id text,
  display_name text,
  performed_by uuid,
  performed_by_name text,
  reason text,
  operation_key text,
  status text NOT NULL DEFAULT 'COMPLETED',
  CONSTRAINT deletion_archives_status_check CHECK (status IN ('ARCHIVED', 'COMPLETED', 'FAILED')),
  CONSTRAINT deletion_archives_entity_type_check CHECK (
    entity_type IS NULL OR entity_type IN ('PROJECT', 'CLIENT', 'DESIGNER')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS deletion_archives_active_operation_idx
  ON public.deletion_archives (operation_key)
  WHERE operation_key IS NOT NULL AND status <> 'FAILED';

CREATE OR REPLACE FUNCTION public.protect_deletion_archive_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Deletion history is append-only';
  END IF;
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
     OR OLD.status <> 'ARCHIVED'
     OR NEW.status NOT IN ('COMPLETED', 'FAILED') THEN
    RAISE EXCEPTION 'Only the initial deletion status transition is allowed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_deletion_archive_history ON public.deletion_archives;
CREATE TRIGGER protect_deletion_archive_history
  BEFORE UPDATE OR DELETE ON public.deletion_archives
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_deletion_archive_history();

CREATE OR REPLACE FUNCTION public.delete_user_internal(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;
  DELETE FROM public.files WHERE uploader_id = target_user_id;
  DELETE FROM public.deletion_requests WHERE user_id = target_user_id;
  DELETE FROM public.support_messages WHERE user_id = target_user_id;
  DELETE FROM public.messages WHERE sender_id = target_user_id;
  DELETE FROM public.profiles WHERE id = target_user_id;
  DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

CREATE TABLE IF NOT EXISTS public.regression_meta (
  key text PRIMARY KEY,
  value text NOT NULL
);

INSERT INTO public.regression_meta (key, value)
SELECT 'history_md5', md5(pg_get_functiondef('public.protect_deletion_archive_history()'::regprocedure))
ON CONFLICT (key) DO NOTHING;
