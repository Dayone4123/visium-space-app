-- Эшелонированная защита вложений без ClamAV:
-- 1) жёсткая проверка имени (двойные/исполняемые расширения) в Storage trigger;
-- 2) статус внешней облачной проверки по SHA-256 (не грузит RAM VPS);
-- 3) отключение очереди ClamAV.

CREATE OR REPLACE FUNCTION storage.protect_object_kind()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  object_name text := lower(coalesce(NEW.name, ''));
  mime text := lower(coalesce(NEW.metadata->>'mimetype', NEW.metadata->>'contentType', ''));
BEGIN
  IF NEW.bucket_id NOT IN ('project-files', 'chat-attachments', 'avatars', 'projects', 'consent-logs', 'deletion-archive') THEN
    RETURN NEW;
  END IF;

  -- Исполняемый хвост в любом сегменте: virus.exe, smeta.xlsx.exe, file.exe.pdf
  IF object_name ~ '\.(exe|dll|bat|cmd|com|scr|msi|ps1|m?js|cjs|vbs|wsf|jar|apk|sh|php|html?|xhtml|svgz?|wasm)(\.|$)' THEN
    RAISE EXCEPTION 'Этот тип файла нельзя загружать';
  END IF;

  IF mime ~ '^(text/html|application/xhtml\+xml|image/svg\+xml|text/javascript|application/javascript|application/x-javascript|text/xml|application/xml)' THEN
    RAISE EXCEPTION 'Этот тип файла нельзя загружать';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS objects_protect_kind ON storage.objects;
CREATE TRIGGER objects_protect_kind
  BEFORE INSERT OR UPDATE ON storage.objects
  FOR EACH ROW
  EXECUTE FUNCTION storage.protect_object_kind();

DROP TRIGGER IF EXISTS objects_enqueue_virus_scan ON storage.objects;

ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS scan_status text NOT NULL DEFAULT 'PENDING';

ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS scan_details jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'files_scan_status_check'
  ) THEN
    ALTER TABLE public.files
      ADD CONSTRAINT files_scan_status_check
      CHECK (scan_status IN ('CLEAN', 'PENDING', 'REJECTED'));
  END IF;
END
$$;

COMMENT ON COLUMN public.files.scan_status IS
  'PENDING до внешней проверки, CLEAN после чистого verdict, REJECTED если облако отклонило.';
COMMENT ON COLUMN public.files.scan_details IS
  'JSON с sha256 и ответом TIP. Тело файла на VPS в RAM не загружается.';
