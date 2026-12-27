BEGIN;
CREATE OR REPLACE FUNCTION public.protect_file_validation_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user IN ('postgres', 'supabase_admin')
     OR public.vizium_request_role() = 'service_role' THEN RETURN NEW; END IF;
  IF NEW.content_validation_status IS DISTINCT FROM OLD.content_validation_status
     OR NEW.content_validation_details IS DISTINCT FROM OLD.content_validation_details
     OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256
     OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
     OR NEW.scan_details IS DISTINCT FROM OLD.scan_details THEN
    RAISE EXCEPTION 'file validation fields are server-managed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
COMMIT;
NOTIFY pgrst, 'reload schema';
