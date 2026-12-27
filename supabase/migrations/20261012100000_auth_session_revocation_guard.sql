-- A revoked native Auth session must not retain PostgREST/Storage authority
-- merely because an already issued JWT has not reached its expiry yet.
CREATE OR REPLACE FUNCTION public.session_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND COALESCE(auth.jwt()->>'session_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    AND EXISTS (
      SELECT 1 FROM auth.sessions s
      WHERE s.id = CASE WHEN COALESCE(auth.jwt()->>'session_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END
        AND s.user_id = auth.uid()
        AND (s.not_after IS NULL OR s.not_after > now())
    )
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.blocked_at IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION public.session_is_active() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.session_is_active() TO authenticated, anon;
