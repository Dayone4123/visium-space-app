import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';
import { STORAGE_BUCKETS } from './storagePaths';
import { assertSafeUpload, safeAttachmentName, shouldForceAttachment } from './uploadMime';
import { safeConsoleError } from './logSanitizer';
import { signGuestSupportAttachment } from './guestSupport';

const DEFAULT_BUCKET = STORAGE_BUCKETS.files;
const KNOWN_BUCKETS = [
  STORAGE_BUCKETS.chat,
  STORAGE_BUCKETS.files,
  STORAGE_BUCKETS.avatars,
  STORAGE_BUCKETS.consents,
  'projects',
] as const;

const SIGNED_URL_TTL_SECONDS = 300;
const SIGNED_URL_REFRESH_BUFFER_MS = 60 * 1000;

// The server-side write gate reads the client protocol from the x-client-info
// header. Raw XHR uploads must carry it explicitly: the native HTTP bridge
// forwards only headers set through setRequestHeader, and a silent failure of
// the global release-compat patch must not drop the gate header.
const clientProtocol = (): string => {
  try {
    const meta = document.querySelector('meta[name="vizium-client-protocol"]');
    return (meta && meta.getAttribute('content')) || '0';
  } catch {
    return '0';
  }
};

type SignedUrlCacheEntry = { url: string; expiresAt: number };
const signedViewUrlCache = new Map<string, SignedUrlCacheEntry>();
const signedViewUrlInflight = new Map<string, Promise<string>>();

const viewCacheKey = (bucket: string, path: string) => `${bucket}/${path}`;

const freshCachedViewUrl = (key: string): string => {
  const entry = signedViewUrlCache.get(key);
  if (!entry || !entry.url || entry.url === '#') {
    if (entry) signedViewUrlCache.delete(key);
    return '';
  }
  if (entry.expiresAt - Date.now() <= SIGNED_URL_REFRESH_BUFFER_MS) {
    signedViewUrlCache.delete(key);
    return '';
  }
  return entry.url;
};

let signedViewUrlCacheEpoch = 0;

export const clearSignedViewUrlCache = () => {
  signedViewUrlCacheEpoch += 1;
  signedViewUrlCache.clear();
  signedViewUrlInflight.clear();
};

export const parseStorageRef = (storagePath: string): { bucket: string; path: string } => {
  for (const bucket of KNOWN_BUCKETS) {
    if (storagePath.startsWith(`${bucket}/`)) {
      return { bucket, path: storagePath.slice(bucket.length + 1) };
    }
  }
  return { bucket: DEFAULT_BUCKET, path: storagePath };
};

export const getPublicUrl = (bucket: string, path: string): string => {
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
};

export const objectPathFromPublicUrl = (bucket: string, url: string): string | null => {
  const marker = `/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
};

const refFromStoredUrl = (url: string): { bucket: string; path: string } | null => {
  const publicMarker = '/storage/v1/object/public/';
  const signMarker = '/storage/v1/object/sign/';
  const authenticatedMarker = '/storage/v1/object/authenticated/';
  for (const marker of [publicMarker, signMarker, authenticatedMarker]) {
    const idx = url.indexOf(marker);
    if (idx === -1) continue;
    const rest = url.slice(idx + marker.length).split('?')[0];
    const slash = rest.indexOf('/');
    if (slash <= 0) return null;
    return {
      bucket: decodeURIComponent(rest.slice(0, slash)),
      path: decodeURIComponent(rest.slice(slash + 1)),
    };
  }
  return null;
};

// Historical project URLs are references only: sign the migrated object on the current API.
const LEGACY_STORAGE_ORIGIN = 'https://wgvvcvakgzzybrlxiaow.supabase.co';

const storageRefFromInputs = (url?: string | null, storagePath?: string | null): string | null => {
  let ref = storagePath || (url?.startsWith('#s3-path-') ? url.slice(9) : '');
  if (!ref && url && url !== '#') {
    if (/^(blob:|data:|\/)/.test(url)) return null;
    if (/^https?:/i.test(url)) {
      const origin = new URL(url).origin;
      if (origin !== new URL(SUPABASE_URL).origin && origin !== LEGACY_STORAGE_ORIGIN) return null;
      const parsed = refFromStoredUrl(url);
      if (!parsed || !KNOWN_BUCKETS.some(bucket => bucket === parsed.bucket)) return null;
      ref = `${parsed.bucket}/${parsed.path}`;
    } else ref = url;
  }
  return ref || null;
};

export const peekCachedSignedViewUrl = (url?: string | null, storagePath?: string | null): string => {
  const ref = storageRefFromInputs(url, storagePath);
  if (!ref) return '';
  const { bucket, path } = parseStorageRef(ref);
  return freshCachedViewUrl(viewCacheKey(bucket, path));
};

export const resolveReadableUrl = async (
  url?: string | null,
  storagePath?: string | null,
) => {
  if (url && /^(blob:|data:|\/)/.test(url) && !storagePath) return url;
  const ref = storageRefFromInputs(url, storagePath);
  if (!ref) {
    if (url && url !== '#' && /^https?:/i.test(url) && new URL(url).origin !== new URL(SUPABASE_URL).origin) {
      return url;
    }
    if (url && /^(blob:|data:|\/)/.test(url)) return url;
    return '';
  }
  const signed = await getSignedViewUrl(ref);
  if (!signed || signed === '#') throw new Error('Не удалось загрузить файл');
  return signed;
};

const mapStorageError = (message: string) => {
  if (/maximum allowed size/i.test(message)) {
    return 'Файл больше лимита хранилища (максимум 70 МБ)';
  }
  return message;
};

export const uploadObject = async (
  bucket: string,
  path: string,
  file: Blob | File,
  options?: {
    upsert?: boolean;
    contentType?: string;
    cacheControl?: string;
    onProgress?: (loaded: number, total: number) => void;
    timeoutMs?: number;
  }
): Promise<string> => {
  const contentType = options?.contentType || (file as File).type || 'application/octet-stream';
  await assertSafeUpload(file, (file as File).name);

  if (options?.onProgress) {
    await uploadObjectWithProgress(bucket, path, file, {
      contentType,
      upsert: options.upsert ?? false,
      cacheControl: options.cacheControl,
      onProgress: options.onProgress,
      timeoutMs: options.timeoutMs,
    });
  } else {
    const { error } = await supabase.storage.from(bucket).upload(path, file, {
      contentType,
      upsert: options.upsert ?? false,
      ...(options?.cacheControl ? { cacheControl: options.cacheControl } : {}),
    });
    if (error) {
      safeConsoleError('Supabase Storage upload error:', error);
      throw new Error(mapStorageError(error.message || 'Ошибка загрузки файла в хранилище'));
    }
  }
  if (bucket === STORAGE_BUCKETS.files || bucket === STORAGE_BUCKETS.chat || bucket === STORAGE_BUCKETS.avatars) {
    const { data, error } = await supabase.functions.invoke('validate-storage-object', {
      body: { bucket, path },
    });
    if (error || !['FORMAT_VERIFIED', 'SCREENED'].includes(String(data?.status || ''))) {
      await supabase.storage.from(bucket).remove([path]).catch(() => undefined);
      throw new Error('Файл не прошёл серверную проверку формата');
    }
  }
  return getPublicUrl(bucket, path);
};

const encodeObjectPath = (bucket: string, path: string) =>
  `${SUPABASE_URL}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;

const uploadObjectWithProgress = async (
  bucket: string,
  path: string,
  file: Blob | File,
  opts: {
    contentType: string;
    upsert: boolean;
    cacheControl?: string;
    onProgress: (loaded: number, total: number) => void;
    timeoutMs?: number;
  }
) => {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token || SUPABASE_ANON_KEY;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', encodeObjectPath(bucket, path));
    // The native HTTP bridge stores request headers on xhr._headers, which is
    // not initialized for fresh XHR instances; set it before writing headers so
    // they are forwarded to the server (the write gate reads x-client-info).
    const xhrHeaders = (xhr as unknown as { _headers?: Record<string, string> })._headers;
    if (!xhrHeaders) (xhr as unknown as { _headers: Record<string, string> })._headers = {};
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
    xhr.setRequestHeader('Content-Type', opts.contentType);
    xhr.setRequestHeader('x-upsert', opts.upsert ? 'true' : 'false');
    xhr.setRequestHeader('x-client-info', `vizium-protocol/${clientProtocol()}`);
    if (opts.cacheControl) xhr.setRequestHeader('cache-control', `max-age=${opts.cacheControl}`);
    if (opts.timeoutMs) xhr.timeout = opts.timeoutMs;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) opts.onProgress(event.loaded, event.total);
      else opts.onProgress(event.loaded, file.size);
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        opts.onProgress(file.size, file.size);
        resolve();
        return;
      }
      let message = 'Ошибка загрузки файла в хранилище';
      try {
        const parsed = JSON.parse(xhr.responseText);
        if (parsed?.message) message = parsed.message;
        else if (parsed?.error) message = parsed.error;
      } catch {
        if (xhr.responseText) message = xhr.responseText.slice(0, 180);
      }
      reject(new Error(mapStorageError(message)));
    };
    xhr.onerror = () => reject(new Error('Сеть оборвалась во время загрузки'));
    xhr.ontimeout = () => reject(new Error('Загрузка заняла слишком много времени'));
    xhr.send(file);
  });
};

export const fetchPdfData = async (storagePath: string): Promise<Uint8Array> => {
  const { bucket, path } = parseStorageRef(storagePath);
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) {
    throw new Error(error?.message || 'Не удалось скачать файл');
  }
  return new Uint8Array(await data.arrayBuffer());
};

export const getSignedViewUrl = async (storagePath: string) => {
  try {
    const { bucket, path } = parseStorageRef(storagePath);
    const key = viewCacheKey(bucket, path);
    const cached = freshCachedViewUrl(key);
    if (cached) return cached;

    const existing = signedViewUrlInflight.get(key);
    if (existing) return existing;

    const request = (async () => {
      const epoch = signedViewUrlCacheEpoch;
      if (bucket === STORAGE_BUCKETS.chat && path.startsWith('guests/')) {
        const guestUrl = await signGuestSupportAttachment(`${bucket}/${path}`);
        if (!guestUrl) throw new Error('Не удалось загрузить файл');
        return guestUrl;
      }
      const fileName = path.split('/').pop() || 'file';
      const { data, error } = shouldForceAttachment(fileName)
        ? await supabase.storage.from(bucket).createSignedUrl(path, SIGNED_URL_TTL_SECONDS, {
            download: safeAttachmentName(fileName),
          })
        : await supabase.storage.from(bucket).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
      if (error) throw error;
      const signedUrl = data.signedUrl || '';
      if (!signedUrl || signedUrl === '#') throw new Error('Не удалось загрузить файл');
      if (epoch === signedViewUrlCacheEpoch) {
        signedViewUrlCache.set(key, {
          url: signedUrl,
          expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
        });
      }
      return signedUrl;
    })();

    signedViewUrlInflight.set(key, request);
    try {
      return await request;
    } finally {
      if (signedViewUrlInflight.get(key) === request) {
        signedViewUrlInflight.delete(key);
      }
    }
  } catch (err) {
    safeConsoleError('Error getting view url:', err);
    return '#';
  }
};

export const getSignedDownloadUrl = async (
  storagePath: string,
  downloadName: string,
) => {
  try {
    const { bucket, path } = parseStorageRef(storagePath);
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300, {
      download: safeAttachmentName(downloadName || path.split('/').pop() || 'file'),
    });
    if (error) throw error;
    return data.signedUrl;
  } catch (err) {
    safeConsoleError('Error getting download url:', err);
    return null;
  }
};

export const deleteObject = async (storagePath: string) => {
  const { bucket, path } = parseStorageRef(storagePath);
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) {
    safeConsoleError('Delete from storage failed', error);
    throw error;
  }
};

export const deleteFileFromS3 = deleteObject;
