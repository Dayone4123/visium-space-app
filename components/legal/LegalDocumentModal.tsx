import React from 'react';
import { Modal } from '../Modal';
import { LEGAL_FINGERPRINTS, type LegalDocumentKey } from '../../services/legalFingerprint';
import { LegalVersionBadge } from './LegalVersionBadge';
import { TermsContent } from './TermsPage';
import { PrivacyContent } from './PrivacyPage';
import { DataTransferConsentContent, MarketingConsentContent, PersonalDataConsentContent } from './ConsentPages';
import { legalArticleClass } from './LegalDocumentLayout';

const contentByDocument: Record<LegalDocumentKey, React.ReactNode> = {
  TERMS_OF_SERVICE: <TermsContent />,
  PRIVACY_POLICY: <PrivacyContent />,
  PERSONAL_DATA_CONSENT: <PersonalDataConsentContent />,
  DATA_TRANSFER: <DataTransferConsentContent />,
  MARKETING_CONSENT: <MarketingConsentContent />,
};

interface LegalDocumentModalProps {
  doc: LegalDocumentKey | null;
  onClose: () => void;
}

export const LegalDocumentModal: React.FC<LegalDocumentModalProps> = ({ doc, onClose }) => (
  <Modal
    isOpen={doc !== null}
    onClose={onClose}
    title={doc ? LEGAL_FINGERPRINTS[doc].title : ''}
    maxWidth="max-w-4xl"
    zIndexClass="z-[11100]"
  >
    {doc && (
      <div>
        <LegalVersionBadge doc={doc} className="mb-6 border-b border-brand-100 pb-5" />
        <article className={legalArticleClass}>{contentByDocument[doc]}</article>
      </div>
    )}
  </Modal>
);
