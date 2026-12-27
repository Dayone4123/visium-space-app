
import { jsPDF } from 'jspdf';
import { CURRENT_DOCUMENT_VERSION } from './legalConfig';
// @ts-ignore — Vite asset import
import liberationSansRegularUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url';
// @ts-ignore — Vite asset import
import liberationSansBoldUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url';

export interface LegalUserData {
  name: string;
  surname: string;
  email: string;
}

// 1. Helper: Transliteration (Cyrillic -> Latin)
// Essential for PDF generation as standard fonts may not support Cyrillic
export const transliterate = (text: string): string => {
  if (!text) return "";
  const ru: Record<string, string> = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd',
    'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z', 'и': 'i',
    'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n',
    'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't',
    'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch',
    'ш': 'sh', 'щ': 'sch', 'ъ': '', 'ы': 'y', 'ь': '',
    'э': 'e', 'ю': 'yu', 'я': 'ya'
  };
  return text.toLowerCase().split('').map(char => ru[char] || char).join('').toUpperCase();
};

// 2. Helper: Get Moscow Date String (UTC+3)
export const getMoscowDateStr = (): string => {
  const now = new Date();
  // Используем Intl для получения точного московского времени
  const formatter = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value || '00';

  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')} МСК`;
};

export const getTechnicalAudit = () => ({
  user_agent: navigator.userAgent,
  platform: navigator.platform,
  language: navigator.language,
  screen_resolution: `${window.screen.width}x${window.screen.height}`,
  hardware_concurrency: (navigator as any).hardwareConcurrency || 'unknown',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
});

export const createPrimaryRecordJSON = (
  user: any,
  userData: LegalUserData,
  ip: string,
  pepId: string,
  docHashTerms: string,
  docHashPrivacy: string,
  mskDateStr: string,
  userRole?: string
) => {
  const timestamp = Date.now();

  const record = {
    legal_record: {
      document_type: "Журнал регистрации согласия",
      compliance_standard: "152-ФЗ (Российская Федерация)",
      signature_type: "Простая электронная подпись (ПЭП)",
      provider: "Пространство ВИЗИУМ"
    },
    pep_details: {
      pep_id: pepId,
      intent: "Регистрация и принятие пользовательского соглашения",
      method: "Подтверждение адреса электронной почты и фиксация согласия"
    },
    user_identity: {
      email: user.email,
      full_name: `${userData.name} ${userData.surname}`,
      role: userRole || "CLIENT",
      network_ip: ip
    },
    timing: {
      server_registration_msk: mskDateStr,
      unix_timestamp: timestamp,
      timezone: "UTC+3 (Москва)"
    },
    technical_audit: getTechnicalAudit(),
    legal_status: {
      agreements_accepted: true,
      terms_version: CURRENT_DOCUMENT_VERSION,
      privacy_version: CURRENT_DOCUMENT_VERSION,
      terms_hash: docHashTerms,
      privacy_hash: docHashPrivacy,
      terms_url: "https://vizium-space.ru/#/terms",
      privacy_url: "https://vizium-space.ru/#/privacy"
    },
    storage: {
      bucket: 'project-files',
      bucket_path: `${user.id}/legal/primary_record_${timestamp}.json`
    }
  };

  return {
    jsonString: JSON.stringify(record, null, 2),
    fileName: `primary_record_${timestamp}.json`
  };
};

export const createPDFBlob = async (
  docType: 'TERMS' | 'PRIVACY',
  userData: LegalUserData,
  ip: string,
  pepId: string,
  mskDateStr: string,
  sha256Hash?: string
) => {
  const doc = new jsPDF();

  const toBase64 = async (url: string): Promise<string> => {
    const resp = await fetch(url);
    const buf = await resp.arrayBuffer();
    const arr = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin);
  };

  try {
    const regularB64 = await toBase64(liberationSansRegularUrl);
    const boldB64 = await toBase64(liberationSansBoldUrl);
    doc.addFileToVFS('LiberationSans-Regular.ttf', regularB64);
    doc.addFont('LiberationSans-Regular.ttf', 'LiberationSans', 'normal');
    doc.addFileToVFS('LiberationSans-Bold.ttf', boldB64);
    doc.addFont('LiberationSans-Bold.ttf', 'LiberationSans', 'bold');
    doc.setFont('LiberationSans');
  } catch (err) {
    console.warn('Не удалось загрузить шрифт для сертификата:', err);
  }

  const fontName = doc.getFont().fontName === 'LiberationSans' ? 'LiberationSans' : 'helvetica';
  const fullName = `${userData.name} ${userData.surname}`.trim();
  const isTerms = docType === 'TERMS';
  const title = isTerms ? 'Пользовательское соглашение (публичная оферта)' : 'Политика обработки персональных данных';
  const url = isTerms ? 'https://vizium-space.ru/#/terms' : 'https://vizium-space.ru/#/privacy';
  const hash = sha256Hash || 'HASH_PENDING_SERVER';

  doc.setFont(fontName, 'bold');
  doc.setFontSize(16);
  doc.text('СЕРТИФИКАТ АКЦЕПТА', 20, 20);

  doc.setFontSize(10);
  doc.setFont(fontName, 'normal');
  doc.text('Реестр согласий сервиса «Пространство ВИЗИУМ»', 20, 26);
  doc.line(20, 28, 190, 28);

  let y = 40;
  doc.setFont(fontName, 'bold');
  doc.text('1. СВЕДЕНИЯ О ПОЛЬЗОВАТЕЛЕ', 20, y);
  doc.setFont(fontName, 'normal');
  y += 8; doc.text(`ФИО: ${fullName || '—'}`, 25, y);
  y += 6; doc.text(`Электронная почта: ${userData.email}`, 25, y);
  y += 6; doc.text(`Сетевой адрес (IP): ${ip}`, 25, y);
  y += 6; doc.text(`Дата и время: ${mskDateStr}`, 25, y);

  y += 14;
  doc.setFont(fontName, 'bold');
  doc.text('2. ПРИНЯТЫЙ ДОКУМЕНТ', 20, y);
  doc.setFont(fontName, 'normal');
  y += 8; doc.text(`Документ: ${title}`, 25, y);
  y += 6; doc.text(`Адрес: ${url}`, 25, y);
  y += 6;
  doc.text('Контрольная сумма (SHA-256):', 25, y);
  y += 5;
  doc.setFontSize(8);
  doc.text(hash, 25, y);
  doc.setFontSize(10);

  y += 14;
  doc.setFont(fontName, 'bold');
  doc.text('3. ПРОСТАЯ ЭЛЕКТРОННАЯ ПОДПИСЬ (ПЭП)', 20, y);
  doc.setFont(fontName, 'normal');
  y += 8; doc.text(`Идентификатор ПЭП: ${pepId}`, 25, y);

  const text3 = 'Настоящий сертификат подтверждает создание простой электронной подписи в соответствии с Федеральным законом № 63-ФЗ «Об электронной подписи». Подпись формируется путём подтверждения адреса электронной почты (одноразовый код) и явного согласия Пользователя.';
  const split3 = doc.splitTextToSize(text3, 170);
  y += 6; doc.text(split3, 25, y);
  y += (split3.length * 5);

  y += 10;
  doc.setFont(fontName, 'bold');
  doc.text('4. МЕСТО ХРАНЕНИЯ ДАННЫХ', 20, y);
  doc.setFont(fontName, 'normal');
  const text4 = 'В соответствии с Федеральным законом № 152-ФЗ «О персональных данных» первичная запись, обработка и хранение персональных данных осуществляются на серверах, расположенных на территории Российской Федерации.';
  const split4 = doc.splitTextToSize(text4, 170);
  y += 8; doc.text(split4, 25, y);
  y += (split4.length * 5);

  y += 10;
  doc.setFont(fontName, 'bold');
  doc.text('5. ПОДТВЕРЖДЕНИЕ', 20, y);
  doc.setFont(fontName, 'normal');
  const text5 = 'Контрольная сумма документа фиксирует неизменность принятой редакции. Журнал согласия хранится не менее 3 (трёх) лет.';
  const split5 = doc.splitTextToSize(text5, 170);
  y += 8; doc.text(split5, 25, y);

  return doc.output('blob');
};