ALTER TABLE public.deletion_archives
  ADD COLUMN IF NOT EXISTS entity_type text,
  ADD COLUMN IF NOT EXISTS entity_id text,
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS performed_by uuid,
  ADD COLUMN IF NOT EXISTS performed_by_name text,
  ADD COLUMN IF NOT EXISTS reason text,
  ADD COLUMN IF NOT EXISTS operation_key text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'COMPLETED';

ALTER TABLE public.deletion_archives
  DROP CONSTRAINT IF EXISTS deletion_archives_entity_type_check,
  ADD CONSTRAINT deletion_archives_entity_type_check
    CHECK (entity_type IS NULL OR entity_type IN ('PROJECT', 'CLIENT', 'DESIGNER')),
  DROP CONSTRAINT IF EXISTS deletion_archives_status_check,
  ADD CONSTRAINT deletion_archives_status_check
    CHECK (status IN ('ARCHIVED', 'COMPLETED', 'FAILED'));

CREATE INDEX IF NOT EXISTS deletion_archives_entity_type_created_idx
  ON public.deletion_archives (entity_type, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS deletion_archives_active_operation_idx
  ON public.deletion_archives (operation_key)
  WHERE operation_key IS NOT NULL AND status <> 'FAILED';

GRANT UPDATE (status) ON public.deletion_archives TO authenticated;

CREATE OR REPLACE FUNCTION public.protect_deletion_archive_history()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Deletion history is append-only';
  END IF;

  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
     OR OLD.status <> 'ARCHIVED'
     OR NEW.status NOT IN ('COMPLETED', 'FAILED') THEN
    RAISE EXCEPTION 'Only the initial deletion status transition is allowed';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_deletion_archive_history ON public.deletion_archives;
CREATE TRIGGER protect_deletion_archive_history
BEFORE UPDATE OR DELETE ON public.deletion_archives
FOR EACH ROW EXECUTE FUNCTION public.protect_deletion_archive_history();
