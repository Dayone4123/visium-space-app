import React from 'react';
import { LEGAL_FINGERPRINTS } from '../../services/legalFingerprint';
import { formatLegalDate } from '../../services/legalConfig';

interface LegalVersionBadgeProps {
  doc: keyof typeof LEGAL_FINGERPRINTS;
  className?: string;
  compact?: boolean;
}

/**
 * Реквизиты редакции. Отрисовывается вне TermsContent/PrivacyContent,
 * чтобы не попадать в хеш самого текста документа.
 */
export const LegalVersionBadge: React.FC<LegalVersionBadgeProps> = ({ doc, className = '', compact = false }) => {
  const meta = LEGAL_FINGERPRINTS[doc];
  if (!meta) return null;

  if (compact) {
    return (
      <p className={`text-[10px] text-brand-400 ${className}`}>
        Редакция {meta.version} · действует с {formatLegalDate(meta.effectiveFrom)} · SHA-256 {meta.sha256.slice(0, 12)}…
      </p>
    );
  }

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-brand-600">
        <span className="rounded-full bg-brand-100 px-3 py-1">Редакция {meta.version}</span>
        <span className="rounded-full border border-brand-100 bg-white px-3 py-1">Действует с {formatLegalDate(meta.effectiveFrom)}</span>
      </div>
      <div className="break-all font-mono text-[9px] leading-4 text-brand-300">SHA-256 текста: {meta.sha256}</div>
    </div>
  );
};
