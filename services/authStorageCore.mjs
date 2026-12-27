/**
 * One session, one storage key, one browser store.
 * localStorage is preferred. If it refuses a write, the same key lives only
 * in this tab's sessionStorage. Values are never copied between stores.
 */

export const TAB_ONLY_AUTH_MESSAGE =
  'Постоянный вход недоступен в этом браузере. Сессия сохранится только до закрытия вкладки.';

/** GoTrue default. POST /logout?scope=global revokes refresh tokens on every device. */
export const SIGN_OUT_SCOPE = 'global';

const PROBE_KEY = 'sb-auth-storage-probe';

export function supabaseAuthStorageKey(supabaseUrl) {
  const host = new URL(supabaseUrl).hostname.split('.')[0];
  if (!host) throw new Error('Auth storage key requires a host');
  return `sb-${host}-auth-token`;
}

export function isExactAuthStorageKey(storageKey) {
  return typeof storageKey === 'string'
    && storageKey.startsWith('sb-')
    && storageKey.endsWith('-auth-token')
    && !storageKey.includes('*')
    && !storageKey.includes('?')
    && storageKey.length > 'sb--auth-token'.length;
}

export function shouldShowAuthScreen(authReady, hasUser) {
  return authReady && !hasUser;
}

export function authGateDecision(input) {
  if (input.event === 'TOKEN_REFRESH_ERROR' || input.event === 'SIGNED_OUT') return 'sign-out';
  if (input.userId === input.lastProcessedUserId) {
    if (input.userId && input.profileReadyUserId !== input.userId) return 'wait-for-profile';
    return 'ready';
  }
  return 'load-profile';
}

function acceptsWrites(storage) {
  try {
    storage.setItem(PROBE_KEY, '1');
    const seen = storage.getItem(PROBE_KEY);
    storage.removeItem(PROBE_KEY);
    return seen === '1';
  } catch {
    return false;
  }
}

function guarded(storage) {
  return {
    getItem(key) {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        storage.setItem(key, value);
      } catch {
        /* a failed write stays on this store; it is not copied elsewhere */
      }
    },
    removeItem(key) {
      try {
        storage.removeItem(key);
      } catch {
        /* a blocked store cannot be cleared */
      }
    },
  };
}

function inertStorage() {
  return {
    getItem() {
      return null;
    },
    setItem() {},
    removeItem() {},
  };
}

function browserLocal() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function browserSession() {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

/** Remove one exact key and its PKCE verifier. The value is not read or written. */
export function discardAuthStorageKey(store, storageKey) {
  if (!store || !isExactAuthStorageKey(storageKey)) return;
  try {
    store.removeItem(storageKey);
    store.removeItem(`${storageKey}-code-verifier`);
  } catch {
    /* the unused store stays unread */
  }
}

export function createAuthStorage(input) {
  const storageKey = input?.storageKey || '';
  const hasLocal = Boolean(input) && Object.prototype.hasOwnProperty.call(input, 'local');
  const hasSession = Boolean(input) && Object.prototype.hasOwnProperty.call(input, 'session');
  const local = hasLocal ? input.local ?? null : browserLocal();
  const session = hasSession ? input.session ?? null : browserSession();

  if (local && acceptsWrites(local)) {
    discardAuthStorageKey(session, storageKey);
    return { persistence: 'local', storage: guarded(local) };
  }

  discardAuthStorageKey(local, storageKey);
  if (session) {
    return { persistence: 'tab', storage: guarded(session) };
  }
  return { persistence: 'tab', storage: inertStorage() };
}

function browserStores() {
  if (typeof window === 'undefined') return [];
  const stores = [];
  try {
    stores.push(window.localStorage);
  } catch {
    /* blocked */
  }
  try {
    stores.push(window.sessionStorage);
  } catch {
    /* blocked */
  }
  return stores;
}

export function clearBrowserAuthTokens(storageKey) {
  if (!isExactAuthStorageKey(storageKey)) return;
  const keys = [storageKey, `${storageKey}-code-verifier`];
  for (const store of browserStores()) {
    for (const key of keys) {
      try {
        store.removeItem(key);
      } catch {
        /* blocked */
      }
    }
  }
}
