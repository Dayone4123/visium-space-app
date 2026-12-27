-- Комнаты вкладки «Чертежи». Отдельно от visualization_rooms и layout_rooms.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS drawing_rooms text[] NOT NULL DEFAULT '{}';

NOTIFY pgrst, 'reload schema';
