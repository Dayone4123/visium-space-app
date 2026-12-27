export const CURRENT_DOCUMENT_VERSION = 'v2.0_2026-10-03';
export const SITE_URL = 'https://vizium-space.ru';
export const CONSENT_BUCKET = 'consent-logs';
export const CONSENT_TYPES = {
  PRIVACY_POLICY: 'PRIVACY_POLICY', PERSONAL_DATA_CONSENT: 'PERSONAL_DATA_CONSENT',
  TERMS_OF_SERVICE: 'TERMS_OF_SERVICE', DATA_TRANSFER: 'DATA_TRANSFER',
  MARKETING_CONSENT: 'MARKETING_CONSENT', MARKETING: 'MARKETING',
} as const;
export type ConsentType = (typeof CONSENT_TYPES)[keyof typeof CONSENT_TYPES];
export const CONSENT_TYPE_LABELS: Record<ConsentType, string> = {
  PRIVACY_POLICY: 'Политика в отношении обработки персональных данных',
  PERSONAL_DATA_CONSENT: 'Согласие на обработку персональных данных',
  TERMS_OF_SERVICE: 'Пользовательское соглашение (публичная оферта)',
  DATA_TRANSFER: 'Согласие на передачу персональных данных участнику проекта',
  MARKETING_CONSENT: 'Согласие на рекламные и информационно-рекламные сообщения',
  MARKETING: 'Согласие на маркетинговые рассылки (историческое)',
};
export const CONSENT_TYPE_URLS: Record<ConsentType, string> = {
  PRIVACY_POLICY: `${SITE_URL}/#/privacy`,
  PERSONAL_DATA_CONSENT: `${SITE_URL}/#/personal-data-consent`,
  TERMS_OF_SERVICE: `${SITE_URL}/#/terms`,
  DATA_TRANSFER: `${SITE_URL}/#/data-transfer-consent`,
  MARKETING_CONSENT: `${SITE_URL}/#/marketing-consent`,
  MARKETING: `${SITE_URL}/#/marketing-consent`,
};
