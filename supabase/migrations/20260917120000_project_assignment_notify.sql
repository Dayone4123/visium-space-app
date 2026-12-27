-- Wave 4A1: server-maintained project assignment notify version.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. Does not UPDATE existing project rows.
-- Existing rows keep DEFAULT 0 (historical gate). No backfill to 1.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS assignment_notify_version bigint NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.projects.assignment_notify_version IS
  'Server-maintained. 0 = historical / no client party. Increments when client_id or normalized client_email actually changes. Browser values are overwritten.';

CREATE OR REPLACE FUNCTION public.projects_sync_assignment_notify()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  new_email text;
  old_email text;
  has_party boolean;
BEGIN
  new_email := lower(trim(COALESCE(NEW.client_email, '')));
  IF new_email = '' THEN
    new_email := NULL;
  END IF;
  has_party := NEW.client_id IS NOT NULL OR new_email IS NOT NULL;

  IF TG_OP = 'INSERT' THEN
    IF has_party THEN
      NEW.assignment_notify_version := 1;
    ELSE
      NEW.assignment_notify_version := 0;
    END IF;
    RETURN NEW;
  END IF;

  old_email := lower(trim(COALESCE(OLD.client_email, '')));
  IF old_email = '' THEN
    old_email := NULL;
  END IF;

  IF NEW.client_id IS DISTINCT FROM OLD.client_id
     OR new_email IS DISTINCT FROM old_email THEN
    NEW.assignment_notify_version := COALESCE(OLD.assignment_notify_version, 0) + 1;
  ELSE
    NEW.assignment_notify_version := COALESCE(OLD.assignment_notify_version, 0);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS projects_sync_assignment_notify ON public.projects;
CREATE TRIGGER projects_sync_assignment_notify
  BEFORE INSERT OR UPDATE ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.projects_sync_assignment_notify();
