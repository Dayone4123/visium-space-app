-- Комнаты визуализаций (создаёт дизайнер) и комментарии к файлам.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS visualization_rooms text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS public.file_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id uuid NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS file_comments_file_id_idx ON public.file_comments (file_id, created_at);

ALTER TABLE public.file_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "file_comments_select" ON public.file_comments;
CREATE POLICY "file_comments_select"
  ON public.file_comments
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.files f
      JOIN public.projects p ON p.id = f.project_id
      WHERE f.id = file_comments.file_id
        AND (
          p.designer_id = auth.uid()
          OR p.client_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
          )
        )
    )
  );

DROP POLICY IF EXISTS "file_comments_insert" ON public.file_comments;
CREATE POLICY "file_comments_insert"
  ON public.file_comments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.files f
      JOIN public.projects p ON p.id = f.project_id
      WHERE f.id = file_comments.file_id
        AND (
          p.designer_id = auth.uid()
          OR p.client_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
          )
        )
    )
  );

DROP POLICY IF EXISTS "file_comments_delete" ON public.file_comments;
CREATE POLICY "file_comments_delete"
  ON public.file_comments
  FOR DELETE
  TO authenticated
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    )
  );

GRANT SELECT, INSERT, DELETE ON public.file_comments TO authenticated;

NOTIFY pgrst, 'reload schema';
