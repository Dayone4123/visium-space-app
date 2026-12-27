-- Таблица для анкет проектов
CREATE TABLE IF NOT EXISTS project_questionnaires (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('custom', 'default')),
  designer_file_url TEXT,
  client_response_url TEXT,
  answers JSONB DEFAULT '{}',
  current_step INT DEFAULT 0,
  is_completed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(project_id)
);

-- RLS
ALTER TABLE project_questionnaires ENABLE ROW LEVEL SECURITY;

-- Политики: дизайнер и клиент проекта могут видеть и редактировать анкету
CREATE POLICY "Users can view questionnaires for their projects"
  ON project_questionnaires FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_questionnaires.project_id
      AND (p.designer_id = auth.uid() OR p.client_id = auth.uid())
    )
    OR EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'ADMIN')
  );

CREATE POLICY "Users can insert questionnaires for their projects"
  ON project_questionnaires FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_questionnaires.project_id
      AND (p.designer_id = auth.uid() OR p.client_id = auth.uid())
    )
  );

CREATE POLICY "Users can update questionnaires for their projects"
  ON project_questionnaires FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_questionnaires.project_id
      AND (p.designer_id = auth.uid() OR p.client_id = auth.uid())
    )
  );
