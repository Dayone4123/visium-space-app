import {
  SIGN_OUT_SCOPE as signOutScope,
  TAB_ONLY_AUTH_MESSAGE as tabOnlyAuthMessage,
  authGateDecision as authGateDecisionImpl,
  clearBrowserAuthTokens as clearBrowserAuthTokensImpl,
  createAuthStorage as createAuthStorageImpl,
  discardAuthStorageKey as discardAuthStorageKeyImpl,
  shouldShowAuthScreen as shouldShowAuthScreenImpl,
  supabaseAuthStorageKey as supabaseAuthStorageKeyImpl,
} from './authStorageCore.mjs';

export type AuthBrowserStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export type AuthPersistence = 'local' | 'tab';

export type AuthGateDecision = 'sign-out' | 'wait-for-profile' | 'ready' | 'load-profile';

export type AuthStorageChoice = {
  storage: AuthBrowserStorage;
  persistence: AuthPersistence;
};

export const TAB_ONLY_AUTH_MESSAGE: string = tabOnlyAuthMessage;

/** GoTrue default. POST /logout?scope=global revokes refresh tokens on every device. */
export const SIGN_OUT_SCOPE: 'global' = signOutScope;

export function supabaseAuthStorageKey(supabaseUrl: string): string {
  return supabaseAuthStorageKeyImpl(supabaseUrl);
}

export function shouldShowAuthScreen(authReady: boolean, hasUser: boolean): boolean {
  return shouldShowAuthScreenImpl(authReady, hasUser);
}

export function authGateDecision(input: {
  event: string;
  userId: string | null;
  lastProcessedUserId: string | null;
  profileReadyUserId: string | null;
}): AuthGateDecision {
  return authGateDecisionImpl(input);
}

export function createAuthStorage(input?: {
  local?: AuthBrowserStorage | null;
  session?: AuthBrowserStorage | null;
  storageKey?: string;
}): AuthStorageChoice {
  const choice = createAuthStorageImpl(input);
  const persistence: AuthPersistence = choice.persistence === 'local' ? 'local' : 'tab';
  return { persistence, storage: choice.storage };
}

export function discardAuthStorageKey(store: AuthBrowserStorage | null | undefined, storageKey: string): void {
  discardAuthStorageKeyImpl(store, storageKey);
}

export function clearBrowserAuthTokens(storageKey: string): void {
  clearBrowserAuthTokensImpl(storageKey);
}
