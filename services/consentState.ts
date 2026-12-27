import { LEGAL_FINGERPRINTS } from './legalFingerprint';

export const legalDocumentsForRequest = () => ['PERSONAL_DATA_CONSENT', 'TERMS_OF_SERVICE', 'DATA_TRANSFER', 'MARKETING_CONSENT'].map(type => ({
  type,
  version: LEGAL_FINGERPRINTS[type].version,
  sha256: LEGAL_FINGERPRINTS[type].sha256,
}));

export const requestedLegalDocuments = () => legalDocumentsForRequest().filter(doc => doc.type !== 'MARKETING_CONSENT');

export const hasCurrentConsents = (records: Array<{
  consent_type: string; document_version: string; document_sha256?: string;
}>) => requestedLegalDocuments().every(doc => records.some(row =>
  row.consent_type === doc.type && row.document_version === doc.version
  && row.document_sha256 === doc.sha256
));
