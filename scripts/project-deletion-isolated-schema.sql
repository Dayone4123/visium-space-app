-- Isolated prerequisite schema for the project-deletion migration.
-- Not a production migration. Names match the live catalog checks.

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY,
  role text NOT NULL,
  blocked_at timestamptz
);

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role ILIKE 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.session_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND blocked_at IS NOT NULL
    );
$$;

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY,
  name text NOT NULL DEFAULT 'fixture',
  client_id uuid,
  designer_id uuid,
  cover_url text,
  image_url text
);

CREATE TABLE IF NOT EXISTS public.files (
  id uuid PRIMARY KEY,
  project_id uuid,
  storage_path text,
  thumbnail_storage_path text,
  url text,
  uploader_id uuid,
  CONSTRAINT files_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY,
  project_id uuid,
  sender_id uuid,
  attachment_url text,
  text text NOT NULL DEFAULT '',
  CONSTRAINT messages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.file_comments (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL,
  CONSTRAINT file_comments_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.project_questionnaires (
  id uuid PRIMARY KEY,
  project_id uuid,
  designer_file_url text,
  client_response_url text,
  CONSTRAINT project_questionnaires_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.registration_notify_targets (
  id uuid PRIMARY KEY,
  profile_id uuid,
  project_id uuid,
  target_type text NOT NULL DEFAULT 'DESIGNER_CLIENT_JOINED',
  CONSTRAINT registration_notify_targets_project_fk FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid,
  CONSTRAINT activity_logs_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.deletion_requests (
  id uuid PRIMARY KEY,
  user_id uuid,
  requester_id uuid,
  request_kind text NOT NULL,
  target_project_id uuid,
  status text NOT NULL,
  reason text,
  CONSTRAINT deletion_requests_kind_check CHECK (request_kind IN ('self', 'designer_client', 'designer_project')),
  CONSTRAINT deletion_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected'))
);

CREATE OR REPLACE FUNCTION public.deletion_requests_protect_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF OLD.status IS NOT DISTINCT FROM 'pending' AND NEW.status IN ('approved', 'rejected') THEN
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid,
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
SET search_path = pg_catalog, public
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

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid,
  action_type text NOT NULL,
  target_user_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_audit_log_action_type_check CHECK (
    action_type IN ('VIEW', 'UPDATE', 'EXPORT', 'DELETE')
  )
);

CREATE TABLE IF NOT EXISTS public.moderation_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid,
  message_id uuid
);

CREATE TABLE IF NOT EXISTS public.consent_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid
);

CREATE TABLE IF NOT EXISTS public.legal_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_key text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.telegram_dispatch_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id uuid
);

CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  name text NOT NULL
);

CREATE OR REPLACE FUNCTION public.enforce_message_edit_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF public.is_platform_admin() THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'message_delete_forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_edit_window ON public.messages;
CREATE TRIGGER messages_edit_window
  BEFORE UPDATE OR DELETE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_message_edit_window();

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA storage TO service_role;
