import React, { useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { User } from '../../types';
import { registerLegalDocs } from '../../services/authService';
import type { LegalDocumentKey } from '../../services/legalFingerprint';
import { ConsentCheckboxRow } from './ConsentCheckboxRow';
import { LegalDocumentModal } from './LegalDocumentModal';

interface ReconsentModalProps {
  user: User;
  onAccepted: () => void;
  onLogout: () => void;
}

export const ReconsentModal: React.FC<ReconsentModalProps> = ({ user, onAccepted, onLogout }) => {
  const [personalData, setPersonalData] = useState(false);
  const [terms, setTerms] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [openDoc, setOpenDoc] = useState<LegalDocumentKey | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!personalData || !terms || !transfer) {
      setError('Отметьте три обязательных согласия.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await registerLegalDocs(
        { id: user.id, email: user.email },
        user.name,
        { dataTransfer: true, marketing },
        'registration',
      );
      onAccepted();
    } catch (err: any) {
      setError(err?.message || 'Не удалось зафиксировать согласие.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[11000] flex items-end justify-center p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-labelledby="reconsent-title">
      <div className="absolute inset-0 bg-brand-950/60 backdrop-blur-sm" />
      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-white/70 bg-[#fdfcfb] shadow-2xl sm:max-w-2xl sm:rounded-2xl">
        <div className="border-b border-brand-100 bg-white px-5 py-5 sm:px-6">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-brand-400">Юридические документы</p>
          <h2 id="reconsent-title" className="font-serif text-xl font-bold text-brand-950">Новые редакции документов</h2>
          <p className="mt-2 text-xs leading-relaxed text-brand-500">
            Для продолжения нужны три самостоятельных обязательных действия. Политика доступна отдельно.
          </p>
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto px-5 py-4 sm:px-6">
          <ConsentCheckboxRow doc="PERSONAL_DATA_CONSENT" checked={personalData} onChange={setPersonalData} onOpen={() => setOpenDoc('PERSONAL_DATA_CONSENT')} statement="Я согласен с" />
          <ConsentCheckboxRow doc="TERMS_OF_SERVICE" checked={terms} onChange={setTerms} onOpen={() => setOpenDoc('TERMS_OF_SERVICE')} statement="Я принимаю" />
          <ConsentCheckboxRow doc="DATA_TRANSFER" checked={transfer} onChange={setTransfer} onOpen={() => setOpenDoc('DATA_TRANSFER')} statement="Я согласен на" />
          <ConsentCheckboxRow doc="MARKETING_CONSENT" checked={marketing} onChange={setMarketing} onOpen={() => setOpenDoc('MARKETING_CONSENT')} statement="Я согласен получать" optional />

          <a href="#/privacy" target="_blank" rel="noreferrer" className="block px-1 pt-1 text-xs text-brand-600 underline decoration-brand-300 underline-offset-4 hover:text-brand-900">
            Политика в отношении обработки персональных данных
          </a>

          {error && (
            <div className="flex gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-xs text-red-600">
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              {error}
            </div>
          )}
        </div>

        <div className="flex gap-2 border-t border-brand-100 bg-white px-5 py-4 sm:px-6">
          <button type="button" onClick={submit} disabled={loading || !personalData || !terms || !transfer} className="flex-1 rounded-lg bg-brand-900 py-3 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-brand-800 disabled:opacity-50">
            {loading ? <Loader2 className="mx-auto animate-spin" size={16} /> : 'Принять и продолжить'}
          </button>
          <button type="button" onClick={onLogout} className="rounded-lg px-4 text-xs font-semibold text-brand-600 hover:bg-brand-50 hover:text-brand-900">
            Выйти
          </button>
        </div>
      </div>

      <LegalDocumentModal doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
};
