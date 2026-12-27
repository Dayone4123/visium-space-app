-- Phase 2B: optional thumbnail object path for project files.
-- Idempotent: deploy-ui.yml may re-run this file.

ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS thumbnail_storage_path text NULL;

COMMENT ON COLUMN public.files.thumbnail_storage_path IS
  'Private Storage path of a generated preview object. NULL = use storage_path for grid preview. Never a signed URL.';

-- Album tabs: CLIENT cannot change this column (enforce_file_tab_update_permission
-- allows only approval_status + client_comment). QUESTIONNAIRE/CONTACT CLIENT has
-- can_edit_project_tab, so this trigger blocks arbitrary preview-path substitution
-- while still allowing the uploader's first NULL → path write.
CREATE OR REPLACE FUNCTION public.protect_file_thumbnail_path()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.thumbnail_storage_path IS NOT DISTINCT FROM OLD.thumbnail_storage_path THEN
    RETURN NEW;
  END IF;

  IF public.can_edit_project_tab(OLD.project_id, OLD.tab_id)
     AND NOT EXISTS (
       SELECT 1
       FROM public.projects p
       WHERE p.id = OLD.project_id
         AND p.client_id = auth.uid()
     ) THEN
    RETURN NEW;
  END IF;

  IF OLD.uploader_id = auth.uid()
     AND OLD.thumbnail_storage_path IS NULL
     AND NEW.thumbnail_storage_path IS NOT NULL
     AND btrim(NEW.thumbnail_storage_path) <> ''
     AND (to_jsonb(NEW) - 'thumbnail_storage_path')
       = (to_jsonb(OLD) - 'thumbnail_storage_path')
     AND (
       NEW.thumbnail_storage_path
         = regexp_replace(OLD.storage_path, '([^/]+)\.[^./]+$', 'thumbs/\1.webp')
       OR NEW.thumbnail_storage_path
         = regexp_replace(OLD.storage_path, '([^/]+)\.[^./]+$', 'thumbs/\1.jpg')
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Нельзя менять путь превью';
END;
$$;

DROP TRIGGER IF EXISTS files_protect_thumbnail_path ON public.files;
CREATE TRIGGER files_protect_thumbnail_path
  BEFORE UPDATE ON public.files
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_file_thumbnail_path();
