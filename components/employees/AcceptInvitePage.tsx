import { ORG_ROLE_LABELS } from '../../services/orgPermissions';
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Logo } from '../Logo';
import { ConsentCheckboxRow } from '../legal/ConsentCheckboxRow';
import { LegalDocumentModal } from '../legal/LegalDocumentModal';
import { SiteFooter } from '../ui/SiteFooter';
import { InviteStatus, UserRole } from '../../types';
import { acceptInvite, previewInvite, InvitePreview } from '../../services/orgService';
import { requestStudioInviteAcceptedTelegramNotify } from '../../services/dataService';
import { registerLegalDocs } from '../../services/authService';
import { supabase } from '../../services/supabase';
import { ANALYTICS_CONSENT_EVENT, openCookieSettings, readCookieConsent } from '../StrictCookieConsent';
import { cookieRecordAllowsAuth } from '../../services/publicGate';
import { fetchOtpChallenge, sendOtpWithCaptcha, OtpChallenge } from '../../services/otpCaptcha';
import { validateNewPassword, saveOwnPassword, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '../../services/passwordAuth';

export const AcceptInvitePage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const lock = useRef(false);

  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [answer, setAnswer] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const registrationNonce = useRef<string | null>(null);
  const [consentPersonalData, setConsentPersonalData] = useState(false);
  const [consentTerms, setConsentTerms] = useState(false);
  const [consentDataTransfer, setConsentDataTransfer] = useState(false);
  const [legalOverlay, setLegalOverlay] = useState<'terms' | 'personalData' | 'dataTransfer' | null>(null);
  const [cookieChosen, setCookieChosen] = useState(() => cookieRecordAllowsAuth(readCookieConsent()));

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!token) {
        setError('Ссылка приглашения неполная');
        setLoading(false);
        return;
      }
      try {
        const data = await previewInvite(token);
        if (cancelled) return;
        if (!data) {
          setError('Приглашение не найдено или уже использовано.');
        } else if (data.status === InviteStatus.EXPIRED || new Date(data.expiresAt).getTime() <= Date.now()) {
          setError('Срок приглашения истёк. Попросите директора отправить его ещё раз.');
        } else if (data.status === InviteStatus.ACCEPTED) {
          setError('Приглашение не найдено или уже использовано.');
        } else if (!data.email || !data.organizationName) {
          setError('Приглашение не найдено или уже использовано.');
        } else {
          setPreview(data);
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Не удалось открыть приглашение');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    const sync = () => setCookieChosen(cookieRecordAllowsAuth(readCookieConsent()));
    window.addEventListener(ANALYTICS_CONSENT_EVENT, sync);
    if (!readCookieConsent()) openCookieSettings();
    return () => window.removeEventListener(ANALYTICS_CONSENT_EVENT, sync);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookieRecordAllowsAuth(readCookieConsent())) {
      openCookieSettings();
      return;
    }
    if (!token || !preview || lock.current) return;
    if (!preview.email || !preview.organizationName || !preview.role) {
      setError('Приглашение не найдено или уже использовано.');
      return;
    }
    const inviteEmail = preview.email;
    if (!fullName.trim() || fullName.trim().split(' ').length < 2) {
      setError('Введите имя и фамилию');
      return;
    }
    try { validateNewPassword(password, password2); }
    catch (validationError) { setError(validationError instanceof Error ? validationError.message : 'Проверьте пароль'); return; }
    if (!consentPersonalData || !consentTerms) {
      setError('Нужно согласие с политикой и пользовательским соглашением');
      return;
    }
    if (!consentDataTransfer) {
      setError('Нужно согласие на передачу контактов внутри проекта');
      return;
    }

    lock.current = true;
    setSubmitting(true);
    setError(null);

    const meta = {
      full_name: fullName.trim(),
      name: fullName.trim(),
      role: UserRole.DESIGNER,
      consent_privacy: true,
      consent_terms: true,
      consent_data_transfer: true,
      agreed_to_terms: true,
      agreed_at: new Date().toISOString(),
    };

    try {
      let userId: string | undefined;

      const { data: signedIn } = await supabase.auth.getSession();
      if (signedIn.session?.user?.email?.toLowerCase() === inviteEmail.toLowerCase()) {
        userId = signedIn.session.user.id;
      } else {
        if (signedIn.session) {
          await supabase.auth.signOut();
        }

        if (!codeSent) {
          if (!challenge) { setChallenge(await fetchOtpChallenge()); return; }
          try {
            const sent = await sendOtpWithCaptcha({ email: inviteEmail, challengeId: challenge.id, answer, shouldCreateUser: true, data: meta });
            registrationNonce.current = sent.registrationNonce; setCodeSent(true); setCode('');
          } catch (sendError) { setChallenge(null); setAnswer(''); throw sendError; }
          return;
        }
        const { data: confirmed, error: confirmationError } = await supabase.auth.verifyOtp({ email: inviteEmail, token: code.trim(), type: 'email' });
        if (confirmationError || !confirmed.user?.id || confirmed.user.email?.toLowerCase() !== inviteEmail.toLowerCase()) throw new Error('Не удалось подтвердить код. Проверьте его или запросите новый.');
        userId = confirmed.user.id;
        // Existing accounts must not get the password typed into an invite form.
        if (registrationNonce.current && confirmed.user.user_metadata?.registration_nonce === registrationNonce.current) {
          try { await saveOwnPassword(userId, password, password2); }
          catch { toast.error('Почта подтверждена, но пароль не сохранён. Задайте его в профиле.'); }
        }
        setPassword(''); setPassword2(''); setCode(''); registrationNonce.current = null;
      }

      if (!userId) throw new Error('Не удалось создать сессию');

      await supabase.from('profiles').upsert({
        id: userId,
        email: inviteEmail,
        name: fullName.trim(),
        role: UserRole.DESIGNER,
        consent_privacy: true,
        consent_terms: true,
        consent_data_transfer: true,
        consent_at: new Date().toISOString(),
      });

      await registerLegalDocs({ id: userId, email: inviteEmail }, fullName.trim(), { dataTransfer: true }, 'invite');

      try {
        await acceptInvite(token);
      } catch (acceptErr: any) {
        const consumed = /не найдено или уже использовано/i.test(String(acceptErr?.message || ''));
        if (!consumed) throw acceptErr;
        const { data: joined } = await supabase
          .from('profiles')
          .select('organization_id')
          .eq('id', userId)
          .maybeSingle();
        if (!joined?.organization_id) throw acceptErr;
      }

      requestStudioInviteAcceptedTelegramNotify();

      toast.success('Добро пожаловать в студию');
      navigate('/', { replace: true });
      window.location.reload();
    } catch (err: any) {
      setError(err?.message || 'Не удалось принять приглашение');
    } finally {
      setSubmitting(false);
      lock.current = false;
    }
  };

  return (
    <div className="invite-gate min-h-screen bg-[#f9f8f7] flex flex-col">
      <LegalDocumentModal
        doc={legalOverlay === 'personalData'
          ? 'PERSONAL_DATA_CONSENT'
          : legalOverlay === 'terms'
            ? 'TERMS_OF_SERVICE'
            : legalOverlay === 'dataTransfer'
              ? 'DATA_TRANSFER'
              : null}
        onClose={() => setLegalOverlay(null)}
      />

      <div className="flex-1 flex items-center justify-center p-4 py-10">
        <div className="w-full max-w-md bg-white border border-subtle rounded-2xl shadow-sm p-6 md:p-8">
          <Link to="/" className="inline-flex mb-6">
            <Logo className="h-10 w-auto" />
          </Link>

          {loading ? (
            <div className="py-16 flex justify-center">
              <Loader2 className="animate-spin text-brand-800" size={28} />
            </div>
          ) : error && !preview ? (
            <div>
              <h1 className="font-serif text-2xl text-brand-900 mb-3">Приглашение недоступно</h1>
              <p className="text-sm text-brand-500 mb-6">{error}</p>
              <Link to="/" className="text-xs font-bold uppercase tracking-widest text-brand-800 hover:underline">
                На главную
              </Link>
            </div>
          ) : preview ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1">
                  {preview.organizationName}
                </p>
                <h1 className="font-serif text-2xl text-brand-900">Приглашение в студию</h1>
                <p className="text-sm text-brand-500 mt-1">
                  {preview.email} · {preview.role ? (ORG_ROLE_LABELS[preview.role] || preview.role) : ''}
                </p>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">ФИО</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  placeholder="Иванова Анна"
                  className="w-full border border-brand-200 rounded-lg p-2.5 text-sm outline-none focus:ring-1 focus:ring-brand-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">Пароль</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  className="w-full border border-brand-200 rounded-lg p-2.5 text-sm outline-none focus:ring-1 focus:ring-brand-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">Повторите пароль</label>
                <input
                  type="password"
                  value={password2}
                  onChange={(e) => setPassword2(e.target.value)}
                  required
                  autoComplete="new-password"
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  className="w-full border border-brand-200 rounded-lg p-2.5 text-sm outline-none focus:ring-1 focus:ring-brand-900"
                />
              </div>

              {challenge && !codeSent && <label className="block text-sm text-brand-600">Проверка: {challenge.question}
                <input value={answer} onChange={event => setAnswer(event.target.value)} inputMode="numeric" required className="mt-1 w-full rounded-lg border border-brand-200 p-2.5" />
              </label>}
              {codeSent && <div className="space-y-2">
                <label className="block text-sm text-brand-600">Код из письма
                  <input value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required className="mt-1 w-full rounded-lg border border-brand-200 p-2.5" />
                </label>
                <p className="text-xs text-brand-500">Подтвердите почту. Пароль новой учётной записи сохраняется только после подтверждения. Пароль существующего аккаунта не изменится.</p>
                <button type="button" disabled={submitting} onClick={() => { setCodeSent(false); setCode(''); setChallenge(null); setAnswer(''); registrationNonce.current = null; }} className="text-xs underline">Запросить новый код</button>
              </div>}
              <div className="space-y-1.5">
                <ConsentCheckboxRow
                  doc="PERSONAL_DATA_CONSENT"
                  checked={consentPersonalData}
                  onChange={setConsentPersonalData}
                  onOpen={() => setLegalOverlay('personalData')}
                  statement="Я согласен с"
                />
                <ConsentCheckboxRow
                  doc="TERMS_OF_SERVICE"
                  checked={consentTerms}
                  onChange={setConsentTerms}
                  onOpen={() => setLegalOverlay('terms')}
                  statement="Я принимаю"
                />
                <ConsentCheckboxRow
                  doc="DATA_TRANSFER"
                  checked={consentDataTransfer}
                  onChange={setConsentDataTransfer}
                  onOpen={() => setLegalOverlay('dataTransfer')}
                  statement="Я согласен на"
                />
              </div>
              <p className="text-[10px] text-brand-400">Редакции и даты указаны в каждом открываемом документе. <a href="#/privacy" target="_blank" rel="noreferrer" className="underline">Политика в отношении обработки персональных данных</a>.</p>

              {error && (
                <div className="p-3 bg-red-50 border border-red-100 text-red-600 text-xs flex items-start gap-2 rounded">
                  <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={!cookieChosen || submitting || !consentPersonalData || !consentTerms || !consentDataTransfer}
                className="w-full py-3.5 bg-brand-900 text-white rounded-sm font-bold uppercase tracking-widest text-xs transition-transform duration-150 active:scale-[0.97] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : null}
                {codeSent ? 'Подтвердить и присоединиться' : challenge ? 'Отправить код' : 'Продолжить'}
              </button>
            </form>
          ) : null}
        </div>
      </div>
      <SiteFooter />
    </div>
  );
};
