import { supabase } from './supabase';

export type OtpChallenge = { id: string; question: string };

const readFunctionError = async (error: unknown): Promise<string> => {
  const err = error as { message?: string; context?: Response };
  if (err?.context && typeof err.context.json === 'function') {
    try {
      const body = await err.context.json();
      if (body?.error) return String(body.error);
    } catch {
      /* ignore */
    }
  }
  return String(err?.message || 'Не удалось отправить код.');
};

export const fetchOtpChallenge = async (): Promise<OtpChallenge> => {
  const { data, error } = await supabase.functions.invoke('otp-captcha', {
    body: { action: 'challenge' },
  });
  if (error) throw new Error(await readFunctionError(error));
  if (data?.error) throw new Error(String(data.error));
  if (!data?.id || !data?.question) throw new Error('Не удалось получить пример.');
  return { id: String(data.id), question: String(data.question) };
};

export const sendOtpWithCaptcha = async (args: {
  email: string;
  challengeId: string;
  answer: string;
  shouldCreateUser: boolean;
  data?: Record<string, unknown>;
  honeypot?: string;
}): Promise<{ registrationNonce: string | null }> => {
  const { data, error } = await supabase.functions.invoke('otp-captcha', {
    body: { action: 'send', ...args },
  });
  if (error) {
    const wrapped = new Error(await readFunctionError(error)) as Error & { status?: number };
    wrapped.status = (error as { context?: Response }).context?.status ?? (error as { status?: number }).status;
    throw wrapped;
  }
  if (data?.error) {
    const wrapped = new Error(String(data.error)) as Error & { status?: number };
    wrapped.status = typeof data.status === 'number' ? data.status : 400;
    throw wrapped;
  }
  return { registrationNonce: typeof data?.registrationNonce === 'string' && /^[0-9a-f-]{36}$/i.test(data.registrationNonce) ? data.registrationNonce : null };
};
