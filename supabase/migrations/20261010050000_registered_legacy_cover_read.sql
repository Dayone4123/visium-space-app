-- Read migrated covers only when the exact object is registered on an accessible project.
-- Restrictive quarantine/version policies continue to apply; no anonymous access.
DROP POLICY IF EXISTS auth_read_registered_legacy_project_covers ON storage.objects;
CREATE POLICY auth_read_registered_legacy_project_covers ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'project-files'
  AND split_part(name, '/', 1) = 'covers'
  AND public.session_is_active()
  AND EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.id::text = split_part(storage.objects.name, '/', 2)
      AND public.can_view_project_tab(p.id, 'ABOUT')
      AND p.cover_url IN (
        'https://wgvvcvakgzzybrlxiaow.supabase.co/storage/v1/object/public/project-files/' || storage.objects.name,
        'https://api.vizium-space.ru/storage/v1/object/public/project-files/' || storage.objects.name
      )
  )
);