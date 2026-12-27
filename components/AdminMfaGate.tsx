import React, { useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../services/supabase';

interface AdminMfaGateProps {
  onVerified: () => void;
  onLogout: () => void;
}

export const AdminMfaGate: React.FC<AdminMfaGateProps> = ({ onVerified, onLogout }) => {
  const [loading, setLoading] = useState(true);
  const [factorId, setFactorId] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const prepare = async () => {
      const { data: level, error: levelError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (levelError) throw levelError;
      if (level.currentLevel === 'aal2') {
        if (active) onVerified();
        return;
      }
      const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
      if (factorsError) throw factorsError;
      const verified = factors.totp.find((factor) => factor.status === 'verified');
      if (verified) {
        if (active) setFactorId(verified.id);
        return;
      }
      const cleanup = await Promise.all(
        factors.totp
          .filter((factor) => factor.status !== 'verified')
          .map((factor) => supabase.auth.mfa.unenroll({ factorId: factor.id }))
      );
      if (cleanup.some((result) => result.error)) throw new Error('mfa_cleanup_failed');
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'ВИЗИУМ — администратор',
      });
      if (enrollError) throw enrollError;
      if (active) {
        setFactorId(enrolled.id);
        setQrCode(enrolled.totp.qr_code);
        setSecret(enrolled.totp.secret);
      }
    };
    prepare().catch(() => toast.error('Не удалось подготовить двухфакторную защиту')).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [onVerified]);

  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!factorId || !/^\d{6}$/.test(code)) return;
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw error;
      toast.success('Двухфакторная защита подтверждена');
      onVerified();
    } catch {
      toast.error('Неверный или устаревший код');
      setCode('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-brand-50 p-6">
      <div className="w-full max-w-md rounded-2xl border border-brand-200 bg-white p-7 shadow-sm">
        <ShieldCheck className="mb-4 text-brand-900" size={34} />
        <h1 className="font-serif text-2xl text-brand-900">Защита кабинета администратора</h1>
        <p className="mt-2 text-sm leading-relaxed text-brand-600">
          Для административных функций нужен одноразовый код из приложения-аутентификатора.
        </p>
        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin" /></div>
        ) : (
          <form onSubmit={verify} className="mt-6 space-y-4">
            {qrCode && (
              <div className="rounded-xl bg-brand-50 p-4 text-center">
                <p className="mb-3 text-xs text-brand-600">Отсканируйте QR-код в приложении-аутентификаторе</p>
                <img src={qrCode} alt="QR-код настройки MFA" className="mx-auto h-44 w-44" />
                <details className="mt-3 text-left text-xs text-brand-500">
                  <summary className="cursor-pointer">Ввести ключ вручную</summary>
                  <code className="mt-2 block break-all select-all rounded bg-white p-2">{secret}</code>
                </details>
              </div>
            )}
            <label className="block text-sm font-medium text-brand-800">
              Код из приложения
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                className="mt-2 w-full rounded-lg border border-brand-200 px-4 py-3 text-center text-xl tracking-[0.35em] outline-none focus:border-brand-700"
                placeholder="000000"
              />
            </label>
            <button disabled={submitting || code.length !== 6} className="w-full rounded-lg bg-brand-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
              {submitting ? 'Проверяем…' : 'Подтвердить вход'}
            </button>
            <p className="text-xs leading-relaxed text-brand-500">
              Если второй фактор утрачен, выйдите из кабинета и обратитесь в поддержку. Сброс выполняется только после проверки личности и завершает действующие сессии.
            </p>
            <button type="button" onClick={onLogout} className="w-full text-sm text-brand-600">Выйти</button>
          </form>
        )}
      </div>
    </div>
  );
};
