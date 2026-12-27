const SENSITIVE_KEY =
  /^(pass(word|wd)?|token|secret|authorization|cookie|jwt|refresh_token|access_token|api[_-]?key|backup_password|otp|invite_token|token_hash|session|ip(_address)?)$/i;

const JWT_RE = /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9._-]+/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._-]+/gi;

const redactString = (value: string) =>
  value.replace(JWT_RE, '[jwt]').replace(BEARER_RE, 'Bearer [redacted]');

export const sanitizeLogValue = (value: unknown, depth = 0): unknown => {
  if (depth > 6) return '[truncated]';
  if (value == null) return value;
  if (typeof value === 'string') {
    const clipped = value.length > 400 ? `${value.slice(0, 200)}…` : value;
    return redactString(clipped);
  }
  if (typeof value !== 'object') return value;
  if (value instanceof Error) {
    return { name: value.name, message: redactString(value.message) };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => sanitizeLogValue(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : sanitizeLogValue(nested, depth + 1);
  }
  return out;
};

export const sanitizeLogDetails = (details?: Record<string, unknown> | null) => {
  const cleaned = sanitizeLogValue(details && typeof details === 'object' ? details : {});
  return cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned)
    ? (cleaned as Record<string, unknown>)
    : {};
};

export const safeConsoleError = (label: string, err: unknown) => {
  console.error(label, sanitizeLogValue(err));
};
