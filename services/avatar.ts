export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const AVATAR_BUCKET = 'avatars';

const USER_MESSAGE = 'Не удалось обновить фото. Прежнее фото сохранено.';
const FORMAT_MESSAGE = 'Этот формат фото не поддерживается. Выберите JPEG, PNG или WebP.';
const SIZE_MESSAGE = 'Файл больше 5 МБ.';
const MISMATCH_MESSAGE = 'Файл повреждён или тип не совпадает с содержимым.';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RANDOM_RE = /^[0-9a-f]{32}$/;
const FILE_RE = /^[A-Za-z0-9_-]{8,80}\.(jpe?g|png|webp|gif|heic|heif)$/i;
export const AVATAR_SIGNED_TTL_SECONDS = 120;
export const AVATAR_REFRESH_BEFORE_MS = 30_000;

export class AvatarUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AvatarUploadError';
  }
}

export type AvatarMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type AvatarExt = 'jpg' | 'png' | 'webp';

const EXT_BY_MIME: Record<AvatarMime, AvatarExt> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type AvatarFileLike = Blob & {
  name: string;
  type: string;
};

export type AvatarStoragePort = {
  upload: (path: string, file: Blob, contentType: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
};

const startsWith = (head: Uint8Array, bytes: number[]) =>
  head.length >= bytes.length && bytes.every((byte, index) => head[index] === byte);

const asciiAt = (head: Uint8Array, start: number, text: string) => {
  if (head.length < start + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (head[start + i] !== text.charCodeAt(i)) return false;
  }
  return true;
};

const sniffedKind = (head: Uint8Array): AvatarMime | 'gif' | 'heic' | 'svg' | 'unknown' => {
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (asciiAt(head, 0, 'RIFF') && asciiAt(head, 8, 'WEBP')) return 'image/webp';
  if (asciiAt(head, 0, 'GIF87a') || asciiAt(head, 0, 'GIF89a')) return 'gif';
  if (asciiAt(head, 4, 'ftyp')) {
    const brand = String.fromCharCode(...head.slice(8, 12)).toLowerCase();
    if (['heic', 'heix', 'hevc', 'heif', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(head).trimStart().toLowerCase();
  if (text.startsWith('<svg') || text.startsWith('<?xml') || text.startsWith('<!doctype')) return 'svg';
  return 'unknown';
};

const declaredExtension = (name: string): string => {
  const base = (name.replace(/\\/g, '/').split('/').pop() || '').trim().toLowerCase();
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).replace(/[^a-z0-9]/g, '');
};

const extensionMatches = (ext: string, mime: AvatarMime) => {
  if (!ext) return true;
  if (mime === 'image/jpeg') return ext === 'jpg' || ext === 'jpeg';
  if (mime === 'image/png') return ext === 'png';
  return ext === 'webp';
};

export async function inspectAvatarFile(file: AvatarFileLike): Promise<{ mime: AvatarMime; ext: AvatarExt }> {
  if (!file || file.size <= 0) throw new AvatarUploadError(MISMATCH_MESSAGE);
  if (file.size > AVATAR_MAX_BYTES) throw new AvatarUploadError(SIZE_MESSAGE);
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (head.length < 3) throw new AvatarUploadError(MISMATCH_MESSAGE);
  const kind = sniffedKind(head);
  if (kind === 'heic' || kind === 'svg' || kind === 'gif') throw new AvatarUploadError(FORMAT_MESSAGE);
  if (kind !== 'image/jpeg' && kind !== 'image/png' && kind !== 'image/webp') {
    throw new AvatarUploadError(MISMATCH_MESSAGE);
  }
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/heic' || mime === 'image/heif' || mime === 'image/svg+xml' || mime === 'image/gif') {
    throw new AvatarUploadError(FORMAT_MESSAGE);
  }
  if (mime && mime !== kind && !(kind === 'image/jpeg' && mime === 'image/jpg')) {
    throw new AvatarUploadError(MISMATCH_MESSAGE);
  }
  const ext = declaredExtension(file.name);
  if (ext === 'heic' || ext === 'heif' || ext === 'svg' || ext === 'gif') {
    throw new AvatarUploadError(FORMAT_MESSAGE);
  }
  if (!extensionMatches(ext, kind)) throw new AvatarUploadError(MISMATCH_MESSAGE);
  return { mime: kind, ext: EXT_BY_MIME[kind] };
}

export function buildAvatarObjectPath(userId: string, ext: AvatarExt, randomHex: string): string {
  if (!UUID_RE.test(userId) || !RANDOM_RE.test(randomHex)) {
    throw new AvatarUploadError(USER_MESSAGE);
  }
  if (ext !== 'jpg' && ext !== 'png' && ext !== 'webp') {
    throw new AvatarUploadError(FORMAT_MESSAGE);
  }
  return `${userId.toLowerCase()}/${randomHex}.${ext}`;
}

export function randomAvatarHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const safeObjectPath = (path: string): string | null => {
  if (!path || path.includes('\\') || path.includes('..') || path.startsWith('/') || path.includes('//')) return null;
  const parts = path.split('/');
  if (parts.length !== 2) return null;
  const [owner, file] = parts;
  if (!UUID_RE.test(owner) || !FILE_RE.test(file)) return null;
  return `${owner.toLowerCase()}/${file}`;
};

const pathFromStorageUrl = (stored: string, origin: string): string | null => {
  let url: URL;
  try {
    url = new URL(stored);
  } catch {
    return null;
  }
  let expected: URL;
  try {
    expected = new URL(origin);
  } catch {
    return null;
  }
  if (url.origin !== expected.origin) return null;
  const markers = [
    '/storage/v1/object/public/avatars/',
    '/storage/v1/object/sign/avatars/',
    '/storage/v1/object/authenticated/avatars/',
  ];
  const marker = markers.find((item) => url.pathname.includes(item));
  if (!marker) return null;
  const start = url.pathname.indexOf(marker);
  const raw = url.pathname.slice(start + marker.length);
  try {
    return safeObjectPath(decodeURIComponent(raw));
  } catch {
    return null;
  }
};

export function avatarObjectPathFromStored(stored: string | null | undefined, origin: string): string | null {
  if (!stored) return null;
  const trimmed = stored.trim();
  if (!trimmed || /^(blob:|data:)/i.test(trimmed)) return null;
  if (/^https?:/i.test(trimmed)) return pathFromStorageUrl(trimmed, origin);
  return safeObjectPath(trimmed);
}

export function canViewAvatarObject(
  path: string | null,
  viewerId: string | null | undefined,
  isAdmin: boolean,
  subjectId: string | null | undefined,
): boolean {
  const safe = path ? safeObjectPath(path) : null;
  if (!safe || !subjectId || !UUID_RE.test(subjectId)) return false;
  if (safe.split('/')[0] !== subjectId.toLowerCase()) return false;
  if (!viewerId || !UUID_RE.test(viewerId)) return false;
  // Фронтенд проверяет только соответствие path владельцу профиля. Итоговое право
  // на signed URL всегда определяет Storage RLS (владелец, администратор или
  // разрешённый участник общего проекта).
  return isAdmin || Boolean(viewerId);
}

type AvatarCacheEntry = { url: string; expiresAt: number };
const avatarViewCache = new Map<string, AvatarCacheEntry>();
const avatarViewInflight = new Map<string, Promise<{ url: string; expiresAt: number }>>();
let avatarClock = () => Date.now();

export function setAvatarClock(clock: () => number) {
  avatarClock = clock;
}

export function clearAvatarViewCache() {
  avatarViewCache.clear();
  avatarViewInflight.clear();
}

const avatarViewKey = (viewerId: string, path: string) => `${viewerId.toLowerCase()}\n${path}`;

export function dropAvatarViewUrl(viewerId: string, path: string) {
  if (!viewerId) return;
  avatarViewCache.delete(avatarViewKey(viewerId, path));
}

export function peekAvatarViewUrl(viewerId: string, path: string): string {
  if (!viewerId) return '';
  const key = avatarViewKey(viewerId, path);
  const entry = avatarViewCache.get(key);
  if (!entry) return '';
  if (entry.expiresAt - avatarClock() <= AVATAR_REFRESH_BEFORE_MS) {
    avatarViewCache.delete(key);
    return '';
  }
  return entry.url;
}

export async function loadAvatarViewUrl(
  path: string,
  sign: (path: string, ttlSeconds: number) => Promise<string>,
  viewerId: string,
): Promise<{ url: string; expiresAt: number }> {
  if (!viewerId || !UUID_RE.test(viewerId)) throw new AvatarUploadError(USER_MESSAGE);
  const key = avatarViewKey(viewerId, path);
  const fresh = avatarViewCache.get(key);
  if (fresh && fresh.expiresAt - avatarClock() > AVATAR_REFRESH_BEFORE_MS) {
    return fresh;
  }
  const pending = avatarViewInflight.get(key);
  if (pending) return pending;
  const request = (async () => {
    const url = await sign(path, AVATAR_SIGNED_TTL_SECONDS);
    if (!url || url.includes('/object/public/')) throw new AvatarUploadError(USER_MESSAGE);
    const expiresAt = avatarClock() + AVATAR_SIGNED_TTL_SECONDS * 1000;
    avatarViewCache.set(key, { url, expiresAt });
    return { url, expiresAt };
  })();
  avatarViewInflight.set(key, request);
  try {
    return await request;
  } finally {
    if (avatarViewInflight.get(key) === request) avatarViewInflight.delete(key);
  }
}

export function previousAvatarObjectPath(
  stored: string | null | undefined,
  userId: string,
  nextPath: string,
  origin: string,
): string | null {
  if (!UUID_RE.test(userId)) return null;
  const path = avatarObjectPathFromStored(stored, origin);
  if (!path || path === nextPath) return null;
  const owner = path.split('/')[0];
  if (owner !== userId.toLowerCase()) return null;
  return path;
}

const assertDecodableFile = async (file: Blob) => {
  if (typeof window === 'undefined' || typeof createImageBitmap !== 'function') return;
  try {
    const bitmap = await createImageBitmap(file);
    const ok = bitmap.width > 0 && bitmap.height > 0;
    bitmap.close?.();
    if (!ok) throw new Error('empty');
  } catch (error) {
    if (error instanceof AvatarUploadError) throw error;
    throw new AvatarUploadError(MISMATCH_MESSAGE);
  }
};

export async function replaceUserAvatar(input: {
  userId: string;
  file: AvatarFileLike;
  origin: string;
  previousStored?: string | null;
  storage: AvatarStoragePort;
  saveProfile: (path: string) => Promise<void>;
  decodeLocal?: (file: Blob) => Promise<void>;
  randomHex?: string;
}): Promise<{ path: string }> {
  const { mime, ext } = await inspectAvatarFile(input.file);
  const path = buildAvatarObjectPath(input.userId, ext, input.randomHex || randomAvatarHex());

  try {
    await input.storage.upload(path, input.file, mime);
  } catch {
    throw new AvatarUploadError(USER_MESSAGE);
  }

  try {
    await (input.decodeLocal || assertDecodableFile)(input.file);
  } catch {
    await input.storage.remove(path).catch(() => undefined);
    throw new AvatarUploadError(USER_MESSAGE);
  }

  try {
    await input.saveProfile(path);
  } catch {
    await input.storage.remove(path).catch(() => undefined);
    throw new AvatarUploadError(USER_MESSAGE);
  }

  const previous = previousAvatarObjectPath(input.previousStored, input.userId, path, input.origin);
  if (previous) await input.storage.remove(previous).catch(() => undefined);
  return { path };
}
