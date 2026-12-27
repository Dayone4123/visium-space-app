const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isEmailContact = (value: string) => EMAIL_RE.test(value.trim());

/** Приводит ввод к @username, если это похоже на логин или ссылку t.me */
export const normalizeTelegramHandle = (raw: string) => {
  const value = raw.trim();
  if (!value || isEmailContact(value)) return '';
  const fromUrl = value.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/@?([A-Za-z0-9_]{3,32})/i);
  if (fromUrl) return `@${fromUrl[1]}`;
  const handle = value.replace(/^@+/, '').replace(/\s+/g, '');
  if (/^[A-Za-z0-9_]{3,32}$/.test(handle)) return `@${handle}`;
  return '';
};
