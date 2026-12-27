import assert from 'node:assert/strict';
import {
  analyticsPermissionFromCookie,
  clientIdsWithPendingDeletion,
  cookieRecordAllowsAuth,
  necessaryCookieRecord,
  parseCookieConsentRaw,
} from '../services/publicGate.ts';

const saved = necessaryCookieRecord('2026-09-24T00:00:00.000Z');
const savedRaw = JSON.stringify(saved);

assert.deepEqual(saved, { version: 2, necessary: true, at: '2026-09-24T00:00:00.000Z' });
assert.equal(savedRaw.includes('analytics'), false);
assert.equal(cookieRecordAllowsAuth(parseCookieConsentRaw(savedRaw)), true);
assert.equal(analyticsPermissionFromCookie(parseCookieConsentRaw(savedRaw)), false);

const stale = (analytics: boolean) => JSON.stringify({
  version: 1,
  necessary: true,
  analytics,
  at: '2026-01-01T00:00:00.000Z',
});
assert.equal(parseCookieConsentRaw(stale(true)), null);
assert.equal(cookieRecordAllowsAuth(parseCookieConsentRaw(stale(true))), false);
assert.equal(analyticsPermissionFromCookie(parseCookieConsentRaw(stale(true))), false);
assert.equal(parseCookieConsentRaw(stale(false)), null);
assert.equal(cookieRecordAllowsAuth(parseCookieConsentRaw(stale(false))), false);

assert.equal(parseCookieConsentRaw('{'), null);
assert.equal(parseCookieConsentRaw('null'), null);
assert.equal(parseCookieConsentRaw('[]'), null);
assert.equal(parseCookieConsentRaw('"saved"'), null);
assert.equal(parseCookieConsentRaw('42'), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ necessary: true, at: 't' })), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ version: 3, necessary: true, at: 't' })), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ version: '2', necessary: true, at: 't' })), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ version: 2, necessary: 'true', at: 't' })), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ version: 2, necessary: 1, at: 't' })), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ version: 2, necessary: true, at: 1710000000000 })), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ version: 2, necessary: true, analytics: true, at: 't' })), null);
assert.equal(parseCookieConsentRaw(JSON.stringify({ version: 2, necessary: true, analytics: false, at: 't' })), null);
assert.equal(cookieRecordAllowsAuth(null), false);
assert.equal(analyticsPermissionFromCookie(null), false);

const clients = ['client-a', 'client-b'];
assert.deepEqual(clientIdsWithPendingDeletion(clients, null), []);
assert.deepEqual(clientIdsWithPendingDeletion(clients, []), []);
assert.deepEqual(clientIdsWithPendingDeletion(clients, ['client-b', 'someone-else']), ['client-b']);

console.log('public-gate-selftest OK');
