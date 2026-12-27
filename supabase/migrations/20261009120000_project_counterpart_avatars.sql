-- Allow an authenticated project participant to view the private avatar of the
-- counterpart assigned to the same project. The bucket remains private and
-- signed URL creation still passes through Storage RLS.

BEGIN;

CREATE OR REPLACE FUNCTION public.can_read_avatar_storage(object_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND split_part(object_name, '/', 3) = ''
    AND split_part(object_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND (
      public.is_platform_admin()
      OR (
        public.session_is_active()
        AND (
          split_part(object_name, '/', 1)::uuid = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.projects p
            WHERE (p.designer_id = auth.uid() OR p.client_id = auth.uid())
              AND (
                p.designer_id = split_part(object_name, '/', 1)::uuid
                OR p.client_id = split_part(object_name, '/', 1)::uuid
              )
          )
          OR EXISTS (
            SELECT 1
            FROM public.profiles me
            JOIN public.profiles them
              ON them.id = split_part(object_name, '/', 1)::uuid
            WHERE me.id = auth.uid()
              AND me.role <> 'CLIENT'
              AND me.organization_id IS NOT NULL
              AND me.organization_id = them.organization_id
          )
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.can_read_avatar_storage(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_avatar_storage(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "auth_read_vizium_objects" ON storage.objects;
CREATE POLICY "auth_read_vizium_objects"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      bucket_id IN ('project-files', 'chat-attachments')
      AND public.can_read_vizium_storage(name)
    )
    OR (
      bucket_id = 'avatars'
      AND public.can_read_avatar_storage(name)
    )
  );

NOTIFY pgrst, 'reload schema';
COMMIT;