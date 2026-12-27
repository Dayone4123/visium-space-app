// Focused recorder checks with a fake RPC: never contacts a backend.
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const assert = require('node:assert/strict');
const calls = [];
let fail = true;
const exportsObject = {};
const source = ts.transpileModule(fs.readFileSync('services/activityLogService.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
vm.runInNewContext(source, {
  exports: exportsObject, console: { warn() {} },
  require(name) {
    if (name === './supabase') return { supabase: { rpc: async (method, args) => {
      calls.push({ method, args }); return { error: fail ? new Error('synthetic network failure') : null };
    } } };
    if (name === './orgPermissions') return { isAdminActorRole: () => false };
    if (name === './logSanitizer') return { sanitizeLogDetails: x => x };
    return {};
  },
});
const flush = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  const open = exportsObject.logFileViewActivity;
  const file = { id: 'synthetic-file', displayedVersionId: 'v1' };
  open('project', 'client', file); open('project', 'client', file);
  await flush(); assert.equal(calls.length, 1, 'in-flight duplicate');
  fail = false; open('project', 'client', file);
  await flush(); assert.equal(calls.length, 2, 'failed call must allow retry');
  open('project', 'client', file); await flush(); assert.equal(calls.length, 2, 'successful duplicate');
  open('project', 'client', { ...file, displayedVersionId: 'v2' });
  await flush(); assert.equal(calls.length, 3, 'another content version');
  open('project', 'designer', file); await flush(); assert.equal(calls.length, 4, 'another actor');
  assert.equal(calls[0].method, 'record_file_open');
  assert.equal(calls[2].args.p_file_version_id, 'v2');
  console.log('PASS recorder: in-flight dedup, retry after failure, success debounce, distinct version and actor; mocked RPC only');
})().catch(error => { console.error(error); process.exitCode = 1; });
