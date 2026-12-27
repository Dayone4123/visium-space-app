-- Wave 4B2: self-account deletion notify target + private delete helper.
-- Idempotent: deploy-ui.yml may re-run this file.
-- Does not send Telegram. Does not backfill historical accounts.
-- Does not embed service_role / JWT secrets.

CREATE TABLE IF NOT EXISTS public.account_deletion_notify_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL,
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'account_deletion_notify_targets_role_chk'
  ) THEN
    ALTER TABLE public.account_deletion_notify_targets
      ADD CONSTRAINT account_deletion_notify_targets_role_chk
      CHECK (role IN ('CLIENT', 'DESIGNER', 'ADMIN'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_notify_targets_actor_uidx
  ON public.account_deletion_notify_targets (actor_user_id);

COMMENT ON TABLE public.account_deletion_notify_targets IS
  'Wave 4B2: one snapshot per auth-user lifecycle. No FK so the row survives hard delete. completed_at marks deletion commit. No PII beyond role.';

ALTER TABLE public.account_deletion_notify_targets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.account_deletion_notify_targets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.account_deletion_notify_targets TO service_role;

DROP POLICY IF EXISTS account_deletion_notify_targets_no_client ON public.account_deletion_notify_targets;

CREATE OR REPLACE FUNCTION public.account_deletion_notify_targets_protect()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'account_deletion_notify_target_immutable';
  END IF;

  IF NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id
     OR NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'account_deletion_notify_target_immutable';
  END IF;

  IF OLD.completed_at IS NOT NULL
     AND NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
    RAISE EXCEPTION 'account_deletion_notify_target_completed';
  END IF;

  IF OLD.completed_at IS NULL
     AND NEW.completed_at IS NOT NULL
     AND NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
    RETURN NEW;
  END IF;

  IF NEW.completed_at IS NOT DISTINCT FROM OLD.completed_at THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'account_deletion_notify_target_immutable';
END;
$$;

DROP TRIGGER IF EXISTS account_deletion_notify_targets_protect ON public.account_deletion_notify_targets;
CREATE TRIGGER account_deletion_notify_targets_protect
  BEFORE UPDATE OR DELETE ON public.account_deletion_notify_targets
  FOR EACH ROW
  EXECUTE FUNCTION public.account_deletion_notify_targets_protect();

-- Private helper: same cleanup as live delete_user_securely, no authorization.
-- Wrappers must enforce ADMIN vs self.
CREATE OR REPLACE FUNCTION public.delete_user_internal(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;

  DELETE FROM public.files WHERE uploader_id = target_user_id;
  DELETE FROM public.deletion_requests WHERE user_id = target_user_id;
  DELETE FROM public.support_messages WHERE user_id = target_user_id;
  DELETE FROM public.messages WHERE sender_id = target_user_id;
  DELETE FROM public.profiles WHERE id = target_user_id;
  DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user_internal(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.delete_user_internal(uuid) IS
  'Internal hard-delete cleanup. No authz. Called only by delete_user_securely and terminate_own_account wrappers.';

CREATE OR REPLACE FUNCTION public.delete_user_securely(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'ADMIN'
  ) THEN
    RAISE EXCEPTION 'Отказано в доступе. Только администраторы могут удалять пользователей.';
  END IF;

  PERFORM public.delete_user_internal(target_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.terminate_own_account(p_confirmation text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;
  IF p_confirmation IS DISTINCT FROM 'УДАЛИТЬ' THEN
    RAISE EXCEPTION 'Введите слово УДАЛИТЬ для подтверждения';
  END IF;

  INSERT INTO public.admin_audit_log (admin_id, action_type, target_user_id, metadata)
  VALUES (
    uid,
    'DELETE',
    uid,
    jsonb_build_object('source', 'self_service', 'right_to_be_forgotten', true)
  );

  BEGIN
    INSERT INTO public.deletion_requests (user_id, reason, status)
    VALUES (uid, 'Право на забвение (самостоятельное удаление)', 'approved');
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  PERFORM public.delete_user_internal(uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.terminate_own_account_with_notify_target(
  p_confirmation text,
  p_notify_target_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  target public.account_deletion_notify_targets%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Необходима авторизация';
  END IF;
  IF p_confirmation IS DISTINCT FROM 'УДАЛИТЬ' THEN
    RAISE EXCEPTION 'Введите слово УДАЛИТЬ для подтверждения';
  END IF;
  IF p_notify_target_id IS NULL THEN
    RAISE EXCEPTION 'invalid_notify_target';
  END IF;

  SELECT * INTO target
  FROM public.account_deletion_notify_targets
  WHERE id = p_notify_target_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_notify_target';
  END IF;
  IF target.actor_user_id IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'invalid_notify_target';
  END IF;
  IF target.completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_terminated';
  END IF;

  INSERT INTO public.admin_audit_log (admin_id, action_type, target_user_id, metadata)
  VALUES (
    uid,
    'DELETE',
    uid,
    jsonb_build_object(
      'source', 'self_service',
      'right_to_be_forgotten', true,
      'notify_target_id', p_notify_target_id
    )
  );

  BEGIN
    INSERT INTO public.deletion_requests (user_id, reason, status)
    VALUES (uid, 'Право на забвение (самостоятельное удаление)', 'approved');
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  PERFORM public.delete_user_internal(uid);

  UPDATE public.account_deletion_notify_targets
  SET completed_at = now()
  WHERE id = p_notify_target_id
    AND completed_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.terminate_own_account_with_notify_target(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.terminate_own_account_with_notify_target(text, uuid) TO authenticated;

-- Close PostgREST self-delete bypass: only the notify-target wrapper is callable.
REVOKE ALL ON FUNCTION public.terminate_own_account(text) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.terminate_own_account(text) IS
  'Deprecated self-delete without notify target. EXECUTE revoked from clients. Use terminate_own_account_with_notify_target via Edge.';

COMMENT ON FUNCTION public.terminate_own_account_with_notify_target(text, uuid) IS
  'Self-delete with notify-target ownership. Marks completed_at in the same transaction after hard delete. User JWT context required.';
