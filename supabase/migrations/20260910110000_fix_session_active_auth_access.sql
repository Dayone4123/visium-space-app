-- Keep the immediate public.profiles block check without making PostgREST roles
-- read auth.users. GoTrue already prevents banned users from creating sessions;
-- blocked_at invalidates an existing JWT immediately.
CREATE OR REPLACE FUNCTION public.session_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.blocked_at IS NOT NULL
    );
$$;

REVOKE ALL ON FUNCTION public.session_is_active() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.session_is_active() TO authenticated, anon;
