-- Wave 3B: questionnaire telegram_epoch + historical SENT seed
-- + server-maintained project workflow notify version / last-added stage.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. No secrets.

-- ---------------------------------------------------------------------------
-- 1. Questionnaire epoch
-- ---------------------------------------------------------------------------

ALTER TABLE public.project_questionnaires
  ADD COLUMN IF NOT EXISTS telegram_epoch integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.project_questionnaires.telegram_epoch IS
  'Server-maintained notification cycle. Increments once per reset-like wipe. Browser values are overwritten.';

CREATE OR REPLACE FUNCTION public.questionnaires_sync_telegram_epoch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.telegram_epoch := 0;
    RETURN NEW;
  END IF;

  -- One UPDATE that wipes several fields still bumps epoch exactly once.
  IF (OLD.is_completed IS TRUE AND NEW.is_completed IS FALSE)
     OR (OLD.designer_file_url IS NOT NULL AND NEW.designer_file_url IS NULL)
     OR (OLD.client_response_url IS NOT NULL AND NEW.client_response_url IS NULL) THEN
    NEW.telegram_epoch := COALESCE(OLD.telegram_epoch, 0) + 1;
  ELSE
    NEW.telegram_epoch := COALESCE(OLD.telegram_epoch, 0);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS questionnaires_sync_telegram_epoch ON public.project_questionnaires;
CREATE TRIGGER questionnaires_sync_telegram_epoch
  BEFORE INSERT OR UPDATE ON public.project_questionnaires
  FOR EACH ROW
  EXECUTE FUNCTION public.questionnaires_sync_telegram_epoch();

-- ---------------------------------------------------------------------------
-- 2. Seed historical current states as already SENT (epoch 0). No Telegram.
-- ---------------------------------------------------------------------------

INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status)
SELECT 'QUESTIONNAIRE_READY_E0', q.id, p.client_id, 'sent'
FROM public.project_questionnaires q
JOIN public.projects p ON p.id = q.project_id
WHERE q.mode = 'default'
  AND p.client_id IS NOT NULL
ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING;

INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status)
SELECT 'QUESTIONNAIRE_FILE_DESIGNER_E0', q.id, p.client_id, 'sent'
FROM public.project_questionnaires q
JOIN public.projects p ON p.id = q.project_id
WHERE q.designer_file_url IS NOT NULL
  AND p.client_id IS NOT NULL
ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING;

INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status)
SELECT 'QUESTIONNAIRE_FILE_CLIENT_E0', q.id, p.designer_id, 'sent'
FROM public.project_questionnaires q
JOIN public.projects p ON p.id = q.project_id
WHERE q.client_response_url IS NOT NULL
  AND p.designer_id IS NOT NULL
ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING;

INSERT INTO public.telegram_dispatch_log (event_type, entity_id, recipient_user_id, status)
SELECT 'QUESTIONNAIRE_DONE_E0', q.id, p.designer_id, 'sent'
FROM public.project_questionnaires q
JOIN public.projects p ON p.id = q.project_id
WHERE q.is_completed IS TRUE
  AND p.designer_id IS NOT NULL
ON CONFLICT (event_type, entity_id, recipient_user_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Project stage transition state
-- ---------------------------------------------------------------------------

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS workflow_notify_version bigint NOT NULL DEFAULT 0;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS workflow_last_added_stage text NULL;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS workflow_notify_changed_at timestamptz NULL;

COMMENT ON COLUMN public.projects.workflow_notify_version IS
  'Server-maintained. Increments on every workflow_completed change. Used as Telegram stage idempotency version.';
COMMENT ON COLUMN public.projects.workflow_last_added_stage IS
  'Server-maintained. Set only when exactly one allowlisted stage was added in this transition.';

CREATE OR REPLACE FUNCTION public.projects_sync_workflow_notify()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  added text[];
  n int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.workflow_notify_version := 0;
    NEW.workflow_last_added_stage := NULL;
    NEW.workflow_notify_changed_at := NULL;
    RETURN NEW;
  END IF;

  IF NEW.workflow_completed IS NOT DISTINCT FROM OLD.workflow_completed THEN
    NEW.workflow_notify_version := COALESCE(OLD.workflow_notify_version, 0);
    NEW.workflow_last_added_stage := OLD.workflow_last_added_stage;
    NEW.workflow_notify_changed_at := OLD.workflow_notify_changed_at;
    RETURN NEW;
  END IF;

  NEW.workflow_notify_version := COALESCE(OLD.workflow_notify_version, 0) + 1;
  NEW.workflow_notify_changed_at := now();

  IF jsonb_typeof(COALESCE(NEW.workflow_completed, '[]'::jsonb)) IS DISTINCT FROM 'array'
     OR jsonb_typeof(COALESCE(OLD.workflow_completed, '[]'::jsonb)) IS DISTINCT FROM 'array' THEN
    NEW.workflow_last_added_stage := NULL;
    RETURN NEW;
  END IF;

  SELECT COALESCE(array_agg(x), ARRAY[]::text[])
  INTO added
  FROM (
    SELECT x
    FROM jsonb_array_elements_text(NEW.workflow_completed) AS t(x)
    EXCEPT
    SELECT x
    FROM jsonb_array_elements_text(OLD.workflow_completed) AS t(x)
  ) s;

  n := COALESCE(array_length(added, 1), 0);
  IF n = 1 AND added[1] IN (
    'MEASUREMENTS',
    'QUESTIONNAIRE',
    'CONTRACT',
    'LAYOUTS',
    'VISUALIZATIONS',
    'DRAWINGS',
    'PROCUREMENT',
    'FINAL_PROJECT',
    'COMPLETED'
  ) THEN
    NEW.workflow_last_added_stage := added[1];
  ELSE
    NEW.workflow_last_added_stage := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS projects_sync_workflow_notify ON public.projects;
CREATE TRIGGER projects_sync_workflow_notify
  BEFORE INSERT OR UPDATE ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.projects_sync_workflow_notify();
