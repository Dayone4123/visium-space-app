BEGIN;

-- Opaque navigation targets for MAX and richer in-app notification routes.
-- The URL token is not a session credential and resolves only for its recipient.

ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS file_id uuid;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS file_version_id uuid;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS focus text;

CREATE TABLE IF NOT EXISTS public.app_deep_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  entity_key text NOT NULL,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  tab text,
  file_id uuid REFERENCES public.files(id) ON DELETE CASCADE,
  file_version_id uuid REFERENCES public.file_versions(id) ON DELETE CASCADE,
  focus text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT app_deep_links_event_unique UNIQUE (recipient_user_id, event_type, entity_key),
  CONSTRAINT app_deep_links_focus_check CHECK (focus IS NULL OR focus IN ('material', 'review', 'remarks', 'questionnaire', 'chat'))
);
CREATE INDEX IF NOT EXISTS app_deep_links_recipient_created_idx
  ON public.app_deep_links (recipient_user_id, created_at DESC);
ALTER TABLE public.app_deep_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_deep_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_deep_links TO service_role;

CREATE OR REPLACE FUNCTION public.resolve_own_app_deep_link(p_link_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  target public.app_deep_links%ROWTYPE;
  actor_role text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO target FROM public.app_deep_links
  WHERE id = p_link_id AND recipient_user_id = auth.uid();
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT upper(role::text) INTO actor_role FROM public.profiles WHERE id = auth.uid();
  IF NOT public.can_view_project_tab(target.project_id, COALESCE(target.tab, 'ABOUT')) THEN RETURN NULL; END IF;
  IF target.file_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.files f WHERE f.id = target.file_id AND f.project_id = target.project_id
  ) THEN RETURN NULL; END IF;
  IF target.file_version_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.file_versions v JOIN public.files f ON f.id = v.file_id
    WHERE v.id = target.file_version_id
      AND f.project_id = target.project_id
      AND (actor_role <> 'CLIENT' OR v.client_visible_at IS NOT NULL)
  ) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'projectId', target.project_id, 'tab', target.tab, 'fileId', target.file_id,
    'versionId', target.file_version_id, 'focus', target.focus
  );
END
$$;
REVOKE ALL ON FUNCTION public.resolve_own_app_deep_link(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_own_app_deep_link(uuid) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
