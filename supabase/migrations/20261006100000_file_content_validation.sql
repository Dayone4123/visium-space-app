-- Server-side content validation gate for newly uploaded project files.

ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS content_validation_status text,
  ADD COLUMN IF NOT EXISTS content_validation_details jsonb NOT NULL DEFAULT '{}'::jsonb;

SET request.jwt.claim.role = 'service_role';
UPDATE public.files
SET content_validation_status = 'LEGACY'
WHERE content_validation_status IS NULL;
RESET request.jwt.claim.role;

ALTER TABLE public.files
  ALTER COLUMN content_validation_status SET DEFAULT 'PENDING',
  ALTER COLUMN content_validation_status SET NOT NULL;

UPDATE storage.buckets
SET file_size_limit = 73400320
WHERE id IN ('project-files', 'chat-attachments')
  AND (file_size_limit IS NULL OR file_size_limit > 73400320);

ALTER TABLE public.files DROP CONSTRAINT IF EXISTS files_content_validation_status_check;
ALTER TABLE public.files
  ADD CONSTRAINT files_content_validation_status_check
  CHECK (content_validation_status IN ('PENDING', 'CLEAN', 'REJECTED', 'LEGACY'));

CREATE OR REPLACE FUNCTION public.protect_file_validation_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user IN ('postgres', 'supabase_admin')
     OR current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF NEW.content_validation_status IS DISTINCT FROM OLD.content_validation_status
     OR NEW.content_validation_details IS DISTINCT FROM OLD.content_validation_details
     OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
     OR NEW.scan_details IS DISTINCT FROM OLD.scan_details THEN
    RAISE EXCEPTION 'file validation fields are server-managed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS files_protect_validation_fields ON public.files;
CREATE TRIGGER files_protect_validation_fields
  BEFORE UPDATE ON public.files
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_file_validation_fields();

DROP POLICY IF EXISTS files_content_validation_select ON public.files;
CREATE POLICY files_content_validation_select
  ON public.files
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    content_validation_status IN ('CLEAN', 'LEGACY')
    OR uploader_id = auth.uid()
    OR public.is_platform_admin()
  );

CREATE INDEX IF NOT EXISTS files_content_validation_pending_idx
  ON public.files (created_at)
  WHERE content_validation_status = 'PENDING';

COMMENT ON COLUMN public.files.content_validation_status IS
  'Server-validated file signature: PENDING, CLEAN, REJECTED, or LEGACY for pre-gate rows.';
COMMENT ON COLUMN public.files.content_validation_details IS
  'Server-written result of content signature validation; contains no file body.';

NOTIFY pgrst, 'reload schema';
