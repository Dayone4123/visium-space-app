import React, { useState, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { authPersistence, supabase } from '../services/supabase';
import { TAB_ONLY_AUTH_MESSAGE } from '../services/authStorage';
import { registerLegalDocs } from '../services/authService';
import { isEmailContact } from '../services/telegramNotify';
import { requestRegistrationTelegramNotify, requestStudioInviteAcceptedTelegramNotify } from '../services/dataService';
import { sendGuestSupportMessage } from '../services/guestSupport';
import { clipChatText } from '../services/chatModeration';
import { WelcomeScreen } from './WelcomeScreen';
import { ANALYTICS_CONSENT_EVENT, openCookieSettings, readCookieConsent } from './StrictCookieConsent';
import { cookieRecordAllowsAuth } from '../services/publicGate';
import { AuthShell, type ShellView } from './AuthShell';
import { DocumentationCenter } from './DocumentationCenter';
import { ServiceFeatures } from './ServiceFeatures';
import { Modal } from './Modal';
import { UserRole, ChatMessage } from '../types';
import { Loader2, Mail, ArrowLeft, AlertCircle, HelpCircle, FileText, Info, User, Palette, Users, LifeBuoy, Phone, X, MessageSquare, Check } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { OtpInput } from './ui/OtpInput';
import { PasswordInput } from './ui/PasswordInput';
import { CaptchaDialog } from './ui/CaptchaDialog';
import { ConsentCheckboxRow } from './legal/ConsentCheckboxRow';
import { LegalDocumentModal } from './legal/LegalDocumentModal';
import {
  clearOtpVerifyFails,
  markOtpSent,
  markOtpVerifyFailed,
  otpSendCooldownSec,
  otpVerifyLockSec,
} from '../services/otpGuard';
import { fetchOtpChallenge, sendOtpWithCaptcha, type OtpChallenge } from '../services/otpCaptcha';
import { sanitizeSignupRole } from '../services/safeRole';
import { BRAND_EMAIL, maxBotUrl } from '../constants';
import { passwordLoginError, signInWithAccountPassword, saveOwnPassword, validateNewPassword, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '../services/passwordAuth';

const translateAuthError = (err: any, mode: 'LOGIN' | 'REGISTER'): string => {
  const msg = String(err?.message || err?.error_description || '').toLowerCase();

  if (msg.includes('не удалось отправить код') || msg.includes('otp_delivery_failed') || msg.includes('error sending') || msg.includes('smtp')) {
    return 'Не удалось отправить письмо с кодом. Подождите минуту и повторите запрос. Если пароль уже задан, выберите вход с паролем.';
  }
  if (msg.includes('fetch') || msg.includes('network') || msg.includes('connection')) {
    return 'Нет связи с сервером. Проверьте интернет и повторите запрос.';
  }

  if (msg.includes('already registered') || msg.includes('already been registered') || msg.includes('user already exists')) {
    return 'Этот адрес уже зарегистрирован. Войдите в систему.';
  }
  if (msg.includes('signups not allowed') || msg.includes('signup is disabled')) {
    return mode === 'REGISTER'
      ? 'Регистрация с этим адресом недоступна. Если вы уже есть в сервисе, войдите.'
      : 'Не удалось запросить код. Проверьте адрес; если вы новый пользователь, выберите регистрацию.';
  }
  if (msg.includes('user not found') || msg.includes('email not found')) {
    return 'Не удалось запросить код. Проверьте адрес или выберите регистрацию.';
  }
  if (msg.includes('invalid email') || msg.includes('unable to validate email') || msg.includes('valid email')) {
    return 'Проверьте адрес электронной почты.';
  }
  if (msg.includes('30 seconds') || msg.includes('60 seconds') || msg.includes('security purposes')) {
    return 'Повторный запрос возможен через минуту. Если письмо уже пришло — введите код.';
  }
  if (err?.status === 429 || msg.includes('rate limit')) {
    return 'Новый код не отправлен: достигнут лимит запросов. Подождите и попробуйте позже. Если письмо уже пришло, используйте его код.';
  }
  if (msg.includes('error sending') || msg.includes('unable to send') || msg.includes('smtp')) {
    return 'Не удалось отправить письмо с кодом. Попробуйте ещё раз.';
  }
  if (msg.includes('database error')) {
    return 'Не удалось сохранить данные. Проверьте имя и почту и попробуйте снова.';
  }
  if (/[а-яё]/i.test(String(err?.message || ''))) {
    return String(err.message);
  }
  return mode === 'REGISTER'
    ? 'Не удалось зарегистрироваться. Проверьте данные и попробуйте снова.'
    : 'Не удалось войти. Проверьте почту и попробуйте снова.';
};

const EMAIL_OTP_LENGTH = 6;
const emptyOtp = () => Array.from({ length: EMAIL_OTP_LENGTH }, () => '');
type GuestContactType = 'EMAIL' | 'PHONE' | 'TELEGRAM' | 'MAX';
const GUEST_CONTACT_LABELS: Record<GuestContactType, string> = {
  EMAIL: 'Email', PHONE: 'Телефон', TELEGRAM: 'Telegram', MAX: 'MAX',
};

const normalizeGuestContact = (type: GuestContactType, raw: string): string => {
  const value = raw.replace(/\s+/g, ' ').trim();
  if (!value) return '';
  if (type === 'EMAIL') return isEmailContact(value) ? value.toLowerCase() : '';
  if (type === 'PHONE') {
    const digits = value.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15 ? value : '';
  }
  const login = value.replace(/^https?:\/\/(?:t\.me|max\.ru)\//i, '').replace(/^@/, '');
  return /^[A-Za-z0-9_.-]{3,64}$/.test(login) ? `@${login}` : '';
};

type ShellHistoryState = { shellView?: ShellView; shellViewPushed?: boolean } | null;

export const Auth = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const openedFromProject = location.pathname.startsWith('/project/') || location.pathname.startsWith('/open/');
  const shellState = location.state as ShellHistoryState;
  const view: ShellView = shellState?.shellView ?? (openedFromProject ? 'auth' : 'welcome');
  /* Экран хранится в history.state: «Назад» возвращает предыдущий экран, обновление страницы его сохраняет. */
  const switchView = (next: ShellView) => {
    if (next === view) return;
    if (shellState?.shellViewPushed) {
      navigate(-1);
      return;
    }
    navigate(
      { pathname: location.pathname, search: location.search },
      { state: { shellView: next, shellViewPushed: true } },
    );
  };
  const [step, setStep] = useState<'EMAIL' | 'OTP'>('EMAIL');
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [email, setEmail] = useState('');
  const [loginWithPassword, setLoginWithPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [registrationPassword, setRegistrationPassword] = useState('');
  const [registrationPasswordConfirmation, setRegistrationPasswordConfirmation] = useState('');
  const passwordMinMet = Array.from(registrationPassword).length >= PASSWORD_MIN_LENGTH;
  const passwordMaxMet = registrationPassword.length <= PASSWORD_MAX_LENGTH && new TextEncoder().encode(registrationPassword).length <= 72;
  const passwordsMatch = Boolean(registrationPasswordConfirmation) && registrationPassword === registrationPasswordConfirmation;
  const registrationPasswordReady = passwordMinMet && passwordMaxMet && passwordsMatch;
  const registrationAttemptRef = useRef<{ email: string; nonce: string } | null>(null);
  const [fullName, setFullName] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [otpArray, setOtpArray] = useState<string[]>(emptyOtp);
  const [otpInvalid, setOtpInvalid] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [consentPrivacy, setConsentPrivacy] = useState(false);
  const [consentTerms, setConsentTerms] = useState(false);
  const [consentDataTransfer, setConsentDataTransfer] = useState(false);
  const [consentMarketing, setConsentMarketing] = useState(false);
  const [guestConsent, setGuestConsent] = useState(false);
  const [captcha, setCaptcha] = useState<OtpChallenge | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaStatus, setCaptchaStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [isCaptchaOpen, setIsCaptchaOpen] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState('');

  // Synchronous lock to prevent macro-clicker spam
  const isRequestingAuth = useRef(false);
  const captchaRequestId = useRef(0);

  // Support UI State
  const [isSupportMenuOpen, setIsSupportMenuOpen] = useState(false);
  const [isDocsOpen, setIsDocsOpen] = useState(false);
  const [isFeaturesOpen, setIsFeaturesOpen] = useState(false);
  const [legalOverlay, setLegalOverlay] = useState<'terms' | 'personalData' | 'dataTransfer' | 'marketing' | 'privacy' | null>(null);

  // Question Modal State (Guest Chat Form)
  const [cookieChosen, setCookieChosen] = useState(() => cookieRecordAllowsAuth(readCookieConsent()));
  const [isQuestionModalOpen, setIsQuestionModalOpen] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestContactType, setGuestContactType] = useState<GuestContactType>('EMAIL');
  const [guestContact, setGuestContact] = useState('');
  const [questionMessage, setQuestionMessage] = useState('');
  const [questionStatus, setQuestionStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const guestQuestionSending = useRef(false);

  const returnToWelcome = () => {
    setStep('EMAIL');
    setAuthMode('LOGIN');
    setEmail('');
    setFullName('');
    setSelectedRole(null);
    setOtpArray(emptyOtp());
    setOtpInvalid(false);
    setOtpVerified(false);
    setError(null);
    setConsentPrivacy(false);
    setConsentTerms(false);
    setConsentDataTransfer(false);
    setConsentMarketing(false);
    setCaptcha(null);
    setCaptchaAnswer('');
    setCaptchaStatus('idle');
    setIsCaptchaOpen(false);
    setWebsiteUrl('');
    setIsSupportMenuOpen(false);
    setIsFeaturesOpen(false);
    setLegalOverlay(null);
    navigate({ pathname: '/', search: '' }, { state: null });
  };

  useEffect(() => {
    let timer: number;
    if (cooldown > 0) {
      timer = window.setInterval(() => {
        setCooldown(prev => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!email) return;
    const wait = Math.max(otpSendCooldownSec(email), otpVerifyLockSec(email));
    if (wait > cooldown) setCooldown(wait);
  }, [email]);

  const loadCaptcha = async () => {
    const requestId = ++captchaRequestId.current;
    setCaptchaStatus('loading');
    try {
      const next = await fetchOtpChallenge();
      if (requestId !== captchaRequestId.current) return;
      setCaptcha(next);
      setCaptchaAnswer('');
      setCaptchaStatus('ready');
    } catch {
      if (requestId !== captchaRequestId.current) return;
      setCaptcha(null);
      setCaptchaAnswer('');
      setCaptchaStatus('error');
    }
  };

  useEffect(() => {
    if (step !== 'EMAIL') return;
    void loadCaptcha();
  }, [step, authMode]);

  useEffect(() => {
    const sync = () => setCookieChosen(cookieRecordAllowsAuth(readCookieConsent()));
    window.addEventListener(ANALYTICS_CONSENT_EVENT, sync);
    return () => window.removeEventListener(ANALYTICS_CONSENT_EVENT, sync);
  }, []);

  useEffect(() => {
    const allowed = cookieRecordAllowsAuth(readCookieConsent());
    setCookieChosen(allowed);
    if (view === 'auth' && !allowed) openCookieSettings();
  }, [view]);

  const requireCookieChoice = () => {
    if (cookieRecordAllowsAuth(readCookieConsent())) return true;
    openCookieSettings();
    return false;
  };

  /* Обычная клиентская проверка формы. Арифметическая проверка идёт отдельным шагом. */
  const handleSendCode = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireCookieChoice()) return;
    if (!email || cooldown > 0 || isRequestingAuth.current) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Проверьте email: укажите адрес вида name@example.ru без пробелов.');
      return;
    }
    const sendWait = otpSendCooldownSec(email);
    if (sendWait > 0) {
      setCooldown(sendWait);
      setError('Повторный запрос возможен через минуту.');
      return;
    }

    if (authMode === 'REGISTER') {
      try {
        validateNewPassword(registrationPassword, registrationPasswordConfirmation);
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Проверьте пароль.');
        return;
      }
      if (!selectedRole) {
        setError('Выберите вашу роль: Дизайнер или Клиент.');
        return;
      }
      if (!fullName.trim() || fullName.trim().split(' ').length < 2) {
        setError('Введите Имя и Фамилию.');
        return;
      }
      if (!consentPrivacy || !consentTerms || !consentDataTransfer) {
        setError('Отметьте обязательные согласия: политика, соглашение и передача данных в проекте.');
        return;
      }
    }

    setError(null);
    setCaptchaAnswer('');
    if (!captcha?.id) void loadCaptcha();
    setIsCaptchaOpen(true);
  };

  const handlePasswordLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!requireCookieChoice() || isRequestingAuth.current || !email.trim() || !password) return;
    isRequestingAuth.current = true; setLoading(true); setError(null);
    try {
      await signInWithAccountPassword(email, password);
      // The existing auth subscription handles the target route, consents and admin MFA.
    } catch (error) {
      setError(passwordLoginError(error));
    } finally {
      setPassword(''); setLoading(false); isRequestingAuth.current = false;
    }
  };

  const closeCaptcha = () => {
    if (isRequestingAuth.current) return;
    setIsCaptchaOpen(false);
    setCaptchaAnswer('');
  };

  /* Отправка кода. Ответ на пример проверяет edge-функция otp-captcha. */
  const requestOtpCode = async () => {
    if (!requireCookieChoice()) return;
    if (cooldown > 0 || isRequestingAuth.current) return;

    if (!captcha?.id || !captchaAnswer.trim()) {
      setError('Решите пример, чтобы получить код.');
      return;
    }

    isRequestingAuth.current = true;
    setLoading(true);
    setError(null);

    try {
      let metaData = {};

      if (authMode === 'REGISTER') {
        validateNewPassword(registrationPassword, registrationPasswordConfirmation);
        const nameParts = fullName.trim().split(' ');
        const firstName = nameParts[0];
        const lastName = nameParts.slice(1).join(' ');

        metaData = {
          full_name: fullName,
          name: fullName,
          first_name: firstName,
          last_name: lastName,
          role: sanitizeSignupRole(selectedRole),
          consent_privacy: true,
          consent_terms: true,
          consent_data_transfer: consentDataTransfer,
          consent_marketing: consentMarketing,
          agreed_to_terms: true,
          agreed_at: new Date().toISOString(),
        };
      }

      try {
        const sent = await sendOtpWithCaptcha({
          email,
          challengeId: captcha.id,
          answer: captchaAnswer.trim(),
          shouldCreateUser: authMode === 'REGISTER',
          data: authMode === 'REGISTER' ? metaData : undefined,
          honeypot: websiteUrl,
        });
        if (authMode === 'REGISTER' && sent.registrationNonce) registrationAttemptRef.current = { email: email.trim().toLowerCase(), nonce: sent.registrationNonce };
      } catch (otpErr: any) {
        await loadCaptcha();
        const tooSoon = /30 seconds|60 seconds|security purposes/i.test(String(otpErr?.message || ''));
        if (tooSoon) {
          markOtpSent(email);
          setCooldown(Math.max(60, otpSendCooldownSec(email)));
          setIsCaptchaOpen(false);
          setStep('OTP');
          setError('Повторный запрос возможен через минуту. Если письмо уже пришло — введите код.');
          return;
        }
        if (otpErr?.status === 429) {
          setCooldown(60);
          setIsCaptchaOpen(false);
          setError('Новый код не был отправлен: достигнут лимит писем. Подождите и запросите новый код позже.');
          return;
        }
        throw otpErr;
      }

      markOtpSent(email);
      setIsCaptchaOpen(false);
      setCaptchaAnswer('');
      setStep('OTP');
      setCooldown(otpSendCooldownSec(email) || 60);
    } catch (err: any) {
      setError(translateAuthError(err, authMode));
    } finally {
      setLoading(false);
      isRequestingAuth.current = false;
    }
  };

  const verifyCode = async (otp: string) => {
    if (isRequestingAuth.current || otpVerified || step !== 'OTP' || !requireCookieChoice()) return;
    if (!/^\d{6}$/.test(otp) || otp.length !== EMAIL_OTP_LENGTH) return;
    const lockSec = otpVerifyLockSec(email);
    if (lockSec > 0) {
      setError(`Слишком много неверных кодов. Подождите ${lockSec} с.`);
      setCooldown(Math.max(cooldown, lockSec));
      return;
    }
    isRequestingAuth.current = true;
    setLoading(true);
    setError(null);
    setOtpInvalid(false);
    let emailVerified = false;
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: otp,
        type: 'email',
      });
      if (error) throw error;
      emailVerified = true;
      setOtpVerified(true);
      clearOtpVerifyFails(email);
      if (data.user?.user_metadata?.password_setup_pending && authMode !== 'REGISTER') toast('Почта подтверждена. Задайте пароль в профиле, чтобы входить без писем.');

      if (authMode === 'REGISTER' && data.user) {
        const attempt = registrationAttemptRef.current;
        // Do not silently replace an existing account's password from the registration form.
        if (attempt && attempt.email === email.trim().toLowerCase() && data.user.user_metadata?.registration_nonce === attempt.nonce) {
          try {
            const passwordResult = await saveOwnPassword(data.user.id, registrationPassword, registrationPasswordConfirmation);
            if (!passwordResult.otherSessionsRevoked) toast.error('Пароль сохранён, но завершить другие сессии не удалось.');
          } catch {
            toast.error('Почта подтверждена, но пароль не сохранён. Задайте его в профиле.');
          }
        } else {
          toast('Этот аккаунт уже существует. Пароль не изменён; задать новый можно в профиле.');
        }
        const { data: existingProfile } = await supabase
          .from('profiles')
          .select('id, role')
          .eq('id', data.user.id)
          .maybeSingle();

        if (fullName) {
          if (existingProfile) {
            await supabase.from('profiles').update({
              name: fullName,
              email: email,
              consent_privacy: true,
              consent_terms: true,
              consent_data_transfer: consentDataTransfer,
              consent_marketing: consentMarketing,
              consent_at: new Date().toISOString(),
            }).eq('id', data.user.id);
          } else {
            await supabase.from('profiles').insert({
              id: data.user.id,
              email: email,
              name: fullName,
              role: sanitizeSignupRole(selectedRole),
              consent_privacy: true,
              consent_terms: true,
              consent_data_transfer: consentDataTransfer,
              consent_marketing: consentMarketing,
              consent_at: new Date().toISOString(),
            });
          }
        }

        requestRegistrationTelegramNotify();
        requestStudioInviteAcceptedTelegramNotify();

        if (!existingProfile) {
          try {
            await registerLegalDocs(data.user, fullName, {
              dataTransfer: consentDataTransfer,
              marketing: consentMarketing,
            }, 'registration');
          } catch (legalErr) {
            console.error(legalErr);
            toast.error('Аккаунт создан, но журнал согласия не записался. Напишите в поддержку.');
          }
        }
      }

    } catch (err: any) {
      if (!emailVerified) setOtpInvalid(true);
      const { lockedSec } = markOtpVerifyFailed(email);
      if (err.status === 429 || err.message?.includes('rate limit')) {
        setError('Слишком много попыток. Подождите минуту.');
        setCooldown(Math.max(cooldown, 60));
      } else if (lockedSec > 0) {
        setError(`Слишком много неверных кодов. Подождите ${lockedSec} с.`);
        setCooldown(Math.max(cooldown, lockedSec));
      } else if (err.status === 403) {
        setError('Срок действия кода истёк или он неверный. Запросите новый код.');
        setOtpArray(emptyOtp());
      } else {
        setError('Неверный код.');
      }
    } finally {
      isRequestingAuth.current = false;
      setLoading(false);
      if (emailVerified) {
        setRegistrationPassword('');
        setRegistrationPasswordConfirmation('');
        registrationAttemptRef.current = null;
      }
    }
  };

  const handleVerifyCode = (event: React.FormEvent) => {
    event.preventDefault();
    void verifyCode(otpArray.join(''));
  };

  const handleOtpChange = (next: string[]) => {
    if (isRequestingAuth.current || otpVerified) return;
    const changed = next.join(',') !== otpArray.join(',');
    if (!changed) return;
    setOtpArray(next);
    setOtpInvalid(false);
    if (!otpVerifyLockSec(email)) setError(null);
    // Auto-check only a newly completed code, never a render, retry or partial edit of a full code.
    if (otpArray.some(d => d === '') && next.every(d => /^\d$/.test(d))) {
      void verifyCode(next.join(''));
    }
  };

  const handleSendQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guestQuestionSending.current || questionStatus === 'loading') return;
    if (!guestConsent) {
      toast('Нужно согласие на обработку контактных данных.', { icon: '⚠️' });
      return;
    }

    const name = guestName.trim();
    const message = questionMessage.trim();
    const contact = normalizeGuestContact(guestContactType, guestContact);

    if (!name || !message) return;
    if (!contact) {
      toast(`Проверьте контакт: ${GUEST_CONTACT_LABELS[guestContactType]}.`, { icon: '⚠️' });
      return;
    }

    const lastSentStr = localStorage.getItem('vizium_last_support_time');
    if (lastSentStr && Date.now() - parseInt(lastSentStr, 10) < 60000) {
      toast('Пожалуйста, подождите 1 минуту перед отправкой следующего сообщения.', { icon: '⏳' });
      return;
    }

    guestQuestionSending.current = true;
    setQuestionStatus('loading');

    try {
      const contactInfo = `Имя: ${name} · ${GUEST_CONTACT_LABELS[guestContactType]}: ${contact}`.slice(0, 400);
      await sendGuestSupportMessage(clipChatText(message), null, contactInfo);

      localStorage.setItem('vizium_last_support_time', Date.now().toString());

      setQuestionStatus('success');
      setTimeout(() => {
        setIsQuestionModalOpen(false);
        setQuestionStatus('idle');
        setGuestName('');
        setGuestContact('');
        setGuestContactType('EMAIL');
        setQuestionMessage('');
        setGuestConsent(false);
      }, 3000);
    } catch (error) {
      console.error(error);
      setQuestionStatus('error');
    } finally {
      guestQuestionSending.current = false;
    }
  };

  const isWideRegister = authMode === 'REGISTER' && step === 'EMAIL';
  const cardRef = useRef<HTMLDivElement>(null);
  const cardBodyRef = useRef<HTMLElement>(null);
  const modeSwitching = useRef(false);
  const modeSwitchTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (modeSwitchTimer.current) window.clearTimeout(modeSwitchTimer.current);
  }, []);

  const switchAuthMode = (next: 'LOGIN' | 'REGISTER') => {
    if (!requireCookieChoice()) return;
    if (loading) return;
    setPassword(''); setLoginWithPassword(false);
    setRegistrationPassword(''); setRegistrationPasswordConfirmation(''); registrationAttemptRef.current = null;
    if (next === authMode || modeSwitching.current) return;
    setError(null);

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const card = cardRef.current;
    const body = cardBodyRef.current;
    if (reduceMotion || !card || !body) {
      setAuthMode(next);
      return;
    }

    modeSwitching.current = true;
    const first = card.getBoundingClientRect();
    body.classList.add('is-leaving');

    if (modeSwitchTimer.current) window.clearTimeout(modeSwitchTimer.current);
    modeSwitchTimer.current = window.setTimeout(() => {
      card.style.transition = 'none';
      card.style.overflow = 'hidden';
      card.style.maxWidth = 'none';
      card.style.width = `${first.width}px`;
      card.style.height = `${first.height}px`;

      flushSync(() => setAuthMode(next));

      card.style.width = '';
      card.style.height = '';
      card.style.maxWidth = '';
      const last = card.getBoundingClientRect();

      card.style.maxWidth = 'none';
      card.style.width = `${first.width}px`;
      card.style.height = `${first.height}px`;
      void card.offsetWidth;
      card.style.transition = 'width 220ms cubic-bezier(0.22, 1, 0.36, 1), height 220ms cubic-bezier(0.22, 1, 0.36, 1)';
      card.style.width = `${last.width}px`;
      card.style.height = `${last.height}px`;
      window.requestAnimationFrame(() => cardBodyRef.current?.classList.remove('is-leaving'));

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        card.style.width = '';
        card.style.height = '';
        card.style.maxWidth = '';
        card.style.overflow = '';
        card.style.transition = '';
        cardBodyRef.current?.classList.remove('is-leaving');
        card.removeEventListener('transitionend', onEnd);
        modeSwitching.current = false;
      };

      const onEnd = (event: TransitionEvent) => {
        if (event.target !== card) return;
        if (event.propertyName !== 'width' && event.propertyName !== 'height') return;
        finish();
      };
      card.addEventListener('transitionend', onEnd);
      window.setTimeout(finish, 280);
    }, 90);
  };

  const SupportDropdown = () => (
    <div className="vz-help vz-help-dropdown animate-fade-in-up">
      <div className="vz-help-dropdown-heading">
        <h4>Служба поддержки</h4>
        <p className="text-sm lg:text-base font-medium">Чем мы можем вам помочь?</p>
      </div>
      <div className="py-2">
        <button
          onClick={() => { setIsSupportMenuOpen(false); setIsQuestionModalOpen(true); }}
          className="w-full text-left px-5 py-3.5 hover:bg-brand-50 flex items-center gap-4 text-brand-700 transition-colors group"
        >
          <div className="p-2 bg-brand-50 text-brand-600 rounded-sm group-hover:bg-brand-100 transition-colors">
            <LifeBuoy size={16} />
          </div>
          <div className="flex flex-col">
            <span className="text-sm uppercase tracking-widest font-bold">Задать вопрос</span>
            <span className="text-xs text-brand-400">Ответим удобным способом</span>
          </div>
        </button>


        <a
          href={maxBotUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setIsSupportMenuOpen(false)}
          className="w-full px-5 py-3.5 hover:bg-brand-50 flex items-center gap-4 text-left text-brand-700 transition-colors group"
        >
          <span className="flex h-8 min-w-8 items-center justify-center rounded-sm bg-brand-50 group-hover:bg-brand-100 transition-colors">
            <img src="/max-logo.svg" alt="" className="h-6 w-6" aria-hidden="true" />
          </span>
          <span className="flex flex-col">
            <span className="text-sm uppercase tracking-widest font-bold">MAX</span>
            <span className="text-xs text-brand-400">Бот ВИЗИУМ</span>
          </span>
        </a>

        <a
          href={`mailto:${BRAND_EMAIL}`}
          onClick={() => setIsSupportMenuOpen(false)}
          className="w-full text-left px-5 py-3.5 hover:bg-brand-50 flex items-center gap-4 text-brand-700 transition-colors group focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-400"
        >
          <div className="p-2 bg-brand-50 text-brand-400 rounded-sm group-hover:bg-brand-100 transition-colors">
            <Mail size={16} aria-hidden="true" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-sm uppercase tracking-widest font-bold">Написать на почту</span>
            <span className="text-xs text-brand-700 underline underline-offset-2 break-all">{BRAND_EMAIL}</span>
          </div>
        </a>

        <div className="border-t border-brand-100 my-1 mx-4"></div>

        <button
          onClick={() => { setIsSupportMenuOpen(false); setIsDocsOpen(true); }}
          className="w-full text-left px-5 py-3.5 hover:bg-brand-50 flex items-center gap-4 text-brand-400 transition-colors group"
        >
          <div className="p-2 bg-brand-50 text-brand-400 rounded-sm group-hover:bg-brand-100 transition-colors">
            <FileText size={16} />
          </div>
          <div className="flex flex-col">
            <span className="text-sm uppercase tracking-widest font-bold">База знаний</span>
            <span className="text-xs text-brand-500/60">Регламенты и правовые документы</span>
          </div>
        </button>
      </div>
    </div>
  );

  const honeypotField = (
    <>
      <label className="sr-only" htmlFor="website_url">Сайт</label>
      <input
        id="website_url"
        type="text"
        tabIndex={-1}
        autoComplete="off"
        value={websiteUrl}
        onChange={(e) => setWebsiteUrl(e.target.value)}
        className="hidden"
        aria-hidden="true"
      />
    </>
  );

  const overlays = (
    <>
      <Modal isOpen={isDocsOpen} onClose={() => setIsDocsOpen(false)} title="База знаний" maxWidth="max-w-6xl" panelClassName="vz-help-dialog" followVisualViewport>
        <DocumentationCenter onOpenSupport={() => { setIsDocsOpen(false); setIsQuestionModalOpen(true); }} />
      </Modal>

      <Modal isOpen={isFeaturesOpen} onClose={() => setIsFeaturesOpen(false)} title="Возможности сервиса" maxWidth="max-w-4xl" panelClassName="vz-help-dialog" followVisualViewport>
        <ServiceFeatures onClose={() => setIsFeaturesOpen(false)} />
      </Modal>

      <CaptchaDialog
        open={isCaptchaOpen}
        question={captcha?.question}
        value={captchaAnswer}
        loading={loading}
        challengeLoading={captchaStatus === 'loading' || (isCaptchaOpen && captchaStatus === 'idle')}
        challengeFailed={captchaStatus === 'error'}
        error={error}
        onChange={setCaptchaAnswer}
        onRefresh={() => {
          setError(null);
          void loadCaptcha();
        }}
        onSubmit={() => void requestOtpCode()}
        onClose={closeCaptcha}
      />

      <LegalDocumentModal
        doc={legalOverlay === 'terms'
          ? 'TERMS_OF_SERVICE'
          : legalOverlay === 'personalData'
            ? 'PERSONAL_DATA_CONSENT'
            : legalOverlay === 'dataTransfer'
              ? 'DATA_TRANSFER'
              : legalOverlay === 'marketing'
                ? 'MARKETING_CONSENT'
                : legalOverlay === 'privacy'
                  ? 'PRIVACY_POLICY'
                  : null}
        onClose={() => setLegalOverlay(null)}
      />

      <Modal
        isOpen={isQuestionModalOpen}
        onClose={() => questionStatus !== 'loading' && setIsQuestionModalOpen(false)}
        title="Задать вопрос"
        maxWidth="max-w-md"
        panelClassName="vz-help-dialog vz-help-form"
        followVisualViewport
      >
        {questionStatus === 'success' ? (
          <div className="text-center py-8">
            <p className="mb-2 text-lg font-semibold text-brand-900">Сообщение отправлено</p>
            <p className="text-sm text-brand-500 leading-relaxed">
              Ответим по указанному контакту.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSendQuestion} className="space-y-4">
            <p className="text-sm text-brand-500 leading-relaxed">
              Напишите, как к вам обращаться, выберите удобный способ связи и опишите вопрос.
            </p>
            <div>
              <label htmlFor="guest-support-name" className="block text-[10px] uppercase tracking-widest text-brand-400 mb-1.5 font-bold">Имя</label>
              <input
                id="guest-support-name"
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                required
                autoComplete="name"
                placeholder="Как к вам обращаться"
                className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-[8.5rem_minmax(0,1fr)] gap-3">
              <div>
                <label htmlFor="guest-support-contact-type" className="block text-[10px] uppercase tracking-widest text-brand-400 mb-1.5 font-bold">Способ связи</label>
                <select
                  id="guest-support-contact-type"
                  value={guestContactType}
                  onChange={(e) => { setGuestContactType(e.target.value as GuestContactType); setGuestContact(''); }}
                  className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm"
                >
                  <option value="EMAIL">Email</option>
                  <option value="PHONE">Телефон</option>
                  <option value="TELEGRAM">Telegram</option>
                  <option value="MAX">MAX</option>
                </select>
              </div>
              <div>
              <label htmlFor="guest-support-contact" className="block text-[10px] uppercase tracking-widest text-brand-400 mb-1.5 font-bold">Контакт</label>
              <input
                id="guest-support-contact"
                type={guestContactType === 'EMAIL' ? 'email' : guestContactType === 'PHONE' ? 'tel' : 'text'}
                value={guestContact}
                onChange={(e) => setGuestContact(e.target.value)}
                required
                autoComplete={guestContactType === 'EMAIL' ? 'email' : guestContactType === 'PHONE' ? 'tel' : 'off'}
                placeholder={guestContactType === 'EMAIL' ? 'ivanov@mail.ru' : guestContactType === 'PHONE' ? '+7 900 000-00-00' : '@username'}
                className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm"
              />
              </div>
            </div>
            <div>
              <label htmlFor="guest-support-message" className="block text-[10px] uppercase tracking-widest text-brand-400 mb-1.5 font-bold">Сообщение</label>
              <textarea
                id="guest-support-message"
                rows={4}
                value={questionMessage}
                onChange={(e) => setQuestionMessage(e.target.value)}
                required
                placeholder="Опишите вопрос"
                className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm resize-y min-h-[96px]"
              />
            </div>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={guestConsent}
                onChange={(e) => setGuestConsent(e.target.checked)}
                className="w-4 h-4 mt-0.5 border-brand-300 rounded text-brand-900 flex-shrink-0"
              />
              <span className="text-xs text-brand-500 leading-relaxed">
                Согласен на обработку имени, контакта и текста обращения, включая их передачу уполномоченному администратору через MAX для ответа. Рассылки не отправляются.
              </span>
            </label>
            <button
              type="submit"
              disabled={questionStatus === 'loading' || !guestConsent}
              className="w-full py-3 bg-brand-900 text-white rounded-full text-[11px] font-bold uppercase tracking-widest hover:bg-black disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {questionStatus === 'loading' && <Loader2 size={14} className="animate-spin" />}
              {questionStatus === 'loading' ? 'Отправка...' : 'Отправить'}
            </button>
            {questionStatus === 'error' && (
              <p className="text-center text-xs text-red-600">Не удалось отправить. Попробуйте ещё раз.</p>
            )}
          </form>
        )}
      </Modal>
    </>
  );

  const shellButton = 'inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[11px] font-semibold leading-none transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.97] sm:gap-1.5 sm:px-3 sm:text-[0.72rem]';

  const shellActions = (
    <>
      <button
        type="button"
        onClick={() => setIsFeaturesOpen(true)}
        className={`${shellButton} border-brand-100 bg-white text-brand-900 hover:border-brand-300`}
      >
        <Info size={14} aria-hidden="true" className="hidden shrink-0 text-brand-500 sm:block" />
        Как это работает?
      </button>
      <div className="relative">
        <button
          type="button"
          onClick={() => setIsSupportMenuOpen(!isSupportMenuOpen)}
          aria-expanded={isSupportMenuOpen}
          className={`${shellButton} ${isSupportMenuOpen ? 'border-brand-900 bg-brand-900 text-white' : 'border-brand-100 bg-white text-brand-900 hover:border-brand-300'}`}
        >
          {isSupportMenuOpen ? <X size={14} aria-hidden="true" className="hidden shrink-0 sm:block" /> : <HelpCircle size={14} aria-hidden="true" className="hidden shrink-0 text-brand-500 sm:block" />}
          {isSupportMenuOpen ? 'Закрыть' : 'Помощь'}
        </button>
        {isSupportMenuOpen && (
          <div className="absolute right-0 top-full z-30 mt-2">
            <SupportDropdown />
          </div>
        )}
      </div>
    </>
  );

  return (
    <AuthShell
      view={view}
      actions={shellActions}
      overlays={overlays}
      onOpenDocument={view === 'auth' ? setLegalOverlay : undefined}
      onBrandHome={view === 'auth' ? returnToWelcome : undefined}
    >
      {view === 'welcome' ? (
        <WelcomeScreen onEnter={() => { if (requireCookieChoice()) switchView('auth'); }} />
      ) : (
      <div className="auth-stage relative flex flex-1 flex-col items-center px-4 pb-6 pt-6 sm:px-6 lg:px-10 lg:pb-8 lg:pt-8">
      <div
        ref={cardRef}
        data-auth-mode={step === 'OTP' ? 'otp' : authMode === 'REGISTER' ? 'register' : 'login'}
        className={`auth-card vz-auth-card relative z-10 my-auto w-full
          ${isWideRegister ? 'max-w-md lg:max-w-[52rem]' : 'max-w-md lg:max-w-[30rem]'}`}
      >
        {openedFromProject && (
          <p className="mb-4 rounded-[6px] border border-brand-100 bg-brand-50 px-3 py-2 text-center text-[11px] leading-relaxed text-brand-500 lg:text-xs">
            Ссылка ведёт в проект. После входа откроется этот адрес.
          </p>
        )}
        {authPersistence === 'tab' && (
          <p role="status" className="mb-4 rounded-[6px] border border-brand-100 bg-brand-50 px-3 py-2 text-center text-[11px] leading-relaxed text-brand-700 lg:text-xs">
            {TAB_ONLY_AUTH_MESSAGE}
          </p>
        )}

        {step === 'EMAIL' ? (
          <>
            <div className="vz-auth-intro text-center">
              <h2 className="mb-1 text-[1.45rem] font-semibold tracking-[-0.02em] text-brand-900 lg:text-[1.6rem]">
                {authMode === 'LOGIN' ? 'Вход в систему' : 'Регистрация'}
              </h2>
              <p className="mx-auto max-w-sm text-xs leading-relaxed text-brand-500 lg:text-sm">
                {authMode === 'LOGIN'
                  ? 'Войдите в своё рабочее пространство.'
                  : 'Создайте аккаунт, чтобы начать работу в ВИЗИУМ.'}
              </p>
            </div>

            <div className="vz-switch mx-auto mb-3 max-w-md" role="group" aria-label="Режим входа"
              data-choice={authMode === 'LOGIN' ? 'first' : 'second'}>
              <button type="button" onClick={() => switchAuthMode('LOGIN')} aria-pressed={authMode === 'LOGIN'}>Вход</button>
              <button type="button" onClick={() => switchAuthMode('REGISTER')} aria-pressed={authMode === 'REGISTER'}>Регистрация</button>
            </div>

            <form ref={cardBodyRef} className="auth-card-body" onSubmit={authMode === 'LOGIN' && loginWithPassword ? handlePasswordLogin : handleSendCode}>
              {authMode === 'REGISTER' ? (
                <div className="flex flex-col gap-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-9 lg:gap-y-4">
                  <div className="space-y-3">
                    <p className="vz-auth-field-label">Тип аккаунта</p>
                    <div className="vz-switch" role="group" aria-label="Роль при регистрации"
                      data-choice={selectedRole === UserRole.DESIGNER ? 'first' : selectedRole === UserRole.CLIENT ? 'second' : 'none'}>
                      <button type="button" aria-pressed={selectedRole === UserRole.DESIGNER}
                        onClick={() => setSelectedRole(UserRole.DESIGNER)}>
                        <Palette size={16} aria-hidden="true" /> Дизайнер
                      </button>
                      <button type="button" aria-pressed={selectedRole === UserRole.CLIENT}
                        onClick={() => setSelectedRole(UserRole.CLIENT)}>
                        <Users size={16} aria-hidden="true" /> Клиент
                      </button>
                    </div>

                    <div>
                      <label htmlFor="auth-full-name" className="vz-auth-field-label">Имя и фамилия</label>
                      <div className="relative">
                        <input
                          id="auth-full-name"
                          type="text"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          required
                          className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 pl-10 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm lg:text-base"
                          placeholder="Иван Иванов"
                        />
                        <div className="absolute left-3 top-3 text-brand-400"><User size={16} /></div>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="auth-register-email" className="vz-auth-field-label">Электронная почта</label>
                      <div className="relative">
                        <input
                          id="auth-register-email"
                          onInvalid={() => setError('Проверьте email: укажите полный адрес, например name@mail.ru, без пробелов.')}
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                          className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 pl-10 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm lg:text-base"
                          placeholder="ivanov@mail.ru"
                        />
                        <div className="absolute left-3 top-3 text-brand-400"><Mail size={16} /></div>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="auth-register-password" className="vz-auth-field-label">Придумайте пароль</label>
                      <PasswordInput id="auth-register-password" aria-describedby="auth-password-requirements" aria-invalid={Boolean(registrationPassword)&&!passwordMaxMet} placeholder="Например: личная фраза" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} disabled={loading} value={registrationPassword} onChange={e => setRegistrationPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-brand-200 p-2.5 text-sm text-brand-900" />
                      <div id="auth-password-requirements" className="vz-password-feedback" aria-live="polite">
                        <span data-met={passwordMinMet}>{passwordMinMet?<Check size={14} aria-hidden="true"/>:<span className="vz-password-dot" aria-hidden="true"/>}Не менее {PASSWORD_MIN_LENGTH} символов{passwordMinMet?' — выполнено':''}</span>
                        {!passwordMaxMet&&<span className="vz-password-warning">Пароль слишком длинный. Сократите его.</span>}
                      </div>
                    </div>
                    <div>
                      <label htmlFor="auth-register-password-confirmation" className="vz-auth-field-label">Повторите пароль</label>
                      <PasswordInput id="auth-register-password-confirmation" aria-describedby="auth-password-match" aria-invalid={Boolean(registrationPasswordConfirmation)&&!passwordsMatch} placeholder="Повторите пароль" autoComplete="new-password" required maxLength={PASSWORD_MAX_LENGTH} disabled={loading} value={registrationPasswordConfirmation} onChange={e => setRegistrationPasswordConfirmation(e.target.value)} className="mt-1 w-full rounded-lg border border-brand-200 p-2.5 text-sm text-brand-900" />
                      <div id="auth-password-match" className="vz-password-feedback" aria-live="polite">
                        {registrationPasswordConfirmation&&<span data-met={passwordsMatch} className={passwordsMatch?'':'vz-password-warning'}>{passwordsMatch&&<Check size={14} aria-hidden="true"/>}{passwordsMatch?'Пароли совпадают':'Пароли не совпадают'}</span>}
                      </div>
                    </div>
                    {honeypotField}
                  </div>

                  <div className="vz-auth-consents">
                    <p className="vz-auth-field-label">Согласия</p>
                    <ConsentCheckboxRow
                      doc="PERSONAL_DATA_CONSENT"
                      checked={consentPrivacy}
                      onChange={setConsentPrivacy}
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
                    <ConsentCheckboxRow
                      doc="MARKETING_CONSENT"
                      checked={consentMarketing}
                      onChange={setConsentMarketing}
                      onOpen={() => setLegalOverlay('marketing')}
                      statement="Я согласен получать"
                      optional
                    />
                  </div>
                  <div className="vz-auth-register-action border-t border-brand-100 pt-3 lg:col-span-2">
                    {error && !isCaptchaOpen && (
                      <div role="alert" className="vz-auth-otp-error p-3 text-xs flex items-start gap-2">
                        <AlertCircle size={14} className="mt-0.5 flex-shrink-0" /><span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={!cookieChosen || loading || cooldown > 0 || !consentPrivacy || !consentTerms || !consentDataTransfer || !fullName || !selectedRole || !registrationPasswordReady}
                      className="mt-1 w-full rounded-full bg-brand-900 py-3 text-[11px] font-bold uppercase tracking-widest text-white shadow-sm transition-colors hover:bg-black disabled:opacity-70 lg:text-xs"
                    >
                      {loading ? (
                        <div className="flex items-center justify-center gap-2">
                          <Loader2 className="animate-spin" size={18} />
                          <span>Ожидайте код... (до 1 мин)</span>
                        </div>
                      ) : (
                        cooldown > 0 ? `Подождите ${cooldown}с` : 'Зарегистрироваться'
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="auth-login-email" className="vz-auth-field-label">Электронная почта</label>
                    <div className="relative">
                      <input
                        id="auth-login-email"
                          onInvalid={() => setError('Проверьте email: укажите полный адрес, например name@mail.ru, без пробелов.')}
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        className="w-full bg-white text-brand-900 border border-brand-200 p-2.5 pl-10 rounded-lg focus:ring-1 focus:ring-brand-900 outline-none text-sm lg:text-base"
                        placeholder="ivanov@mail.ru"
                      />
                      <div className="absolute left-3 top-3 text-brand-400"><Mail size={16} /></div>
                    </div>
                  </div>

                  {honeypotField}

                  {error && !isCaptchaOpen && (
                    <div role="alert" className="vz-auth-otp-error p-3 text-xs flex items-start gap-2">
                      <AlertCircle size={14} className="mt-0.5 flex-shrink-0" /><span>{error}</span>
                    </div>
                  )}

                  {loginWithPassword ? <>
                    <label htmlFor="auth-login-password" className="vz-auth-field-label">Введите пароль</label>
                    <PasswordInput id="auth-login-password" placeholder="Введите ваш пароль" autoComplete="current-password" required disabled={loading} value={password} onChange={e => setPassword(e.target.value)} className="w-full rounded-lg border border-brand-200 bg-white p-2.5 text-sm text-brand-900" />
                    <p className="text-xs leading-relaxed text-brand-400">Пароль нужно заранее задать в профиле. Если его ещё нет или вы его забыли, используйте код из письма.</p>
                    <button type="submit" disabled={!cookieChosen || loading || !password} className="flex w-full items-center justify-center gap-2 rounded-full bg-brand-900 py-3 text-xs font-bold uppercase tracking-widest text-white disabled:opacity-50">{loading && <Loader2 size={18} className="animate-spin" />} Войти</button>
                  </> : <button
                    type="submit"
                    disabled={!cookieChosen || loading || cooldown > 0}
                    className="mt-3 w-full rounded-full bg-brand-900 py-3 text-[11px] font-bold uppercase tracking-widest text-white shadow-sm transition-colors hover:bg-black disabled:opacity-70 lg:text-xs"
                  >
                    {loading ? <span className="flex items-center justify-center gap-2"><Loader2 className="animate-spin" size={18} /> Ожидайте код... (до 1 мин)</span> : cooldown > 0 ? `Подождите ${cooldown}с` : 'Получить код'}
                  </button>}
                  <button type="button" disabled={loading} onClick={() => { setLoginWithPassword(v => !v); setPassword(''); setError(null); }} className="w-full py-2 text-xs font-semibold text-brand-600 hover:text-brand-900 disabled:opacity-50">{loginWithPassword ? 'Войти по коду из письма' : 'Или войти с паролем'}</button>
                  {!loginWithPassword && email.trim() && (
                    <button
                      type="button"
                      onClick={() => { if (!requireCookieChoice()) return; setError(null); setStep('OTP'); }}
                      className="w-full mt-2 py-2 text-[10px] lg:text-xs font-bold uppercase tracking-widest text-brand-500 hover:text-brand-800"
                    >
                      У меня уже есть код
                    </button>
                  )}
                </div>
              )}
            </form>
          </>
        ) : (
          <form onSubmit={handleVerifyCode} className="vz-auth-otp animate-fade-in space-y-4 text-center">
            <div>
              <h2 className="mb-2 text-[1.45rem] font-semibold tracking-[-0.02em] text-brand-900 lg:text-[1.6rem]">Введите код</h2>
              <p className="text-sm text-brand-500">Код отправлен на <span className="font-medium text-brand-900">{email}</span></p>
              <p className="text-[11px] text-brand-400 mt-2 leading-relaxed">Проверьте входящие и «Спам». Тема письма: «Код входа в Пространство ВИЗИУМ». Код действует 5 минут.</p>
            </div>

            <div className="vz-auth-otp-stage" data-invalid={otpInvalid || undefined} aria-busy={loading && !otpVerified}>
              {otpVerified ? <div className="vz-auth-otp-success" role="status"><span className="vz-auth-otp-check"><Check size={26} aria-hidden="true"/></span><span>Код подтверждён</span></div> :
                <OtpInput
                  value={otpArray}
                  onChange={handleOtpChange}
                  autoFocus
                  disabled={loading}
                  invalid={otpInvalid}
                />}
            </div>

            {error && <div role="alert" className="vz-auth-otp-error p-3 text-xs">{error}</div>}

            <button
              type="submit"
              disabled={!cookieChosen || loading || otpVerified || otpArray.some(d => d === '')}
              className="w-full py-3.5 bg-brand-900 text-white rounded-full font-bold uppercase tracking-widest text-[11px] lg:text-sm disabled:opacity-50"
            >
              {loading ? (
                <div className="flex items-center justify-center gap-2">
                  <Loader2 className="animate-spin" size={18} />
                  <span>Проверка...</span>
                </div>
              ) : otpVerified ? 'Подтверждено' : 'Подтвердить'}
            </button>

            <div className="vz-auth-otp-help">
              <p>{cooldown > 0 ? `Повторный запрос через ${cooldown} с` : 'Не пришло письмо с кодом?'}</p>
              <button type="button" disabled={loading || otpVerified} onClick={() => { setStep('EMAIL'); setOtpArray(emptyOtp()); setOtpInvalid(false); setOtpVerified(false); setError(null); }} className="vz-auth-otp-back"><ArrowLeft size={15} aria-hidden="true"/> Изменить почту или запросить код</button>
            </div>
          </form>
        )}
      </div>
      </div>
      )}
    </AuthShell>
  );
};
