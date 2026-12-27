-- Program 4: least-privilege for anon/authenticated, close live RLS holes.
-- Idempotent. Safe to rerun. No legal document text changes.

-- 1) RLS on leftover tables
ALTER TABLE IF EXISTS public.debug_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.chat_moderation_needles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.debug_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.debug_logs_id_seq FROM PUBLIC, anon, authenticated;

REVOKE ALL ON TABLE public.chat_moderation_needles FROM PUBLIC, anon, authenticated;

-- 2) Unauthenticated project listing (policy USING true for PUBLIC)
DROP POLICY IF EXISTS "Allow Select Projects" ON public.projects;

-- 3) Unused postgres-owned view leaked legal_log + profile PII to anon (owner BYPASSRLS)
DROP VIEW IF EXISTS public.admin_users_legal_status;

-- 4) Authenticated SELECT-all-profiles (emails/phones/telegram)
DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS profiles_select_project_counterparts ON public.profiles;

CREATE OR REPLACE FUNCTION public.can_select_profile(p_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_id = auth.uid()
    OR public.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.profiles me
      JOIN public.profiles them ON them.id = p_id
      WHERE me.id = auth.uid()
        AND me.organization_id IS NOT NULL
        AND them.organization_id IS NOT NULL
        AND me.organization_id = them.organization_id
    )
    OR EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE (p.designer_id = auth.uid() OR p.client_id = auth.uid())
        AND (p.designer_id = p_id OR p.client_id = p_id)
    );
$$;

REVOKE ALL ON FUNCTION public.can_select_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_select_profile(uuid) TO authenticated, service_role;

CREATE POLICY profiles_select_project_counterparts
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.can_select_profile(id));

-- 5) Anon INSERT-any support row (WITH CHECK true). Guests go through Edge/service_role.
DROP POLICY IF EXISTS "Enable insert for all users" ON public.support_messages;
DROP POLICY IF EXISTS "Public insert access" ON public.support_messages;

-- 6) Table grants: TRUNCATE/REFERENCES/TRIGGER bypass RLS
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname, c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'storage')
      AND c.relkind IN ('r', 'p', 'v')
  LOOP
    EXECUTE format(
      'REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON %I.%I FROM PUBLIC, anon, authenticated',
      r.nspname, r.relname
    );
  END LOOP;
END
$$;

-- Sensitive tables: anon should not have DML/SELECT (legal_documents + knowledge_helpful stay readable)
REVOKE ALL ON TABLE
  public.projects,
  public.files,
  public.profiles,
  public.messages,
  public.consent_logs,
  public.consent_status_events,
  public.legal_log,
  public.admin_audit_log,
  public.deletion_archives,
  public.deletion_requests,
  public.organizations,
  public.file_comments,
  public.project_questionnaires,
  public.activity_logs,
  public.invites,
  public.virus_scan_jobs,
  public.moderation_alerts,
  public.support_messages
FROM anon;

GRANT SELECT ON TABLE public.legal_documents TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON TABLE public.knowledge_helpful FROM anon, PUBLIC;
GRANT SELECT ON TABLE public.knowledge_helpful TO anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.knowledge_helpful TO authenticated;
REVOKE MAINTAIN ON TABLE public.legal_documents FROM PUBLIC, anon, authenticated;

REVOKE ALL ON SEQUENCE public.legal_log_id_seq FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.otp_send_log_id_seq FROM PUBLIC, anon, authenticated;

-- 7) Function EXECUTE: PostgreSQL grants PUBLIC by default
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
  END LOOP;
END
$$;

GRANT EXECUTE ON FUNCTION public.preview_invite(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.session_is_active() TO anon, authenticated;

-- Restore authenticated EXECUTE lost when PUBLIC default was revoked, then re-lock
-- functions that were already service_role-only.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'delete_user_internal',
        'claim_telegram_dispatch',
        'mark_telegram_dispatch',
        'claim_telegram_dispatch_batch',
        'mark_telegram_dispatch_batch',
        'consume_telegram_link_token',
        'otp_captcha_budget_ok',
        'capture_registration_notify_targets',
        'record_marked_accept_invite_event',
        'record_pending_invite_accept_notify',
        'invite_token_sha256',
        'scan_chat_text',
        'chat_flag_from_text',
        'queue_moderation_telegram',
        'chat_normalize_text',
        'terminate_own_account'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END
$$;

REVOKE ALL ON FUNCTION public.delete_user_internal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_internal(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.block_user(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_user(uuid, boolean) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.delete_user_securely(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user_securely(uuid) TO authenticated, service_role;

-- 8) pg_net is not in PostgREST schemas, but EXECUTE was PUBLIC
DO $$
DECLARE
  r record;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'net') THEN
    FOR r IN
      SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'net'
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role, supabase_admin, postgres', r.sig);
    END LOOP;
  END IF;
END
$$;

-- 9) Default privileges: stop auto-granting ALL/TRUNCATE/EXECUTE TO PUBLIC on future objects
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA storage
  REVOKE ALL ON TABLES FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA storage
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA storage
  REVOKE ALL ON TABLES FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA storage
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon;

-- Catch-all: old CREATE OR REPLACE migrations can recreate SECURITY DEFINER
-- functions without search_path. Re-lock every remaining definer in public/storage.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prosecdef
      AND n.nspname IN ('public', 'storage')
      AND (
        p.proconfig IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) cfg
          WHERE cfg LIKE 'search_path=%'
        )
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', r.sig);
  END LOOP;
END
$$;

NOTIFY pgrst, 'reload schema';
