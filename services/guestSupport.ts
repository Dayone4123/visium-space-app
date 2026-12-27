import { supabase } from './supabase';
import { assertSafeUpload } from './uploadMime';

const SESSION_KEY = 'vizium_guest_support_session';

export interface GuestSupportSession {
  guestId: string;
  secret: string;
  expiresAt: string;
}

const readSession = (): GuestSupportSession | null => {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as GuestSupportSession | null;
    if (!value?.guestId || !value.secret || Date.parse(value.expiresAt) <= Date.now()) return null;
    return value;
  } catch {
    return null;
  }
};

const invoke = async <T>(action: string, payload: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await supabase.functions.invoke('guest-support', { body: { action, ...payload } });
  if (error || data?.error) throw new Error(data?.error || error?.message || 'guest_support_failed');
  return data as T;
};

export const ensureGuestSupportSession = async (): Promise<GuestSupportSession> => {
  const current = readSession();
  if (current) return current;
  const created = await invoke<GuestSupportSession>('start');
  localStorage.setItem(SESSION_KEY, JSON.stringify(created));
  return created;
};

const withSession = async <T>(action: string, payload: Record<string, unknown> = {}): Promise<T> => {
  let session = await ensureGuestSupportSession();
  try {
    return await invoke<T>(action, { ...payload, guestId: session.guestId, secret: session.secret });
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'unauthorized') throw error;
    localStorage.removeItem(SESSION_KEY);
    session = await ensureGuestSupportSession();
    return invoke<T>(action, { ...payload, guestId: session.guestId, secret: session.secret });
  }
};

export const listGuestSupportMessages = async () =>
  withSession<{ messages: any[] }>('list').then((result) => result.messages);

export const sendGuestSupportMessage = async (
  text: string,
  attachmentUrl?: string | null,
  contactInfo?: string | null
) =>
  withSession<{ message: any }>('send', {
    text,
    attachmentUrl,
    ...(contactInfo ? { contactInfo } : {}),
  }).then((result) => result.message);

const GUEST_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

export const uploadGuestSupportAttachment = async (file: File): Promise<string> => {
  if (file.size > GUEST_ATTACHMENT_MAX_BYTES) {
    throw new Error('Файл слишком большой (максимум 10 МБ)');
  }
  await assertSafeUpload(file, file.name);
  const signed = await withSession<{ path: string; token: string; storedUrl: string }>('sign-upload', {
    fileName: file.name,
    contentType: file.type || 'application/octet-stream',
    size: file.size,
  });
  const { error } = await supabase.storage.from('chat-attachments')
    .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type || 'application/octet-stream' });
  if (error) throw error;
  const validated = await withSession<{ status: string }>('validate-upload', { storageRef: signed.storedUrl });
  if (!['FORMAT_VERIFIED', 'SCREENED'].includes(String(validated.status || ''))) {
    throw new Error('Файл не прошёл серверную проверку');
  }
  return signed.storedUrl;
};

export const signGuestSupportAttachment = async (storageRef: string): Promise<string | null> => {
  const session = readSession();
  if (!session || !decodeURIComponent(storageRef).includes(`guests/${session.guestId}/support/`)) return null;
  return withSession<{ url: string }>('sign-download', { storageRef }).then((result) => result.url);
};
