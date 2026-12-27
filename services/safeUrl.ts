const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:', 'blob:']);

export const isSafeHref = (raw: string | null | undefined): boolean => {
  if (raw == null) return false;
  const value = raw.trim();
  if (!value) return false;
  if (value.startsWith('#') || value.startsWith('/')) return true;
  try {
    const parsed = new URL(value, 'https://vizium-space.ru');
    return ALLOWED_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
};

export const openSafeExternal = (url: string, target: '_blank' | '_self' = '_blank'): void => {
  if (!isSafeHref(url)) return;
  if (target === '_blank') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  window.location.assign(url);
};

export const safeHref = (raw: string | null | undefined): string | undefined => {
  const value = raw?.trim();
  if (!value || !isSafeHref(value)) return undefined;
  return value;
};
