const EXEC_EXT =
  /^(exe|dll|bat|cmd|com|scr|msi|ps1|js|mjs|cjs|vbs|wsf|jar|apk|sh|php|html?|xhtml|svgz?|wasm)$/i;

const DANGEROUS_MIME =
  /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/javascript|application\/javascript|application\/x-javascript|text\/xml|application\/xml)\b/i;

const startsWith = (head: Uint8Array, bytes: number[]) =>
  head.length >= bytes.length && bytes.every((b, i) => head[i] === b);

const asciiAt = (head: Uint8Array, start: number, text: string) => {
  if (head.length < start + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (head[start + i] !== text.charCodeAt(i)) return false;
  }
  return true;
};

export const fileBaseName = (name: string) =>
  (name.replace(/\\/g, '/').split('/').pop() || 'file').trim();

export const extensionChain = (name: string) => {
  const base = fileBaseName(name);
  const parts = base.split('.').filter(Boolean);
  if (parts.length < 2) return [] as string[];
  return parts.slice(1).map((p) => p.toLowerCase());
};

export const lastExtension = (name: string) => {
  const chain = extensionChain(name);
  return chain[chain.length - 1] || '';
};

export const hasExecutableExtension = (name: string) =>
  extensionChain(name).some((ext) => EXEC_EXT.test(ext));

/** Оставляет одно расширение: smeta.xlsx.exe → smeta.xlsx */
export const stripExecutableTails = (name: string) => {
  let base = fileBaseName(name);
  while (true) {
    const dot = base.lastIndexOf('.');
    if (dot <= 0) break;
    const ext = base.slice(dot + 1);
    if (!EXEC_EXT.test(ext)) break;
    base = base.slice(0, dot);
  }
  return base;
};

export const isOfficeFileName = (name: string) =>
  /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf)$/i.test(stripExecutableTails(name));

const INLINE_PREVIEW_EXT = /^(pdf|jpe?g|png|gif|webp|mp4|m4v|mov|webm|heic|heif)$/i;

export const shouldForceAttachment = (name: string) => {
  const ext = lastExtension(stripExecutableTails(name));
  if (!ext) return true;
  return !INLINE_PREVIEW_EXT.test(ext);
};

export const safeAttachmentName = (name: string) => {
  const cleaned = stripExecutableTails(fileBaseName(name)).replace(/["\\\r\n]/g, '_');
  return cleaned || 'file';
};

const looksLikeTextPayload = (head: Uint8Array) => {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(head).trimStart().toLowerCase();
  return (
    text.startsWith('<svg') ||
    text.startsWith('<!doctype html') ||
    text.startsWith('<html') ||
    (text.startsWith('<?xml') && (text.includes('<svg') || text.includes('<html') || text.includes('<script')))
  );
};

const isPdf = (head: Uint8Array) => asciiAt(head, 0, '%PDF');
const isJpeg = (head: Uint8Array) => startsWith(head, [0xff, 0xd8, 0xff]);
const isPng = (head: Uint8Array) => startsWith(head, [0x89, 0x50, 0x4e, 0x47]);
const isGif = (head: Uint8Array) => asciiAt(head, 0, 'GIF87a') || asciiAt(head, 0, 'GIF89a');
const isWebp = (head: Uint8Array) => asciiAt(head, 0, 'RIFF') && asciiAt(head, 8, 'WEBP');
const isZip = (head: Uint8Array) =>
  startsWith(head, [0x50, 0x4b, 0x03, 0x04]) ||
  startsWith(head, [0x50, 0x4b, 0x05, 0x06]) ||
  startsWith(head, [0x50, 0x4b, 0x07, 0x08]);
const isOle = (head: Uint8Array) => startsWith(head, [0xd0, 0xcf, 0x11, 0xe0]);
const isFtyp = (head: Uint8Array) => asciiAt(head, 4, 'ftyp');
const isWebm = (head: Uint8Array) => startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]);
const isMz = (head: Uint8Array) => startsWith(head, [0x4d, 0x5a]);
const isElf = (head: Uint8Array) => startsWith(head, [0x7f, 0x45, 0x4c, 0x46]);

const magicMatchesExt = (ext: string, head: Uint8Array): boolean => {
  switch (ext) {
    case 'pdf':
      return isPdf(head);
    case 'jpg':
    case 'jpeg':
      return isJpeg(head);
    case 'png':
      return isPng(head);
    case 'gif':
      return isGif(head);
    case 'webp':
      return isWebp(head);
    case 'docx':
    case 'xlsx':
    case 'pptx':
    case 'odt':
    case 'ods':
    case 'odp':
      return isZip(head);
    case 'doc':
    case 'xls':
    case 'ppt':
      return isOle(head) || isZip(head);
    case 'zip':
      return isZip(head);
    case 'mp4':
    case 'm4v':
    case 'mov':
    case 'heic':
    case 'heif':
      return isFtyp(head);
    case 'webm':
      return isWebm(head);
    default:
      return true;
  }
};

export const isDangerousUploadName = (name: string, mime?: string) => {
  const stripped = stripExecutableTails(name);
  if (hasExecutableExtension(stripped)) return true;
  if (mime && DANGEROUS_MIME.test(mime.toLowerCase())) return true;
  return false;
};

export const assertSafeUpload = async (file: Blob | File, fileName?: string) => {
  const original = (file instanceof File ? file.name : fileName) || 'file';
  const name = stripExecutableTails(original);
  if (isDangerousUploadName(name, (file as File).type)) {
    throw new Error('Этот тип файла нельзя загружать');
  }
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (isMz(head) || isElf(head) || looksLikeTextPayload(head)) {
    throw new Error('Этот тип файла нельзя загружать');
  }
  const ext = lastExtension(name);
  if (ext && !magicMatchesExt(ext, head)) {
    throw new Error('Содержимое файла не совпадает с расширением');
  }
};
