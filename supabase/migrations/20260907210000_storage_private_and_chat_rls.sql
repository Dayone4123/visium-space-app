-- Фазы 2–3: чаты/анкеты без IDOR, бакеты чертежей не публичные.

CREATE OR REPLACE FUNCTION public.can_read_vizium_storage(object_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  uid uuid := auth.uid();
  owner_id text := split_part(object_name, '/', 1);
  kind text := split_part(object_name, '/', 2);
  project_id_text text := split_part(object_name, '/', 3);
BEGIN
  IF uid IS NULL THEN
    RETURN false;
  END IF;
  IF public.is_platform_admin() THEN
    RETURN true;
  END IF;
  IF owner_id = uid::text THEN
    RETURN true;
  END IF;
  IF kind = 'projects'
     AND project_id_text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN public.staff_can_touch_project(project_id_text::uuid);
  END IF;
  IF kind = 'chat'
     AND project_id_text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RETURN public.staff_can_touch_project(project_id_text::uuid);
  END IF;
  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_read_vizium_storage(text) TO authenticated, anon;

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "messages_restrict_to_members" ON public.messages;
CREATE POLICY "messages_restrict_to_members"
  ON public.messages
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.staff_can_touch_project(project_id))
  WITH CHECK (public.staff_can_touch_project(project_id));

ALTER TABLE public.project_questionnaires ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "questionnaires_restrict_to_members" ON public.project_questionnaires;
CREATE POLICY "questionnaires_restrict_to_members"
  ON public.project_questionnaires
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (public.staff_can_touch_project(project_id))
  WITH CHECK (public.staff_can_touch_project(project_id));

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "support_restrict_own_or_admin" ON public.support_messages;
CREATE POLICY "support_restrict_own_or_admin"
  ON public.support_messages
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS "file_comments_restrict_to_members" ON public.file_comments;
CREATE POLICY "file_comments_restrict_to_members"
  ON public.file_comments
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.files f
      WHERE f.id = file_comments.file_id
        AND public.staff_can_touch_project(f.project_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.files f
      WHERE f.id = file_comments.file_id
        AND public.staff_can_touch_project(f.project_id)
    )
  );

UPDATE storage.buckets
SET public = false
WHERE id IN ('project-files', 'chat-attachments');

DROP POLICY IF EXISTS "public_read_vizium_buckets" ON storage.objects;
DROP POLICY IF EXISTS "auth_read_vizium_objects" ON storage.objects;
CREATE POLICY "auth_read_vizium_objects"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      bucket_id IN ('project-files', 'chat-attachments', 'avatars')
      AND public.can_read_vizium_storage(name)
    )
  );

DROP POLICY IF EXISTS "anon_guest_chat_select" ON storage.objects;
CREATE POLICY "anon_guest_chat_select"
  ON storage.objects
  FOR SELECT
  TO anon
  USING (
    bucket_id = 'chat-attachments'
    AND split_part(name, '/', 1) = 'guests'
  );
