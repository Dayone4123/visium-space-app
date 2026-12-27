-- Platform administrators must present an AAL2 JWT for database authority.
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.jwt()->>'aal', '') = 'aal2'
    AND COALESCE(auth.jwt()->>'session_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND EXISTS (
      SELECT 1
      FROM auth.sessions s
      WHERE s.id = CASE
        WHEN COALESCE(auth.jwt()->>'session_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          THEN (auth.jwt()->>'session_id')::uuid
        ELSE NULL
      END
        AND s.user_id = auth.uid()
        AND (s.not_after IS NULL OR s.not_after > now())
    )
    AND EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    );
$$;

COMMENT ON FUNCTION public.is_platform_admin() IS
  'True only for a platform ADMIN authenticated at AAL2 with a live server session.';
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_session_authority_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT public.is_platform_admin(); $$;
REVOKE ALL ON FUNCTION public.admin_session_authority_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_session_authority_active() TO authenticated;

-- Break-glass recovery is service-only. The operator must verify identity first;
-- the reset revokes every factor and active session so the next login enrolls anew.
CREATE OR REPLACE FUNCTION public.reset_admin_mfa_after_identity_check(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'service_role_required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND role ILIKE 'admin') THEN
    RAISE EXCEPTION 'admin_not_found';
  END IF;
  DELETE FROM auth.mfa_factors WHERE user_id = p_user_id;
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
  DELETE FROM auth.refresh_tokens WHERE user_id = p_user_id;
  INSERT INTO public.admin_audit_log (admin_id, action_type, target_user_id, metadata)
  VALUES (NULL, 'UPDATE', p_user_id, jsonb_build_object(
    'event', 'ADMIN_MFA_RECOVERY', 'identity_check_required', true,
    'all_sessions_revoked', true, 'server_time', clock_timestamp()
  ));
END;
$$;
REVOKE ALL ON FUNCTION public.reset_admin_mfa_after_identity_check(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_admin_mfa_after_identity_check(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
