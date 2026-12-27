const EXEC_EXT = /^(exe|dll|bat|cmd|com|scr|msi|ps1|js|mjs|cjs|vbs|wsf|jar|apk|sh|php|html?|xhtml|svgz?|wasm)$/i;
const ACTIVE_MIME = /^(?:text\/(?:html|javascript|xml)|application\/(?:javascript|x-javascript|xhtml\+xml|xml)|image\/svg\+xml)(?:;|$)/i;

const startsWith = (head, bytes) => head.length >= bytes.length && bytes.every((value, index) => head[index] === value);
const asciiAt = (head, offset, text) => {
  if (head.length < offset + text.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (head[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
};
const extensionChain = (name) => {
  const base = String(name || '').replace(/\\/g, '/').split('/').pop() || '';
  const parts = base.split('.').filter(Boolean);
  return parts.length < 2 ? [] : parts.slice(1).map((part) => part.toLowerCase());
};
const textPrefix = (head) => new TextDecoder('utf-8', { fatal: false }).decode(head).trimStart().toLowerCase();
const looksActive = (head) => {
  const text = textPrefix(head);
  return text.startsWith('<svg') || text.startsWith('<!doctype html') || text.startsWith('<html') ||
    (text.startsWith('<?xml') && (text.includes('<svg') || text.includes('<html') || text.includes('<script')));
};
const containsAsciiFold = (bytes, pattern) => {
  const target = new TextEncoder().encode(pattern.toLowerCase());
  outer: for (let offset = 0; offset <= bytes.length - target.length; offset += 1) {
    for (let index = 0; index < target.length; index += 1) {
      const value = bytes[offset + index];
      const folded = value >= 0x41 && value <= 0x5a ? value + 0x20 : value;
      if (folded !== target[index]) continue outer;
    }
    return true;
  }
  return false;
};
const containsActiveMarkup = (bytes) => [
  '<!doctype html', '<html', '<script', '<svg', 'javascript:', 'vbscript:',
].some((pattern) => containsAsciiFold(bytes, pattern));
const isZip = (head) => startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06]) || startsWith(head, [0x50, 0x4b, 0x07, 0x08]);
const isOle = (head) => startsWith(head, [0xd0, 0xcf, 0x11, 0xe0]);
const ZIP_CONTAINER_EXT = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'zip']);
const ZIP_REQUIRED = {
  docx: ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'],
  xlsx: ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml'],
  pptx: ['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml'],
  odt: ['mimetype', 'content.xml', 'META-INF/manifest.xml'],
  ods: ['mimetype', 'content.xml', 'META-INF/manifest.xml'],
  odp: ['mimetype', 'content.xml', 'META-INF/manifest.xml'],
};
const readU16 = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
const readU32 = (bytes, offset) => (
  bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)
) >>> 0;
const zipEntryNames = (bytes) => {
  const names = new Set();
  // EOCD is within the final 65,557 bytes for a non-ZIP64 archive. Reading the
  // declared central directory avoids scanning every byte of an 80 MB upload.
  let eocd = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65557); index -= 1) {
    if (readU32(bytes, index) === 0x06054b50) { eocd = index; break; }
  }
  if (eocd < 0) return { ok: false, code: 'invalid_zip' };
  const entryCount = readU16(bytes, eocd + 10);
  const centralSize = readU32(bytes, eocd + 12);
  const centralOffset = readU32(bytes, eocd + 16);
  if (entryCount > 10000 || centralOffset + centralSize > eocd || centralOffset + 46 > bytes.length) {
    return { ok: false, code: 'invalid_zip' };
  }
  let index = centralOffset;
  for (let entry = 0; entry < entryCount; entry += 1) {
    if (index + 46 > bytes.length || readU32(bytes, index) !== 0x02014b50) return { ok: false, code: 'invalid_zip' };
    const flags = readU16(bytes, index + 8);
    if ((flags & 0x1) !== 0) return { ok: false, code: 'encrypted_zip' };
    const nameLength = readU16(bytes, index + 28);
    const extraLength = readU16(bytes, index + 30);
    const commentLength = readU16(bytes, index + 32);
    const nameStart = index + 46;
    if (nameStart + nameLength + extraLength + commentLength > bytes.length) return { ok: false, code: 'invalid_zip' };
    const name = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(nameStart, nameStart + nameLength));
    if (!name || name.includes('..') || name.startsWith('/') || name.includes('\\')) return { ok: false, code: 'unsafe_zip_path' };
    if (extensionChain(name).some((extension) => EXEC_EXT.test(extension))) return { ok: false, code: 'active_zip_entry' };
    names.add(name);
    index = nameStart + nameLength + extraLength + commentLength;
  }
  return names.size === entryCount && index === centralOffset + centralSize
    ? { ok: true, names }
    : { ok: false, code: 'invalid_zip' };
};
const expectedMagic = (extension, head) => {
  switch (extension) {
    case 'pdf': return asciiAt(head, 0, '%PDF');
    case 'jpg':
    case 'jpeg': return startsWith(head, [0xff, 0xd8, 0xff]);
    case 'png': return startsWith(head, [0x89, 0x50, 0x4e, 0x47]);
    case 'gif': return asciiAt(head, 0, 'GIF87a') || asciiAt(head, 0, 'GIF89a');
    case 'webp': return asciiAt(head, 0, 'RIFF') && asciiAt(head, 8, 'WEBP');
    case 'docx':
    case 'xlsx':
    case 'pptx':
    case 'odt':
    case 'ods':
    case 'odp':
    case 'zip': return isZip(head);
    case 'doc':
    case 'xls':
    case 'ppt': return isOle(head);
    case 'mp4':
    case 'm4v':
    case 'mov':
    case 'heic':
    case 'heif': return asciiAt(head, 4, 'ftyp');
    case 'webm': return startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]);
    default: return null;
  }
};

export const validateFileHead = (name, bytes) => {
  const head = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const chain = extensionChain(name);
  if (!head.length) return { ok: false, code: 'empty_file' };
  if (chain.some((extension) => EXEC_EXT.test(extension))) return { ok: false, code: 'dangerous_extension' };
  if (startsWith(head, [0x4d, 0x5a]) || startsWith(head, [0x7f, 0x45, 0x4c, 0x46])) {
    return { ok: false, code: 'executable_signature' };
  }
  if (looksActive(head)) return { ok: false, code: 'active_text_content' };
  const extension = chain[chain.length - 1] || '';
  const match = expectedMagic(extension, head);
  if (match === false) return { ok: false, code: 'signature_mismatch' };
  return { ok: true, code: match === true ? 'signature_match' : 'safe_unrecognized_format' };
};

export const validateFileContent = (name, bytes, declaredMime = '') => {
  const content = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (ACTIVE_MIME.test(String(declaredMime || '').trim())) return { ok: false, code: 'active_mime_type' };
  const headResult = validateFileHead(name, content.slice(0, 4096));
  if (!headResult.ok) return headResult;
  const chain = extensionChain(name);
  const extension = chain[chain.length - 1] || '';
  if (!ZIP_CONTAINER_EXT.has(extension)) {
    if (headResult.code === 'safe_unrecognized_format' && containsActiveMarkup(content)) {
      return { ok: false, code: 'active_text_content' };
    }
    return headResult;
  }
  const parsed = zipEntryNames(content);
  if (!parsed.ok) return parsed;
  const required = ZIP_REQUIRED[extension] || [];
  if (required.some((entry) => !parsed.names.has(entry))) {
    return { ok: false, code: 'invalid_office_container' };
  }
  return { ok: true, code: extension === 'zip' ? 'zip_structure_match' : 'office_structure_match' };
};
