-- Thread owners (designer/client) cannot UPDATE support_messages via RLS:
-- production only has a permissive UPDATE policy for platform admins.
-- Direct PATCH of is_read therefore affects 0 rows and the inbox zeros only in UI.
-- This RPC sets is_read on incoming admin replies in the caller's own thread.
-- It does not mark other users' threads, guests, or user-authored rows.

CREATE OR REPLACE FUNCTION public.mark_own_support_admin_messages_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.session_is_active() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE public.support_messages
  SET is_read = true
  WHERE user_id = auth.uid()
    AND sender_type = 'admin'
    AND is_read = false;

  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_own_support_admin_messages_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_own_support_admin_messages_read() TO authenticated;
