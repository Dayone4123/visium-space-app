/** Редакции юридических документов. Дублируется в supabase/functions/_shared/legalConfig.ts. */
export const CURRENT_POLICY_VERSION = 'v2.0_2026-10-03';
export const CURRENT_TERMS_VERSION = 'v1.7_2026-10-03';
export const CURRENT_PERSONAL_DATA_CONSENT_VERSION = 'v1.5_2026-10-03';
export const CURRENT_DATA_TRANSFER_VERSION = 'v1.0_2026-09-11';
export const CURRENT_MARKETING_CONSENT_VERSION = 'v1.1_2026-10-03';
export const CURRENT_DOCUMENT_VERSION = CURRENT_POLICY_VERSION;
// The 2026-10-03 editions only replace the public contact mailbox.
// Existing acceptances of the immediately preceding editions remain valid.
export const RECONSENT_COMPATIBLE_PERSONAL_DATA_VERSIONS: readonly string[] = [
  CURRENT_PERSONAL_DATA_CONSENT_VERSION,
  'v1.4_2026-10-02',
];
export const RECONSENT_COMPATIBLE_TERMS_VERSIONS: readonly string[] = [
  CURRENT_TERMS_VERSION,
  'v1.6_2026-10-02',
];
export const POLICY_EFFECTIVE_FROM = '2026-10-03';
export const TERMS_EFFECTIVE_FROM = '2026-10-03';
export const PERSONAL_DATA_CONSENT_EFFECTIVE_FROM = '2026-10-03';
export const DATA_TRANSFER_EFFECTIVE_FROM = '2026-09-11';
export const MARKETING_CONSENT_EFFECTIVE_FROM = '2026-10-03';
export const formatLegalDate = (iso: string): string => { const [year, month, day] = iso.split('-'); return `${day}.${month}.${year}`; };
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
export const CONSENT_BUCKET = 'consent-logs';
