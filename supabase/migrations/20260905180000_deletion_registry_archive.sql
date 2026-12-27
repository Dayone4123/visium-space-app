-- Реестр удаления: запросы дизайнера, архив после одобрения админом.

ALTER TABLE public.deletion_requests
  ADD COLUMN IF NOT EXISTS requester_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS request_kind text NOT NULL DEFAULT 'self',
  ADD COLUMN IF NOT EXISTS target_project_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'deletion_requests_kind_check'
  ) THEN
    ALTER TABLE public.deletion_requests
      ADD CONSTRAINT deletion_requests_kind_check
      CHECK (request_kind IN ('self', 'designer_client', 'designer_project'));
  END IF;
END $$;

UPDATE public.deletion_requests
SET requester_id = user_id
WHERE requester_id IS NULL;

CREATE INDEX IF NOT EXISTS deletion_requests_status_idx ON public.deletion_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS deletion_requests_requester_idx ON public.deletion_requests (requester_id);

ALTER TABLE public.deletion_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users insert own deletion requests" ON public.deletion_requests;
DROP POLICY IF EXISTS "users read own deletion requests" ON public.deletion_requests;
DROP POLICY IF EXISTS "admins manage deletion requests" ON public.deletion_requests;
DROP POLICY IF EXISTS "designers insert deletion requests" ON public.deletion_requests;
DROP POLICY IF EXISTS "deletion_requests_select" ON public.deletion_requests;
DROP POLICY IF EXISTS "deletion_requests_insert" ON public.deletion_requests;
DROP POLICY IF EXISTS "deletion_requests_update" ON public.deletion_requests;

CREATE POLICY "deletion_requests_select"
  ON public.deletion_requests
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR user_id = auth.uid()
    OR requester_id = auth.uid()
  );

CREATE POLICY "deletion_requests_insert"
  ON public.deletion_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    requester_id = auth.uid()
    AND (
      (request_kind = 'self' AND user_id = auth.uid())
      OR (
        request_kind = 'designer_client'
        AND EXISTS (
          SELECT 1 FROM public.projects p
          WHERE p.designer_id = auth.uid()
            AND p.client_id = user_id
        )
      )
      OR (
        request_kind = 'designer_project'
        AND target_project_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.projects p
          WHERE p.id = target_project_id
            AND p.designer_id = auth.uid()
        )
      )
    )
  );

CREATE POLICY "deletion_requests_update"
  ON public.deletion_requests
  FOR UPDATE
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

GRANT SELECT, INSERT ON public.deletion_requests TO authenticated;
GRANT UPDATE ON public.deletion_requests TO authenticated;

CREATE TABLE IF NOT EXISTS public.deletion_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid REFERENCES public.deletion_requests(id) ON DELETE SET NULL,
  kind text NOT NULL,
  target_user_id uuid,
  target_project_id uuid,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS deletion_archives_created_idx ON public.deletion_archives (created_at DESC);

ALTER TABLE public.deletion_archives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deletion_archives_admin" ON public.deletion_archives;
CREATE POLICY "deletion_archives_admin"
  ON public.deletion_archives
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

GRANT SELECT, INSERT ON public.deletion_archives TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('deletion-archive', 'deletion-archive', false, 104857600)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "admins_deletion_archive" ON storage.objects;
CREATE POLICY "admins_deletion_archive"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'deletion-archive'
    AND public.is_platform_admin()
  )
  WITH CHECK (
    bucket_id = 'deletion-archive'
    AND public.is_platform_admin()
  );

NOTIFY pgrst, 'reload schema';
