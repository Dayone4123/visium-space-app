-- Голоса «Полезно» в базе знаний: один голос на пользователя и статью.

CREATE TABLE IF NOT EXISTS public.knowledge_helpful (
  article_id integer NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (article_id, user_id)
);

CREATE INDEX IF NOT EXISTS knowledge_helpful_article_idx
  ON public.knowledge_helpful (article_id);

ALTER TABLE public.knowledge_helpful ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS knowledge_helpful_select ON public.knowledge_helpful;
CREATE POLICY knowledge_helpful_select
  ON public.knowledge_helpful
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS knowledge_helpful_insert ON public.knowledge_helpful;
CREATE POLICY knowledge_helpful_insert
  ON public.knowledge_helpful
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS knowledge_helpful_delete ON public.knowledge_helpful;
CREATE POLICY knowledge_helpful_delete
  ON public.knowledge_helpful
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

GRANT SELECT ON public.knowledge_helpful TO anon, authenticated;
GRANT INSERT, DELETE ON public.knowledge_helpful TO authenticated;
