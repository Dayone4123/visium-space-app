-- Bind pre-registry consent rows to the immutable document registered under the
-- same type and version. This recognizes a previously accepted current edition
-- after refresh without creating or rewriting an acceptance event.
ALTER TABLE public.consent_logs DISABLE TRIGGER consent_logs_immutable;

UPDATE public.consent_logs AS consent
SET
  document_sha256 = document.sha256_hash,
  document_effective_from = document.effective_from
FROM public.legal_documents AS document
WHERE (
    consent.consent_type = document.doc_type
    OR (
      consent.consent_type IN ('DATA_TRANSFER', 'MARKETING')
      AND document.doc_type = 'PRIVACY_POLICY'
    )
  )
  AND consent.document_version = document.version
  AND consent.document_sha256 = '';

ALTER TABLE public.consent_logs ENABLE TRIGGER consent_logs_immutable;
