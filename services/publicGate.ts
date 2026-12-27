export const COOKIE_CONSENT_KEY = 'vizium_cookie_consent';
export const COOKIE_CONSENT_VERSION = 2;

export type CookieConsentRecord = {
  version: typeof COOKIE_CONSENT_VERSION;
  necessary: true;
  at: string;
};

export function necessaryCookieRecord(at: string): CookieConsentRecord {
  return {
    version: COOKIE_CONSENT_VERSION,
    necessary: true,
    at,
  };
}

export function parseCookieConsentRaw(raw: string | null | undefined): CookieConsentRecord | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record.version !== COOKIE_CONSENT_VERSION || record.necessary !== true) return null;
  if (typeof record.at !== 'string' || record.at.length === 0) return null;
  if ('analytics' in record) return null;
  return necessaryCookieRecord(record.at);
}

export function analyticsPermissionFromCookie(_record: CookieConsentRecord | null): boolean {
  return false;
}

export function readCookieConsent(): CookieConsentRecord | null {
  try {
    return parseCookieConsentRaw(localStorage.getItem(COOKIE_CONSENT_KEY));
  } catch {
    return null;
  }
}

export function cookieRecordAllowsAuth(record: CookieConsentRecord | null): boolean {
  return record !== null;
}

export function projectIdsWithPendingDeletion(
  projectIds: readonly string[],
  pendingProjectIds: readonly string[] | null,
): string[] {
  if (!pendingProjectIds) return [];
  const pending = new Set(pendingProjectIds);
  return projectIds.filter((id) => pending.has(id));
}

export function clientIdsWithPendingDeletion(
  clientIds: readonly string[],
  pendingUserIds: readonly string[] | null,
): string[] {
  if (!pendingUserIds) return [];
  const pending = new Set(pendingUserIds);
  return clientIds.filter((id) => pending.has(id));
}
