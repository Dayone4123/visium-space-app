// СГЕНЕРИРОВАНО scripts/legal-fingerprint.mjs — не редактировать вручную.
export type LegalDocumentKey = 'TERMS_OF_SERVICE' | 'PRIVACY_POLICY' | 'PERSONAL_DATA_CONSENT' | 'DATA_TRANSFER' | 'MARKETING_CONSENT';
export interface LegalFingerprint { key: LegalDocumentKey; title: string; url: string; version: string; effectiveFrom: string; sha256: string; }
export const LEGAL_FINGERPRINTS: Record<LegalDocumentKey, LegalFingerprint> = {
  TERMS_OF_SERVICE: { key: 'TERMS_OF_SERVICE', title: 'Пользовательское соглашение (публичная оферта)', url: 'https://vizium-space.ru/#/terms', version: 'v1.7_2026-10-03', effectiveFrom: '2026-10-03', sha256: 'd7b3b415d6d250a1114712f92cdfd6e3f19009a4985ecc60b55d48a4e7b3386b' },
  PRIVACY_POLICY: { key: 'PRIVACY_POLICY', title: 'Политика в отношении обработки персональных данных', url: 'https://vizium-space.ru/#/privacy', version: 'v2.0_2026-10-03', effectiveFrom: '2026-10-03', sha256: '6edf25c0c1f737a1cb2da0b83e392ee48da1bcf70cdca98e53b4240d58f9cc46' },
  PERSONAL_DATA_CONSENT: { key: 'PERSONAL_DATA_CONSENT', title: 'Согласие на обработку персональных данных', url: 'https://vizium-space.ru/#/personal-data-consent', version: 'v1.5_2026-10-03', effectiveFrom: '2026-10-03', sha256: 'bc4a951edb7c1fce8bf0c443192f9ccf24ff1b9c042b8f86cb954f13843218ca' },
  DATA_TRANSFER: { key: 'DATA_TRANSFER', title: 'Согласие на передачу персональных данных участнику проекта', url: 'https://vizium-space.ru/#/data-transfer-consent', version: 'v1.0_2026-09-11', effectiveFrom: '2026-09-11', sha256: 'a211387da82cb6cc41787af7b3a7b72ab7a5024ff0d9e9fda686055acb172dfb' },
  MARKETING_CONSENT: { key: 'MARKETING_CONSENT', title: 'Согласие на рекламные и информационно-рекламные сообщения', url: 'https://vizium-space.ru/#/marketing-consent', version: 'v1.1_2026-10-03', effectiveFrom: '2026-10-03', sha256: '8db4a9e1a91bdb03d5a8020abde88c4d0dca56fca2505423b649e0730c45add7' },
};
