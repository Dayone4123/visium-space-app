#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = [
  { key:'TERMS_OF_SERVICE', title:'Пользовательское соглашение (публичная оферта)', file:'components/legal/TermsPage.tsx', exportName:'TermsContent', url:'https://vizium-space.ru/#/terms', version:'CURRENT_TERMS_VERSION', date:'TERMS_EFFECTIVE_FROM' },
  { key:'PRIVACY_POLICY', title:'Политика в отношении обработки персональных данных', file:'components/legal/PrivacyPage.tsx', exportName:'PrivacyContent', url:'https://vizium-space.ru/#/privacy', version:'CURRENT_POLICY_VERSION', date:'POLICY_EFFECTIVE_FROM' },
  { key:'PERSONAL_DATA_CONSENT', title:'Согласие на обработку персональных данных', file:'components/legal/ConsentPages.tsx', exportName:'PersonalDataConsentContent', url:'https://vizium-space.ru/#/personal-data-consent', version:'CURRENT_PERSONAL_DATA_CONSENT_VERSION', date:'PERSONAL_DATA_CONSENT_EFFECTIVE_FROM' },
  { key:'DATA_TRANSFER', title:'Согласие на передачу персональных данных участнику проекта', file:'components/legal/ConsentPages.tsx', exportName:'DataTransferConsentContent', url:'https://vizium-space.ru/#/data-transfer-consent', version:'CURRENT_DATA_TRANSFER_VERSION', date:'DATA_TRANSFER_EFFECTIVE_FROM' },
  { key:'MARKETING_CONSENT', title:'Согласие на рекламные и информационно-рекламные сообщения', file:'components/legal/ConsentPages.tsx', exportName:'MarketingConsentContent', url:'https://vizium-space.ru/#/marketing-consent', version:'CURRENT_MARKETING_CONSENT_VERSION', date:'MARKETING_CONSENT_EFFECTIVE_FROM' },
];
const extractPlainText=(source, exportName)=>{
 const start=source.indexOf(`export const ${exportName}`); if(start===-1) throw new Error(`Не найден export ${exportName}`);
 const tail=source.slice(start); const next=tail.slice(1).search(/\nexport const /); const block=next<0?tail:tail.slice(0,next+1);
 return block.replace(/\{\/\*[\s\S]*?\*\/\}/g,' ').replace(/\{['"`]\s*['"`]\}/g,' ').replace(/\{[^{}]*\}/g,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&mdash;/g,'—').replace(/&laquo;/g,'«').replace(/&raquo;/g,'»').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
};
const sha256=v=>createHash('sha256').update(v,'utf8').digest('hex');
const source=readFileSync(resolve(ROOT,'services/legalConfig.ts'),'utf8');
const pick=name=>{const m=source.match(new RegExp(`${name}\\s*=\\s*'([^']+)'`));if(!m)throw new Error(`Не найдена константа ${name}`);return m[1];};
const docs=DOCS.map(doc=>{const body=extractPlainText(readFileSync(resolve(ROOT,doc.file),'utf8'),doc.exportName);return {...doc,version:pick(doc.version),effectiveFrom:pick(doc.date),body,sha256:sha256(body)}});
const renderTs=()=>`// СГЕНЕРИРОВАНО scripts/legal-fingerprint.mjs — не редактировать вручную.
export type LegalDocumentKey = ${DOCS.map(d=>`'${d.key}'`).join(' | ')};
export interface LegalFingerprint { key: LegalDocumentKey; title: string; url: string; version: string; effectiveFrom: string; sha256: string; }
export const LEGAL_FINGERPRINTS: Record<LegalDocumentKey, LegalFingerprint> = {
${docs.map(d=>`  ${d.key}: { key: '${d.key}', title: '${d.title}', url: '${d.url}', version: '${d.version}', effectiveFrom: '${d.effectiveFrom}', sha256: '${d.sha256}' },`).join('\n')}
};
`;
const q=v=>`'${String(v).replace(/'/g,"''")}'`;
const renderSql=()=>`-- СГЕНЕРИРОВАНО scripts/legal-fingerprint.mjs при деплое.
${docs.map(d=>`INSERT INTO public.legal_documents (doc_type, version, effective_from, sha256_hash, title, url, body_text) VALUES (${q(d.key)},${q(d.version)},${q(d.effectiveFrom)}::date,${q(d.sha256)},${q(d.title)},${q(d.url)},${q(d.body)}) ON CONFLICT (doc_type, version) DO NOTHING;`).join('\n')}
SELECT doc_type, version, effective_from, left(sha256_hash,12) AS sha_prefix FROM public.legal_documents ORDER BY doc_type,effective_from DESC;
`;
const mode=process.argv[2]||'--check';
if(mode==='--write'){writeFileSync(resolve(ROOT,'services/legalFingerprint.ts'),renderTs());console.log('legalFingerprint.ts обновлён');docs.forEach(d=>console.log(d.key,d.version,d.sha256));}
else if(mode==='--sql'){if(!process.argv[3])throw new Error('Укажите путь');writeFileSync(resolve(ROOT,process.argv[3]),renderSql());}
else {const current=readFileSync(resolve(ROOT,'services/legalFingerprint.ts'),'utf8');if(current.replace(/\r\n/g,'\n')!==renderTs().replace(/\r\n/g,'\n')){console.error('Отпечатки не совпадают');process.exit(1)}console.log('Отпечаток документов совпадает');}
