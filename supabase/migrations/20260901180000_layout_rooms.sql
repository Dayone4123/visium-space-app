-- Группы/комнаты для вкладки «Планировки» — тот же сценарий, что visualization_rooms.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS layout_rooms text[] NOT NULL DEFAULT '{}';

NOTIFY pgrst, 'reload schema';
