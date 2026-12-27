-- Запрет XSS/малвари в Storage: svg/html/js/exe и опасные Content-Type.
-- Не трогаем CAD/Office: там свой MIME, часто application/octet-stream.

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

  IF object_name ~ '\.(svgz?|html?|xhtml|m?js|cjs|wasm|exe|dll|bat|cmd|ps1|php|sh|htm|jar|apk)$' THEN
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
