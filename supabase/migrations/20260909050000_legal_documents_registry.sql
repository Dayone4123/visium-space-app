-- Реестр редакций юридических документов.
-- Согласие в consent_logs привязывается не только к номеру версии, но и к SHA-256
-- самого текста: по нему видно, какую именно редакцию принял пользователь,
-- даже если документ потом переписали.

CREATE TABLE IF NOT EXISTS public.legal_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type text NOT NULL CHECK (doc_type IN ('TERMS_OF_SERVICE', 'PRIVACY_POLICY')),
  version text NOT NULL,
  effective_from date NOT NULL,
  sha256_hash text NOT NULL,
  title text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  body_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legal_documents_type_version_uniq UNIQUE (doc_type, version)
);

CREATE INDEX IF NOT EXISTS legal_documents_active_idx
  ON public.legal_documents (doc_type, effective_from DESC);

COMMENT ON TABLE public.legal_documents IS
  'Архив редакций оферты и политики. Пишется только service_role при деплое, изменение и удаление запрещены.';

ALTER TABLE public.legal_documents ENABLE ROW LEVEL SECURITY;

-- Документы публичные: их видно и до входа в сервис.
DROP POLICY IF EXISTS "legal_documents_public_read" ON public.legal_documents;
CREATE POLICY "legal_documents_public_read"
  ON public.legal_documents
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.legal_documents FROM PUBLIC;
REVOKE INSERT, UPDATE, DELETE ON public.legal_documents FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.legal_documents FROM authenticated;
GRANT SELECT ON public.legal_documents TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.prevent_legal_document_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'legal_documents is append-only';
END;
$$;

DROP TRIGGER IF EXISTS legal_documents_immutable ON public.legal_documents;
CREATE TRIGGER legal_documents_immutable
  BEFORE UPDATE OR DELETE ON public.legal_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_legal_document_mutation();

-- Отпечаток принятого текста и дата вступления редакции в силу.
ALTER TABLE public.consent_logs
  ADD COLUMN IF NOT EXISTS document_sha256 text NOT NULL DEFAULT '';

ALTER TABLE public.consent_logs
  ADD COLUMN IF NOT EXISTS document_effective_from date;

COMMENT ON COLUMN public.consent_logs.document_sha256 IS
  'SHA-256 текста принятой редакции (legal_documents.sha256_hash). Отличает согласие на эту редакцию от согласия на переписанную.';
