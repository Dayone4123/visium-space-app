/**
 * Auth persistence regressions. No live Auth, OTP, SMTP or Telegram calls.
 * Failure output uses hashes, never token text.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import {
  SIGN_OUT_SCOPE,
  TAB_ONLY_AUTH_MESSAGE,
  authGateDecision,
  clearBrowserAuthTokens,
  createAuthStorage,
  discardAuthStorageKey,
  shouldShowAuthScreen,
  supabaseAuthStorageKey,
} from '../services/authStorageCore.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const ACCESS = 'access-secret-alpha';
const REFRESH = 'refresh-secret-alpha';
const NEXT_ACCESS = 'access-secret-bravo';
const NEXT_REFRESH = 'refresh-secret-bravo';
const SECRETS = [ACCESS, REFRESH, NEXT_ACCESS, NEXT_REFRESH];

const hits = [];
for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
  console[method] = (...args) => {
    const text = args.map((arg) => {
      if (typeof arg === 'string') return arg;
      if (arg instanceof Error) return `${arg.name} ${arg.message}`;
      return '';
    }).join('\n');
    if (SECRETS.some((secret) => text.includes(secret))) hits.push(method);
  };
}

const fail = (message) => {
  console.error = (...args) => {
    process.stderr.write(`${args.filter((arg) => typeof arg === 'string').join(' ')}\n`);
  };
  console.error(`FAIL ${message}`);
  process.exit(1);
};

const digest = (value) => createHash('sha256').update(String(value)).digest('hex').slice(0, 16);
const jwt = (exp) => {
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'none', typ: 'JWT' })}.${enc({
    exp,
    sub: 'user-1',
    role: 'authenticated',
    aud: 'authenticated',
  })}.x`;
};

const memory = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
    snapshot: () => data,
  };
};

const denied = {
  getItem() { throw new Error('storage denied'); },
  setItem() { throw new Error('storage denied'); },
  removeItem() { throw new Error('storage denied'); },
};

const userRecord = {
  id: 'user-1',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'person@example.test',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00.000Z',
};

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

const trace = { refresh: 0, bodyKind: '' };

function fetchMock(mode) {
  return async (input, init = {}) => {
    const url = String(input);
    const method = init.method || 'GET';
    if (url.includes('/token') && url.includes('grant_type=refresh_token')) {
      trace.refresh += 1;
      trace.bodyKind = init.body == null ? 'empty' : typeof init.body;
      if (mode === 'deleted') {
        return json({ error: 'invalid_grant', error_description: 'user not found' }, 400);
      }
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : (init.body || {});
      if (digest(body.refresh_token) !== digest(REFRESH)) return json({ error: 'invalid_grant' }, 400);
      return json({
        access_token: NEXT_ACCESS,
        refresh_token: NEXT_REFRESH,
        expires_in: 900,
        token_type: 'bearer',
        user: userRecord,
      });
    }
    if (method === 'GET' && url.includes('/user')) return json(userRecord);
    if (url.includes('/logout')) return new Response(null, { status: 204 });
    return json({ error: 'not found' }, 404);
  };
}

function openClient(storage, mode = 'ok') {
  return createClient('http://127.0.0.1:9', 'public-anon-test-key', {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage,
      flowType: 'pkce',
    },
    global: { fetch: fetchMock(mode) },
  });
}

globalThis.window = {
  addEventListener() {},
  removeEventListener() {},
  location: {
    href: 'http://127.0.0.1:9/',
    hash: '',
    search: '',
    assign() {},
  },
};
globalThis.document = { visibilityState: 'hidden' };

const storageKey = supabaseAuthStorageKey('http://127.0.0.1:9');
assert.equal(storageKey, 'sb-127-auth-token');
assert.equal(SIGN_OUT_SCOPE, 'global');
assert.equal(shouldShowAuthScreen(false, false), false);
assert.equal(shouldShowAuthScreen(false, true), false);
assert.equal(shouldShowAuthScreen(true, false), true);
assert.equal(shouldShowAuthScreen(true, true), false);
assert.equal(authGateDecision({
  event: 'INITIAL_SESSION',
  userId: 'user-1',
  lastProcessedUserId: 'user-1',
  profileReadyUserId: null,
}), 'wait-for-profile');
assert.equal(authGateDecision({
  event: 'INITIAL_SESSION',
  userId: null,
  lastProcessedUserId: null,
  profileReadyUserId: null,
}), 'ready');
assert.equal(authGateDecision({
  event: 'SIGNED_OUT',
  userId: null,
  lastProcessedUserId: 'user-1',
  profileReadyUserId: 'user-1',
}), 'sign-out');
assert.equal(TAB_ONLY_AUTH_MESSAGE.includes('только до закрытия вкладки'), true);

const future = Math.floor(Date.now() / 1000) + 3600;
const access = jwt(future);
SECRETS.push(access);

const persisted = memory();
const signedIn = openClient(persisted);
await signedIn.auth.initialize();
const setResult = await signedIn.auth.setSession({ access_token: access, refresh_token: REFRESH });
if (setResult.error) fail(`setSession failed with status ${setResult.error.status || 'unknown'}`);
const stored = persisted.getItem(storageKey);
if (!stored) fail('login did not write the persistent storage key');
const storedSession = JSON.parse(stored);
assert.equal(digest(storedSession.refresh_token), digest(REFRESH));
assert.equal(storedSession.user.id, 'user-1');
signedIn.auth.stopAutoRefresh();

const reopened = openClient(persisted);
await reopened.auth.initialize();
const restored = await reopened.auth.getSession();
if (!restored.data.session) fail('new client did not restore the session');
assert.equal(restored.data.session.user.id, 'user-1');
assert.equal(digest(restored.data.session.refresh_token), digest(REFRESH));
reopened.auth.stopAutoRefresh();

const expiredStore = memory();
expiredStore.setItem(storageKey, JSON.stringify({
  access_token: access,
  refresh_token: REFRESH,
  expires_at: Math.floor(Date.now() / 1000) - 60,
  expires_in: 900,
  token_type: 'bearer',
  user: userRecord,
}));
const refreshed = openClient(expiredStore, 'refresh');
await refreshed.auth.initialize();
const afterRefresh = JSON.parse(expiredStore.getItem(storageKey) || 'null');
if (!afterRefresh) fail('expired access token removed the session instead of refreshing');
if (trace.refresh !== 1) fail(`refresh calls ${trace.refresh} body ${trace.bodyKind}`);
assert.equal(digest(afterRefresh.refresh_token), digest(NEXT_REFRESH));
assert.equal(digest(afterRefresh.access_token), digest(NEXT_ACCESS));
refreshed.auth.stopAutoRefresh();

const broken = memory();
broken.setItem(storageKey, '{"access_token":1}');
const brokenClient = openClient(broken);
await brokenClient.auth.initialize();
assert.equal(broken.getItem(storageKey), null);
const brokenSession = await brokenClient.auth.getSession();
assert.equal(brokenSession.data.session, null);
brokenClient.auth.stopAutoRefresh();

const tabStore = memory();
const blockedLocal = createAuthStorage({ local: denied, session: tabStore, storageKey });
assert.equal(blockedLocal.persistence, 'tab');
blockedLocal.storage.setItem(storageKey, 'tab-session');
assert.equal(tabStore.getItem(storageKey), 'tab-session');
const orphan = memory();
const fullyBlocked = createAuthStorage({ local: denied, session: denied, storageKey });
assert.equal(fullyBlocked.persistence, 'tab');
assert.doesNotThrow(() => fullyBlocked.storage.setItem(storageKey, 'must-not-spill'));
assert.equal(fullyBlocked.storage.getItem(storageKey), null);
assert.equal(orphan.getItem(storageKey), null);

const localData = new Map();
localData.set(storageKey, 'old-local-session');
localData.set(`${storageKey}-code-verifier`, 'local-verifier');
const refusingLocal = {
  getItem(key) { return localData.has(key) ? localData.get(key) : null; },
  setItem() { throw new Error('local write denied'); },
  removeItem(key) { localData.delete(key); },
};
const tabOnly = memory();
tabOnly.setItem('unrelated', 'keep');
const fallback = createAuthStorage({ local: refusingLocal, session: tabOnly, storageKey });
assert.equal(fallback.persistence, 'tab');
assert.equal(localData.has(storageKey), false);
assert.equal(localData.has(`${storageKey}-code-verifier`), false);
assert.equal(tabOnly.getItem(storageKey), null);
fallback.storage.setItem(storageKey, 'tab-only');
assert.equal(tabOnly.getItem(storageKey), 'tab-only');
assert.equal(localData.has(storageKey), false);

let locked = false;
const flakyData = new Map();
const flakyLocal = {
  getItem(key) {
    if (locked) throw new Error('local get denied');
    return flakyData.has(key) ? flakyData.get(key) : null;
  },
  setItem(key, value) {
    if (locked) throw new Error('local set denied');
    flakyData.set(key, value);
  },
  removeItem(key) {
    if (locked) throw new Error('local remove denied');
    flakyData.delete(key);
  },
};
const otherTab = memory();
const persistent = createAuthStorage({ local: flakyLocal, session: otherTab, storageKey });
assert.equal(persistent.persistence, 'local');
locked = true;
assert.doesNotThrow(() => persistent.storage.getItem(storageKey));
assert.doesNotThrow(() => persistent.storage.setItem(storageKey, 'not-written'));
assert.doesNotThrow(() => persistent.storage.removeItem(storageKey));
assert.equal(persistent.storage.getItem(storageKey), null);
assert.equal(otherTab.getItem(storageKey), null);
assert.equal(flakyData.has(storageKey), false);

const localKept = memory();
const sessionDropped = memory();
localKept.setItem(storageKey, 'persistent-session');
sessionDropped.setItem(storageKey, 'tab-session');
sessionDropped.setItem(`${storageKey}-code-verifier`, 'verifier');
const chosen = createAuthStorage({ local: localKept, session: sessionDropped, storageKey });
assert.equal(chosen.persistence, 'local');
assert.equal(localKept.getItem(storageKey), 'persistent-session');
assert.equal(sessionDropped.getItem(storageKey), null);
assert.equal(sessionDropped.getItem(`${storageKey}-code-verifier`), null);

const retired = memory();
retired.setItem(storageKey, 'old-tab-copy');
retired.setItem(`${storageKey}-code-verifier`, 'verifier');
const kept = memory();
kept.setItem('sb-other-auth-token', 'other-project');
discardAuthStorageKey(retired, storageKey);
discardAuthStorageKey(kept, 'sb-*-auth-token');
assert.equal(retired.getItem(storageKey), null);
assert.equal(retired.getItem(`${storageKey}-code-verifier`), null);
assert.equal(kept.getItem('sb-other-auth-token'), 'other-project');

const shared = memory();
shared.setItem(storageKey, JSON.stringify({
  access_token: access,
  refresh_token: REFRESH,
  expires_at: future,
  expires_in: 3600,
  token_type: 'bearer',
  user: userRecord,
}));
globalThis.document = { visibilityState: 'hidden' };
const tabA = openClient(shared);
const tabB = openClient(shared);
const seen = [];
tabB.auth.onAuthStateChange((event) => { seen.push(event); });
await tabA.auth.initialize();
await tabB.auth.initialize();
const left = await tabA.auth.signOut({ scope: 'global' });
if (left.error) fail(`signOut failed with status ${left.error.status || 'unknown'}`);
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(shared.getItem(storageKey), null);
assert.equal(seen.includes('SIGNED_OUT'), true);
assert.equal(seen.includes('INITIAL_SESSION'), true);
tabA.auth.stopAutoRefresh();
tabB.auth.stopAutoRefresh();

const signedInEvents = [];
const empty = memory();
const publisher = openClient(empty);
const listener = openClient(empty);
listener.auth.onAuthStateChange((event) => { signedInEvents.push(event); });
await publisher.auth.initialize();
await listener.auth.initialize();
const published = await publisher.auth.setSession({ access_token: access, refresh_token: REFRESH });
if (published.error) fail(`cross-tab setSession failed with status ${published.error.status || 'unknown'}`);
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(signedInEvents.includes('SIGNED_IN'), true);
publisher.auth.stopAutoRefresh();
listener.auth.stopAutoRefresh();

const removed = memory();
removed.setItem(storageKey, JSON.stringify({
  access_token: access,
  refresh_token: REFRESH,
  expires_at: Math.floor(Date.now() / 1000) - 30,
  expires_in: 900,
  token_type: 'bearer',
  user: userRecord,
}));
const deletedClient = openClient(removed, 'deleted');
await deletedClient.auth.initialize();
assert.equal(removed.getItem(storageKey), null);
const deletedSession = await deletedClient.auth.getSession();
assert.equal(deletedSession.data.session, null);
deletedClient.auth.stopAutoRefresh();

const logoutLocal = new Map([
  [storageKey, 'local-session'],
  [`${storageKey}-code-verifier`, 'verifier'],
  ['sb-other-auth-token', 'leave-other'],
]);
const logoutSession = new Map([
  [storageKey, 'tab-session'],
  [`${storageKey}-code-verifier`, 'verifier'],
]);
const mapStore = (data) => ({
  getItem: (key) => (data.has(key) ? data.get(key) : null),
  setItem: (key, value) => { data.set(key, value); },
  removeItem: (key) => { data.delete(key); },
});
globalThis.window.localStorage = mapStore(logoutLocal);
globalThis.window.sessionStorage = mapStore(logoutSession);
clearBrowserAuthTokens(storageKey);
assert.equal(logoutLocal.has(storageKey), false);
assert.equal(logoutSession.has(storageKey), false);
assert.equal(logoutLocal.has(`${storageKey}-code-verifier`), false);
assert.equal(logoutSession.has(`${storageKey}-code-verifier`), false);
assert.equal(logoutLocal.get('sb-other-auth-token'), 'leave-other');
clearBrowserAuthTokens('sb-*-auth-token');
assert.equal(logoutLocal.get('sb-other-auth-token'), 'leave-other');

const supabaseSource = read('services/supabase.ts');
const authSource = read('services/authService.ts');
const appSource = read('App.tsx');
const authUi = read('components/Auth.tsx');
const coreSource = read('services/authStorageCore.mjs');
const sessionSql = read('supabase/migrations/20260910110000_fix_session_active_auth_access.sql');
const jwtOverlay = read('supabase/docker-compose.auth-hardening.yml');
assert.equal(supabaseSource.split('createClient(').length - 1, 1);
assert.equal(supabaseSource.includes('persistSession: true'), true);
assert.equal(supabaseSource.includes('autoRefreshToken: true'), true);
assert.equal(supabaseSource.includes('detectSessionInUrl: false'), true);
assert.equal(supabaseSource.includes('window.sessionStorage'), false);
assert.equal(supabaseSource.includes('sessionStorage.setItem'), false);
assert.equal(supabaseSource.includes('localStorage.setItem'), false);
assert.equal(supabaseSource.includes('localStorage.getItem'), false);
assert.equal(authSource.includes("signOut({ scope: SIGN_OUT_SCOPE })"), true);
assert.equal(authSource.includes('clearBrowserAuthTokens(supabaseAuthStorageKey(SUPABASE_URL))'), true);
assert.equal(appSource.includes('clearBrowserAuthTokens(supabaseAuthStorageKey(SUPABASE_URL))'), true);
assert.equal(appSource.includes('shouldShowAuthScreen'), true);
assert.equal(appSource.indexOf('if (isGlobalLoading)') < appSource.indexOf('shouldShowAuthScreen('), true);
assert.equal(appSource.indexOf('navigate(') > appSource.indexOf('const handleLogout'), true);
assert.equal(authUi.includes('TAB_ONLY_AUTH_MESSAGE'), true);
assert.equal(authUi.includes(TAB_ONLY_AUTH_MESSAGE), false);
assert.equal(coreSource.includes('startsWith(\'sb-\') && key.endsWith'), false);
assert.equal(coreSource.includes('memoryStorage'), false);
assert.equal(sessionSql.includes('blocked_at IS NOT NULL'), true);
assert.equal(jwtOverlay.includes('GOTRUE_JWT_EXP: "900"'), true);
assert.equal(read('components/legal/PrivacyPage.tsx').includes('3.3.'), true);

if (hits.length > 0) fail('token text reached the test console');
process.stdout.write('AUTH_PERSISTENCE_SELFTEST_OK\n');
process.exit(0);
