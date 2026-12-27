// No backend/network. Focused event recorder and CSV escaping checks.
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript'), assert = require('node:assert/strict');
const calls = []; let fail = true;
const mocks = {
  './supabase': { supabase: { rpc: async (method, args) => { calls.push({ method, args }); return { error: fail ? new Error('synthetic') : null }; } } },
  '../types': { UserRole: { CLIENT: 'CLIENT', DESIGNER: 'DESIGNER' }, TabId: { ACTIVITY_LOG: 'ACTIVITY_LOG' } },
  '../constants': { TABS: [{ id: 'LAYOUTS', label: 'Планировка' }] },
};
function load(path) {
  const output = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports: output, console: { warn() {} }, require: name => {
      if (name === './activityLogLabels') return load('services/activityLogLabels.ts');
      if (mocks[name]) return mocks[name]; throw Error('Unexpected import '+name);
    },
  });
  return output;
}
const flush = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  const api = load('services/clientActivityService.ts');
  const user = { id: 'synthetic-client', role: 'CLIENT' }, file = { id: 'file', displayedVersionId: 'v1' };
  await api.recordClientMaterialEvent({ ...user, role: 'DESIGNER' }, file, 'PDF_PAGE_SHOWN', 1, 2);
  assert.equal(calls.length, 0);
  await api.recordClientMaterialEvent(user, file, 'PDF_PAGE_SHOWN', 1, 2);
  fail = false;
  await api.recordClientMaterialEvent(user, file, 'PDF_PAGE_SHOWN', 1, 2);
  await api.recordClientMaterialEvent(user, file, 'PDF_PAGE_SHOWN', 1, 2);
  assert.equal(calls.length, 2, 'failed observation can retry, successful duplicate suppressed');
  await api.recordClientMaterialEvent(user, file, 'PDF_PAGE_SHOWN', 2, 2);
  assert.equal(calls.length, 3, 'different page');
  await api.recordClientMaterialEvent(user, { ...file, displayedVersionId: 'v2' }, 'PDF_PAGE_SHOWN', 1, 2);
  assert.equal(calls.length, 4, 'different version');
  fail = true; await assert.rejects(api.recordClientMaterialEvent(user, file, 'FILE_ACKNOWLEDGED'));
  fail = false; assert.equal(await api.recordClientMaterialEvent(user, file, 'FILE_ACKNOWLEDGED'), true);
  api.recordClientSectionOpen(user, 'project', 'LAYOUTS'); await flush();
  const count = calls.length;
  api.recordClientSectionOpen(user, 'project', 'LAYOUTS'); await flush(); assert.equal(calls.length, count);
  const csv = load('services/activityLogExport.ts').buildActivityLogCsv([{
    id: 'event', createdAt: '2026-10-21T12:34:56Z', userId: 'user', actor: { name: '=HYPERLINK("bad")' },
    action: 'PDF_PAGE_SHOWN', entityType: 'FILE', entityId: 'file', details: { name: 'PDF', contentVersionId: 'v1', contentSequenceNo: 2, tabId: 'LAYOUTS', page: 2, totalPages: 5, evidence_kind: 'viewer_signal' },
  }]);
  assert.ok(csv.startsWith('\uFEFF')); assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes('2026-10-21T12:34:56Z')); assert.ok(csv.includes('Страница 2 из 5'));
  assert.ok(csv.includes('не подтверждение прочтения'));

  const cursors = [];
  const rows = Array.from({ length: 1000 }, (_, i) => ({ id: 'event-'+i, project_id: 'project', user_id: 'actor', action: 'VIEW_FILE', entity_type: 'FILE', entity_id: 'file', created_at: '2026-10-21T12:34:56+00:00', details: { server_event_version: 1, actorName: 'Имя на момент события' }, actor: { id: 'actor', name: 'Изменённое имя', role: 'CLIENT' } }));
  let batch = 0;
  mocks['./supabase'].supabase.from = () => {
    const query = { select() {return query;}, eq() {return query;}, or(value) {cursors.push(value);return query;}, order() {return query;}, limit(n) { assert.equal(n,1000);return Promise.resolve({ data: batch++ ? [rows[0]] : rows, error: null });} };
    return query;
  };
  mocks['./orgPermissions'] = { isAdminActorRole: () => false };
  mocks['./logSanitizer'] = { sanitizeLogDetails: x => x };
  const journal = load('services/activityLogService.ts');
  const first = await journal.fetchProjectActivityLogs('project');
  const second = await journal.fetchProjectActivityLogs('project', first[first.length-1]);
  assert.equal(first.length+second.length,1001);
  assert.equal(first[0].actor.name,'Имя на момент события');
  assert.ok(cursors[1].includes('created_at.lt.2026-10-21T12:34:56+00:00'));
  assert.ok(cursors[1].includes('id.lt.event-999'));
  console.log('PASS client observations: role gate, retry, dedup, page/version separation, awaited acknowledgement error/success, section dedup; CSV BOM, formula escaping, UTC/version/page and qualification; mocks only');
})().catch(error => { console.error(error); process.exitCode = 1; });
