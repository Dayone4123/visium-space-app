import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export const validateNewPassword = (password: string, confirmation: string) => {
  if (Array.from(password).length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    throw new Error('Используйте пароль не менее 8 символов. Если пароль очень длинный, сократите его.');
  }
  if (new TextEncoder().encode(password).length > 72) throw new Error('Пароль слишком длинный. Сократите его.');
  if (password !== confirmation) throw new Error('Пароли не совпадают.');
};

export const passwordLoginError = (error: unknown): string => {
  const value = error as { status?: number; message?: string } | null;
  if (value?.status === 429 || /rate.limit|too many/i.test(value?.message || '')) {
    return 'Слишком много попыток. Подождите и попробуйте позже.';
  }
  if (/fetch|network/i.test(value?.message || '')) return 'Нет связи с сервером. Проверьте подключение.';
  if (value?.status && value.status >= 500) return 'Сервис входа временно недоступен. Попробуйте позже или войдите по коду из письма.';
  return 'Не удалось войти. Проверьте почту и пароль. Если пароль ещё не задан, используйте код из письма.';
};

export const signInWithAccountPassword = async (email: string, password: string) => {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw error;
  if (!data.session) throw new Error('missing_session');
};

export const saveOwnPassword = async (expectedUserId: string, password: string, confirmation: string) => {
  validateNewPassword(password, confirmation);
  // Auth verifies the current session. Never accept a target email/user from a public form.
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (sessionError || !token) throw new Error('Войдите снова.');
  const { data, error: userError } = await supabase.auth.getUser(token);
  if (userError || !data.user || data.user.id !== expectedUserId) throw new Error('Сессия изменилась. Войдите снова.');
  // Pin the verified token: a concurrent account switch must not change the target.
  const headers = { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
  const response = await fetch(`${SUPABASE_URL}/functions/v1/account-password`, { method: 'POST', headers, body: JSON.stringify({ password }) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (result.error === 'reauthentication_required') throw new Error('Пароль не сохранён: для безопасности нужен недавний вход. Выйдите и войдите снова по коду, затем сохраните пароль в профиле.');
    if (result.error === 'mfa_required') throw new Error('Подтвердите вход администратора через MFA.');
    throw new Error('Не удалось сохранить пароль. Возможно, требуется повторный вход по коду.');
  }
  return { otherSessionsRevoked: result.otherSessionsRevoked === true };
};
