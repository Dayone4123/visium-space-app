import React, { useId } from 'react';
import { LEGAL_FINGERPRINTS, type LegalDocumentKey } from '../../services/legalFingerprint';

interface ConsentCheckboxRowProps {
  doc: LegalDocumentKey;
  checked: boolean;
  onChange: (checked: boolean) => void;
  onOpen: () => void;
  statement: string;
  optional?: boolean;
}

/* Название документа в падеже фразы: ссылка читается частью предложения. */
const INLINE_DOCUMENT_LABEL: Record<LegalDocumentKey, string> = {
  PERSONAL_DATA_CONSENT: 'Согласием на обработку персональных данных',
  TERMS_OF_SERVICE: 'Пользовательское соглашение',
  DATA_TRANSFER: 'передачу персональных данных участнику проекта',
  MARKETING_CONSENT: 'рекламные и информационно-рекламные сообщения',
  PRIVACY_POLICY: 'Политикой в отношении обработки персональных данных',
};

export const ConsentCheckboxRow: React.FC<ConsentCheckboxRowProps> = ({
  doc,
  checked,
  onChange,
  onOpen,
  statement,
  optional = false,
}) => {
  const inputId = useId();
  const fingerprint = LEGAL_FINGERPRINTS[doc];

  return (
    <div className="grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-3 py-[0.3rem]">
      <input
        id={inputId}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-[0.2rem] h-4 w-4 rounded border-brand-300 text-brand-900 focus:ring-2 focus:ring-brand-200"
      />
      <label htmlFor={inputId} className="min-w-0 cursor-pointer text-left text-sm leading-[1.5] text-brand-500">
        {statement}{' '}
        <a
          href={fingerprint.url}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onOpen();
          }}
          title={fingerprint.title}
          className="text-brand-900 underline decoration-brand-300 underline-offset-[3px] transition-colors hover:decoration-brand-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200"
        >
          {INLINE_DOCUMENT_LABEL[doc]}
        </a>
        {optional && (
          <span className="whitespace-nowrap text-xs text-brand-400"> · Необязательно</span>
        )}
      </label>
    </div>
  );
};
