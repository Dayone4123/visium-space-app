-- Email is authoritative when the project owner replaces its client.
-- Do not rewrite historical approvals, file paths or existing projects here.
BEGIN;

CREATE OR REPLACE FUNCTION public.link_client_by_email_on_project_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := nullif(lower(btrim(NEW.client_email)), '');
  v_candidates uuid[];
  v_changed boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_changed := v_email IS DISTINCT FROM nullif(lower(btrim(OLD.client_email)), '')
      OR (OLD.client_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.profiles p WHERE p.id = OLD.client_id
          AND nullif(lower(btrim(p.email)), '') IS NOT DISTINCT FROM v_email
      ));
    IF v_changed AND NOT coalesce((
      auth.uid() = OLD.designer_id
      OR public.is_platform_admin()
      OR coalesce(auth.role(), '') = 'service_role'
    ), false) THEN
      RAISE EXCEPTION 'Сменить клиента может ведущий дизайнер или администратор'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_changed OR (NEW.client_id IS NULL AND v_email IS NOT NULL) THEN
    SELECT array_agg(id) INTO v_candidates
    FROM public.profiles
    WHERE lower(btrim(email)) = v_email AND upper(role) = 'CLIENT';
    IF coalesce(cardinality(v_candidates), 0) > 1 THEN
      RAISE EXCEPTION 'Не удалось однозначно определить клиента. Обратитесь в поддержку';
    END IF;
    -- An unregistered address remains an invitation, never the previous client.
    NEW.client_id := v_candidates[1];
  END IF;
  NEW.client_email := v_email;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.link_client_by_email_on_project_update() FROM PUBLIC, anon, authenticated;
-- Resolve before party protection and assignment-notification bookkeeping.
DROP TRIGGER IF EXISTS trigger_link_client_on_project ON public.projects;
CREATE TRIGGER projects_link_client_by_email
BEFORE INSERT OR UPDATE OF client_email ON public.projects
FOR EACH ROW EXECUTE FUNCTION public.link_client_by_email_on_project_update();
NOTIFY pgrst, 'reload schema';
COMMIT;
