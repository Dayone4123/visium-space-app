#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { validateFileContent, validateFileHead } from '../supabase/functions/_shared/fileContentValidation.mjs';

const fail = (message) => { throw new Error(`file-content-validation-selftest: ${message}`); };
const bytes = (...values) => new Uint8Array(values);
const zip = (names) => {
  const local = [];
  const central = [];
  let offset = 0;
  for (const value of names) {
    const name = Buffer.from(value);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(name.length, 26);
    local.push(header, name);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(name.length, 28); directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += header.length + name.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(names.length, 8); end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, centralBytes, end]));
};
const ascii = (value) => new TextEncoder().encode(value);
const checks = [
  ['pdf', validateFileHead('plan.pdf', ascii('%PDF-1.7')).ok],
  ['png', validateFileHead('render.png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a)).ok],
  ['html disguised as jpg', !validateFileHead('render.jpg', ascii('<!doctype html><script>')).ok],
  ['svg disguised as txt', !validateFileHead('notes.txt', ascii('<svg onload=alert(1)>')).ok],
  ['executable signature', !validateFileHead('notes.txt', bytes(0x4d, 0x5a, 0x90, 0x00)).ok],
  ['double extension', !validateFileHead('plan.pdf.exe', ascii('%PDF-1.7')).ok],
  ['mismatch', !validateFileHead('plan.pdf', bytes(0x89, 0x50, 0x4e, 0x47)).ok],
  ['valid docx structure', validateFileContent('plan.docx', zip(['[Content_Types].xml', '_rels/.rels', 'word/document.xml'])).ok],
  ['zip is not automatically docx', !validateFileContent('plan.docx', zip(['random.bin'])).ok],
  ['active zip entry', !validateFileContent('archive.zip', zip(['preview.html'])).ok],
  ['active MIME', !validateFileContent('drawing.bin', bytes(1, 2, 3), 'text/html; charset=utf-8').ok],
  ['active content after first 4096 bytes', !validateFileContent(
    'drawing.bin',
    new Uint8Array(Buffer.concat([Buffer.alloc(5000, 0x20), Buffer.from('<script>alert(1)</script>')])),
    'application/octet-stream',
  ).ok],
];
for (const [label, ok] of checks) if (!ok) fail(label);

const edge = readFileSync(new URL('../supabase/functions/file-hash-tip/index.ts', import.meta.url), 'utf8');
for (const expected of ['content_sha256', 'content_validation_status', 'storage_path']) {
  if (!edge.includes(expected)) fail(`edge missing ${expected}`);
}
const validator = readFileSync(new URL('../supabase/functions/validate-storage-object/index.ts', import.meta.url), 'utf8');
for (const expected of ['validateFileContent', 'SHA-256', 'FORMAT_VERIFIED', 'antivirus_scanned: false']) {
  if (!validator.includes(expected)) fail(`validator missing ${expected}`);
}
const migration = readFileSync(new URL('../supabase/migrations/20261006100000_file_content_validation.sql', import.meta.url), 'utf8');
for (const expected of ['AS RESTRICTIVE', 'files_protect_validation_fields', "content_validation_status = 'PENDING'"]) {
  if (!migration.includes(expected)) fail(`migration missing ${expected}`);
}
console.log('file-content-validation-selftest OK');
