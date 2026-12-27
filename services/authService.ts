
import { SUPABASE_URL, supabase } from './supabase';
import { hasCurrentConsents, legalDocumentsForRequest } from './consentState';
import { clearAvatarViewCache } from './avatar';
import { clearSignedViewUrlCache } from './s3Service';
import { clearProcurementPhotoCache } from './procurementPhotoCache';
import { clearBrowserAuthTokens, SIGN_OUT_SCOPE, supabaseAuthStorageKey } from './authStorage';

export { SIGN_OUT_SCOPE };

export const isUnauthorizedAuthError = (error: unknown): boolean => {
  const candidate = error as { status?: number; code?: string | number; message?: string } | null;
  const status = Number(candidate?.status || candidate?.code || 0);
  const message = String(candidate?.message || '').toLowerCase();
  return status === 401
    || candidate?.code === 'PGRST301'
    || message.includes('unauthorized')
    || message.includes('jwt')
    || message.includes('token');
};

export const clearStoredAuthSession = () => {
  clearBrowserAuthTokens(supabaseAuthStorageKey(SUPABASE_URL));
  clearSignedViewUrlCache();
  clearAvatarViewCache();
};

export const registerLegalDocs = async (
  user: { id: string; email?: string },
  fullName: string,
  consents?: { dataTransfer?: boolean; marketing?: boolean },
  source: 'registration' | 'invite' = 'registration'
) => {
  const { data, error } = await supabase.functions.invoke('generate-legal-docs', {
    body: {
      userId: user.id,
      fullName,
      consentDataTransfer: consents?.dataTransfer === true,
      consentMarketing: consents?.marketing === true,
      source,
      documents: legalDocumentsForRequest(),
    },
  });

  if (error) {
    console.error('Ошибка фиксации согласия:', error);
    let detail = error.message || 'Не удалось зафиксировать согласие';
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        const body = await ctx.json() as { error?: string; msg?: string; message?: string };
        detail = body.error || body.msg || body.message || detail;
      }
    } catch {
      /* keep default */
    }
    if (/InvalidWorkerCreation|fontkit|bootstrap runtime/i.test(detail)) {
      throw new Error('Серверная фиксация согласия временно недоступна. Обновите страницу через минуту.');
    }
    throw new Error(detail);
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  if (!Array.isArray(data?.records) || !hasCurrentConsents(data.records)) {
    throw new Error('Сервер сохранил другую редакцию документов. Обновите страницу и повторите попытку.');
  }
  return data;
};

export const signOut = async () => {
  const { error } = await supabase.auth.signOut({ scope: SIGN_OUT_SCOPE });
  if (error) return { error };
  clearStoredAuthSession();
  clearProcurementPhotoCache();
  return { error: null };
};

export const getCurrentSession = async () => {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      if (error.message.includes('refresh_token_not_found') || error.status === 400 || isUnauthorizedAuthError(error)) {
        console.warn('Invalid refresh token detected. Clearing local session data.');
        clearStoredAuthSession();
      }
      return null;
    }
    return data.session;
  } catch {
    console.error('Session retrieval failed');
    return null;
  }
};

export const subscribeToAuthChanges = (callback: (event: string, session: any) => void) => {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    const eventName = String(event);
    const nextId = session?.user?.id || null;
    const signedOut = eventName === 'SIGNED_OUT' || eventName === 'TOKEN_REFRESH_ERROR';
    if (signedOut || (lastAuthUserId !== undefined && nextId !== lastAuthUserId)) {
      clearSignedViewUrlCache();
      clearProcurementPhotoCache();
      clearAvatarViewCache();
    }
    lastAuthUserId = nextId;
    callback(event, session);
  });
  return data.subscription;
};

let lastAuthUserId: string | null | undefined;
