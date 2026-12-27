-- Wave 4A2: snapshot Telegram routing at profile INSERT.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. Does not backfill historical profiles.
-- Targets exist only for future profiles.INSERT after this function is installed.

CREATE TABLE IF NOT EXISTS public.registration_notify_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  target_type text NOT NULL,
  project_id uuid,
  recipient_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registration_notify_targets_type_chk'
  ) THEN
    ALTER TABLE public.registration_notify_targets
      ADD CONSTRAINT registration_notify_targets_type_chk
      CHECK (target_type IN ('REGISTRATION_ADMIN', 'DESIGNER_CLIENT_JOINED'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registration_notify_targets_shape_chk'
  ) THEN
    ALTER TABLE public.registration_notify_targets
      ADD CONSTRAINT registration_notify_targets_shape_chk
      CHECK (
        (target_type = 'REGISTRATION_ADMIN' AND project_id IS NULL AND recipient_user_id IS NULL)
        OR (target_type = 'DESIGNER_CLIENT_JOINED' AND project_id IS NOT NULL)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registration_notify_targets_profile_fk'
  ) THEN
    ALTER TABLE public.registration_notify_targets
      ADD CONSTRAINT registration_notify_targets_profile_fk
      FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registration_notify_targets_project_fk'
  ) THEN
    ALTER TABLE public.registration_notify_targets
      ADD CONSTRAINT registration_notify_targets_project_fk
      FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registration_notify_targets_recipient_fk'
  ) THEN
    ALTER TABLE public.registration_notify_targets
      ADD CONSTRAINT registration_notify_targets_recipient_fk
      FOREIGN KEY (recipient_user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS registration_notify_targets_admin_profile_uidx
  ON public.registration_notify_targets (profile_id)
  WHERE target_type = 'REGISTRATION_ADMIN';

CREATE UNIQUE INDEX IF NOT EXISTS registration_notify_targets_joined_profile_project_uidx
  ON public.registration_notify_targets (profile_id, project_id)
  WHERE target_type = 'DESIGNER_CLIENT_JOINED';

CREATE INDEX IF NOT EXISTS registration_notify_targets_profile_id_idx
  ON public.registration_notify_targets (profile_id);

ALTER TABLE public.registration_notify_targets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.registration_notify_targets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.registration_notify_targets TO service_role;

DROP POLICY IF EXISTS registration_notify_targets_no_client ON public.registration_notify_targets;

COMMENT ON TABLE public.registration_notify_targets IS
  'Internal registration Telegram routing snapshot. Written only by profiles AFTER INSERT. No email/PII text. No historical backfill.';

CREATE OR REPLACE FUNCTION public.capture_registration_notify_targets(
  p_profile_id uuid,
  p_role text,
  p_email text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  normalized_email text;
  role_key text;
BEGIN
  IF p_profile_id IS NULL THEN
    RETURN;
  END IF;

  role_key := upper(trim(COALESCE(p_role, '')));
  IF role_key IS DISTINCT FROM 'CLIENT' AND role_key IS DISTINCT FROM 'DESIGNER' THEN
    RETURN;
  END IF;

  INSERT INTO public.registration_notify_targets (
    profile_id,
    target_type,
    project_id,
    recipient_user_id
  )
  VALUES (
    p_profile_id,
    'REGISTRATION_ADMIN',
    NULL,
    NULL
  )
  ON CONFLICT (profile_id) WHERE (target_type = 'REGISTRATION_ADMIN')
  DO NOTHING;

  IF role_key IS DISTINCT FROM 'CLIENT' THEN
    RETURN;
  END IF;

  normalized_email := lower(trim(COALESCE(p_email, '')));
  IF normalized_email = '' THEN
    normalized_email := NULL;
  END IF;

  INSERT INTO public.registration_notify_targets (
    profile_id,
    target_type,
    project_id,
    recipient_user_id
  )
  SELECT
    p_profile_id,
    'DESIGNER_CLIENT_JOINED',
    p.id,
    p.designer_id
  FROM public.projects p
  WHERE p.designer_id IS NOT NULL
    AND p.designer_id IS DISTINCT FROM p_profile_id
    AND (
      p.client_id = p_profile_id
      OR (
        p.client_id IS NULL
        AND normalized_email IS NOT NULL
        AND lower(trim(COALESCE(p.client_email, ''))) = normalized_email
      )
    )
    AND EXISTS (
      SELECT 1
      FROM public.profiles recipient
      WHERE recipient.id = p.designer_id
    )
  ON CONFLICT (profile_id, project_id) WHERE (target_type = 'DESIGNER_CLIENT_JOINED')
  DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.profiles_capture_registration_notify_targets()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.capture_registration_notify_targets(NEW.id, NEW.role, NEW.email);
  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_capture_registration_notify_targets ON public.profiles;
CREATE TRIGGER profiles_capture_registration_notify_targets
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.profiles_capture_registration_notify_targets();

-- Trigger function must remain executable by the inserting role.
-- The parameterized helper is internal-only: authenticated must not invent targets.
REVOKE ALL ON FUNCTION public.capture_registration_notify_targets(uuid, text, text) FROM PUBLIC, anon, authenticated;
