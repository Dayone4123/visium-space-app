import { createClient } from '@supabase/supabase-js';
import { createPasswordAuthFetch } from './passwordAuthTransport';
import {
  createAuthStorage,
  discardAuthStorageKey,
  supabaseAuthStorageKey,
} from './authStorage';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Supabase configuration is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
}

if (
    import.meta.env.DEV
    && new URL(SUPABASE_URL).host === 'api.vizium-space.ru'
    && import.meta.env.VITE_ALLOW_PRODUCTION_BACKEND !== 'true'
) {
    throw new Error(
        'Локальная разработка не подключена к API. Укажите VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY, '
        + 'либо явно задайте VITE_ALLOW_PRODUCTION_BACKEND=true.',
    );
}

const authStorageKey = supabaseAuthStorageKey(SUPABASE_URL);
const authStorageChoice = createAuthStorage({ storageKey: authStorageKey });

/** `local` keeps the session after the browser closes. `tab` means localStorage refused writes. */
export const authPersistence = authStorageChoice.persistence;

try {
    if (authPersistence === 'local') {
        if (typeof sessionStorage !== 'undefined') discardAuthStorageKey(sessionStorage, authStorageKey);
    } else if (typeof localStorage !== 'undefined') {
        discardAuthStorageKey(localStorage, authStorageKey);
    }
} catch {
    /* the unused store may be blocked; its value is not copied */
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { fetch: createPasswordAuthFetch(SUPABASE_URL) },
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: authStorageChoice.storage,
        flowType: 'pkce',
    },
});
