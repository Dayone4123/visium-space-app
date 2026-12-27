import React, { useRef, useState } from 'react';
import { Loader2, Lock, ChevronDown } from 'lucide-react';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, saveOwnPassword } from '../services/passwordAuth';
import toast from 'react-hot-toast';
import { PasswordInput } from './ui/PasswordInput';

export const PasswordSettings: React.FC<{ userId: string }> = ({ userId }) => {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const locked = useRef(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true; setBusy(true); setMessage(''); setFailed(false);
    try {
      const result = await saveOwnPassword(userId, password, confirmation);
      const text = result.otherSessionsRevoked ? 'Пароль сохранён. Теперь можно входить по email и паролю.' : 'Пароль сохранён, но завершить другие сессии не удалось. Повторите выход с других устройств.';
      setMessage(text);
      if (result.otherSessionsRevoked) toast.success(text); else toast.error(text);
      setPassword(''); setConfirmation('');
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Не удалось сохранить пароль.';
      setMessage(text); setFailed(true); toast.error(text, { duration: 7000 });
    } finally {
      setBusy(false); locked.current = false;
    }
  };
  return <details className="vz-profile-section vz-profile-accordion">
    <summary className="vz-profile-summary">
      <span className="vz-profile-icon"><Lock size={18} /></span>
      <span className="min-w-0 flex-1"><span className="vz-profile-summary-title">Безопасность</span><span className="vz-profile-description block">Вход с паролем</span></span>
      <ChevronDown size={18} className="vz-profile-chevron shrink-0" />
    </summary>
    <div className="vz-profile-expanded">
    <p className="mt-2 text-xs leading-relaxed text-brand-500">Задайте новый пароль для входа. Если забудете его, войдите по коду из письма и задайте новый.</p>
    <form onSubmit={submit} className="mt-3 space-y-3">
      <div className="text-xs text-brand-600"><label htmlFor="profile-password-new">Новый пароль</label>
        <PasswordInput id="profile-password-new" placeholder="Например: личная фраза" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} required disabled={busy} value={password} onChange={e => setPassword(e.target.value)} className="vz-profile-input mt-1 w-full" />
      </div>
      <p className="text-xs text-brand-400">Не менее 8 символов.</p>
      <div className="text-xs text-brand-600"><label htmlFor="profile-password-confirmation">Повторите пароль</label>
        <PasswordInput id="profile-password-confirmation" placeholder="Повторите пароль" autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH} required disabled={busy} value={confirmation} onChange={e => setConfirmation(e.target.value)} className="vz-profile-input mt-1 w-full" />
      </div>
      {message && <p role={failed ? 'alert' : 'status'} className={`rounded-lg border p-3 text-sm leading-relaxed ${failed ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{message}</p>}
      <button type="submit" disabled={busy} className="vz-primary-action vz-profile-save flex w-full items-center justify-center gap-2 px-4 disabled:opacity-50">{busy && <Loader2 size={14} className="animate-spin" />} Сохранить пароль</button>
    </form>
    </div>
  </details>;
};
