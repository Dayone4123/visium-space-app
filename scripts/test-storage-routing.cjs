const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const calls = [];
const api = 'https://api.vizium-space.ru';
const mocks = {
  './supabase': { SUPABASE_URL: api, supabase: { storage: { from: bucket => ({
    createSignedUrl: async path => {
      calls.push({ bucket, path });
      return { data: { signedUrl: `${api}/signed` }, error: null };
    },
  }) } } },
  './storagePaths': { STORAGE_BUCKETS: { files: 'project-files', chat: 'chat-attachments', avatars: 'avatars', consents: 'consent-logs' } },
  './uploadMime': { shouldForceAttachment: () => false },
  './logSanitizer': { safeConsoleError: () => {} },
  './guestSupport': {},
};
const moduleExports = {};
const source = ts.transpileModule(fs.readFileSync('services/s3Service.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInNewContext(source, { exports: moduleExports, require: name => mocks[name], URL });
(async () => {
  const foreign = 'https://example.com/archive/image.jpg';
  assert.equal(await moduleExports.resolveReadableUrl(foreign), foreign);
  assert.equal(calls.length, 0, 'foreign https urls must not be signed in Supabase');
  await moduleExports.resolveReadableUrl(`${api}/storage/v1/object/public/project-files/user/photo.jpg`, 'user/photo.jpg');
  assert.equal(calls.at(-1).bucket, 'project-files');
  assert.equal(calls.at(-1).path, 'user/photo.jpg');
  await moduleExports.resolveReadableUrl(`${api}/storage/v1/object/public/avatars/user/photo.jpg`);
  assert.equal(calls.at(-1).bucket, 'avatars');
  assert.equal(calls.at(-1).path, 'user/photo.jpg');
  const legacy = 'https://wgvvcvakgzzybrlxiaow.supabase.co';
  assert.equal(await moduleExports.resolveReadableUrl(`${legacy}/storage/v1/object/public/project-files/user/cover%20old.jpg?token=old`), `${api}/signed`);
  assert.equal(calls.at(-1).bucket, 'project-files');
  assert.equal(calls.at(-1).path, 'user/cover old.jpg');
  const signCount = calls.length;
  const lookalike = `${legacy}.example.com/storage/v1/object/public/project-files/user/cover.jpg`;
  assert.equal(await moduleExports.resolveReadableUrl(lookalike), lookalike);
  assert.equal(calls.length, signCount, 'lookalike legacy host must not be remapped');
  assert.equal(await moduleExports.resolveReadableUrl(), '');
  const edge = fs.readFileSync('supabase/functions/consent-certificate/index.ts', 'utf8');
  const rebase = edge.slice(edge.indexOf('const publicUrl ='), edge.indexOf('return json({ url: publicUrl.toString()')); 
  const result = vm.runInNewContext(`${rebase}\npublicUrl.toString()`, {
    URL, Deno: { env: { get: () => undefined } }, signed: { signedUrl: 'http://api-gw:8000/storage/v1/object/sign/consent-logs/user/file.pdf?token=test&download=file.pdf' },
  });
  assert.equal(result, `${api}/storage/v1/object/sign/consent-logs/user/file.pdf?token=test&download=file.pdf`);
  console.log('PASS: foreign URL passthrough, Supabase paths, empty URL, certificate public origin and signature preservation');
})().catch(error => { console.error(error); process.exitCode = 1; });