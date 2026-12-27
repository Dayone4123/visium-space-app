-- Use the trusted JWT role helper for both modern and legacy PostgREST claims.
BEGIN;
CREATE OR REPLACE FUNCTION public.enforce_file_tab_update_permission()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF public.vizium_request_role() = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF public.can_edit_project_tab(OLD.project_id, OLD.tab_id) THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id = OLD.project_id AND p.client_id = auth.uid()
  ) AND (
    to_jsonb(NEW) - ARRAY['approval_status', 'client_comment']
    = to_jsonb(OLD) - ARRAY['approval_status', 'client_comment']
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Нет права изменять эту вкладку проекта';
END;
$$;
COMMIT;
NOTIFY pgrst, 'reload schema';
