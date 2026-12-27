-- Secure anonymous support chat with a server-verified guest secret.

CREATE TABLE IF NOT EXISTS public.guest_support_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.guest_support_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guest_support_sessions FROM PUBLIC, anon, authenticated;

-- Guests now work only through the guest-support Edge Function. The service
-- role verifies their secret before reading messages or signing file links.
DROP POLICY IF EXISTS "anon_guest_chat_insert" ON storage.objects;
DROP POLICY IF EXISTS "anon_guest_chat_select" ON storage.objects;
DROP POLICY IF EXISTS virus_scan_jobs_select_guest ON public.virus_scan_jobs;

REVOKE ALL ON public.support_messages FROM anon;
