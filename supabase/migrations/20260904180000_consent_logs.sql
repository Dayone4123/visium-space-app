-- Журнал согласий 152-ФЗ: append-only, IP/UA/версия/SHA-256/PDF на сервере.

CREATE TABLE IF NOT EXISTS public.consent_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  consent_type text NOT NULL CHECK (
    consent_type IN ('PRIVACY_POLICY', 'TERMS_OF_SERVICE', 'DATA_TRANSFER', 'MARKETING')
  ),
  document_version text NOT NULL,
  ip_address text NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  pdf_path text NOT NULL DEFAULT '',
  sha256_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  full_name text,
  email text,
  payload_canonical text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'registration' CHECK (source IN ('registration', 'invite', 'legacy_legal_log'))
);

CREATE UNIQUE INDEX IF NOT EXISTS consent_logs_user_type_version_uidx
  ON public.consent_logs (user_id, consent_type, document_version)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS consent_logs_created_at_idx
  ON public.consent_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS consent_logs_user_id_idx
  ON public.consent_logs (user_id);

COMMENT ON TABLE public.consent_logs IS
  'Реестр согласий 152-ФЗ. Записи только через service_role (edge generate-legal-docs). Хеш SHA-256 от канонической строки user_id+IP+версия+timestamp+ФИО.';

ALTER TABLE public.consent_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "consent_logs_select_own" ON public.consent_logs;
CREATE POLICY "consent_logs_select_own"
  ON public.consent_logs
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "consent_logs_select_admin" ON public.consent_logs;
CREATE POLICY "consent_logs_select_admin"
  ON public.consent_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    )
  );

REVOKE INSERT, UPDATE, DELETE ON public.consent_logs FROM PUBLIC;
REVOKE INSERT, UPDATE, DELETE ON public.consent_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.consent_logs FROM authenticated;
GRANT SELECT ON public.consent_logs TO authenticated;

CREATE OR REPLACE FUNCTION public.prevent_consent_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'consent_logs is append-only';
END;
$$;

DROP TRIGGER IF EXISTS consent_logs_immutable ON public.consent_logs;
CREATE TRIGGER consent_logs_immutable
  BEFORE UPDATE OR DELETE ON public.consent_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_consent_log_mutation();

INSERT INTO storage.buckets (id, name, public)
VALUES ('consent-logs', 'consent-logs', false)
ON CONFLICT (id) DO UPDATE SET public = false;

UPDATE storage.buckets
SET file_size_limit = 10485760
WHERE id = 'consent-logs';

DROP POLICY IF EXISTS "consent_logs_storage_select_own" ON storage.objects;
CREATE POLICY "consent_logs_storage_select_own"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'consent-logs'
    AND split_part(name, '/', 1) = auth.uid()::text
  );

DROP POLICY IF EXISTS "consent_logs_storage_select_admin" ON storage.objects;
CREATE POLICY "consent_logs_storage_select_admin"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'consent-logs'
    AND EXISTS (
      SELECT 1 FROM public.profiles pr
      WHERE pr.id = auth.uid() AND pr.role ILIKE 'admin'
    )
  );

-- Клиент больше не пишет юридический журнал (IP/хеш/PDF только с edge + service_role).
REVOKE INSERT, UPDATE, DELETE ON public.legal_log FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.legal_log FROM anon;
GRANT SELECT ON public.legal_log TO authenticated;

DROP POLICY IF EXISTS "Users update own legal logs" ON public.legal_log;

DO $$
BEGIN
  INSERT INTO public.consent_logs (
    user_id,
    consent_type,
    document_version,
    ip_address,
    user_agent,
    pdf_path,
    sha256_hash,
    created_at,
    full_name,
    email,
    payload_canonical,
    source
  )
  SELECT
    l.user_id,
    CASE
      WHEN l.doc_type ILIKE '%PRIVACY%' THEN 'PRIVACY_POLICY'
      WHEN l.doc_type ILIKE '%TERMS%' OR l.doc_type ILIKE '%оферт%' THEN 'TERMS_OF_SERVICE'
      WHEN l.doc_type ILIKE '%TRANSFER%' THEN 'DATA_TRANSFER'
      WHEN l.doc_type ILIKE '%MARKETING%' THEN 'MARKETING'
      ELSE 'PRIVACY_POLICY'
    END,
    COALESCE(NULLIF(l.doc_version, ''), 'legacy'),
    COALESCE(NULLIF(l.ip_address, ''), '0.0.0.0'),
    COALESCE(l.user_agent, ''),
    COALESCE(l.payload->>'storage_path', ''),
    COALESCE(NULLIF(l.doc_hash, ''), 'UNVERIFIED_LEGACY'),
    COALESCE(l.accepted_at, now()),
    l.full_name,
    l.email,
    'LEGACY_LEGAL_LOG',
    'legacy_legal_log'
  FROM public.legal_log l
  WHERE l.user_id IS NOT NULL
  ON CONFLICT (user_id, consent_type, document_version) WHERE user_id IS NOT NULL DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'consent_logs backfill skipped: %', SQLERRM;
END $$;
