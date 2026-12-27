-- Live project refresh, durable MAX nudge preference and safe notification cleanup.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS max_nudge_opt_out boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.dismiss_own_max_nudge()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.profiles
  SET max_nudge_opt_out = true
  WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.dismiss_own_max_nudge() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_own_max_nudge() TO authenticated;

CREATE OR REPLACE FUNCTION public.clear_own_app_notifications()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  removed bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
  DELETE FROM public.app_notifications WHERE recipient_user_id = auth.uid();
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.clear_own_app_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_own_app_notifications() TO authenticated;

CREATE TABLE IF NOT EXISTS public.max_inbound_support_events (
  message_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  support_message_id uuid REFERENCES public.support_messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.max_inbound_support_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.max_inbound_support_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.max_inbound_support_events TO service_role;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['projects', 'files', 'file_comments'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = table_name
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
    END IF;
  END LOOP;
END;
$$;

COMMENT ON COLUMN public.profiles.max_nudge_opt_out IS
  'User chose not to see the optional MAX connection prompt again.';
COMMENT ON TABLE public.max_inbound_support_events IS
  'Server-only idempotency ledger for support messages received from MAX.';
