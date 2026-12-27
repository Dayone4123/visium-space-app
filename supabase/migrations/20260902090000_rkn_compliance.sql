-- Согласия 152-ФЗ, журнал действий администратора, право на забвение.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS consent_privacy boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_terms boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_data_transfer boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_marketing boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS consent_ip text;

UPDATE public.profiles p
SET
  consent_privacy = true,
  consent_terms = true,
  consent_data_transfer = true,
  consent_at = COALESCE(
    p.consent_at,
    (SELECT min(l.accepted_at) FROM public.legal_log l WHERE l.user_id = p.id),
    now()
  )
WHERE EXISTS (SELECT 1 FROM public.legal_log l WHERE l.user_id = p.id)
   OR p.role ILIKE 'admin';

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action_type text NOT NULL CHECK (action_type IN ('VIEW', 'UPDATE', 'EXPORT', 'DELETE')),
  target_user_id uuid,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS admin_audit_log_created_at_idx ON public.admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_target_idx ON public.admin_audit_log (target_user_id);

ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins read audit" ON public.admin_audit_log;
CREATE POLICY "admins read audit"
  ON public.admin_audit_log
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    )
  );

DROP POLICY IF EXISTS "admins insert audit" ON public.admin_audit_log;
CREATE POLICY "admins insert audit"
  ON public.admin_audit_log
  FOR INSERT
  TO authenticated
  WITH CHECK (
    admin_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    )
  );

GRANT SELECT, INSERT ON public.admin_audit_log TO authenticated;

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

  PERFORM public.delete_user_securely(uid);
END;
$$;

REVOKE ALL ON FUNCTION public.terminate_own_account(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.terminate_own_account(text) TO authenticated;

COMMENT ON FUNCTION public.terminate_own_account(text) IS
  'Каскадное удаление своего аккаунта (право на забвение). Подтверждение: УДАЛИТЬ.';
