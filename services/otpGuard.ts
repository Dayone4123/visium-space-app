/**
 * Client-side rate-limit / lockout for login & signup OTP.
 * Complements Supabase Auth server-side throttling (429).
 * Not a substitute for WAF / edge rate limits on the auth API.
 */
const SEND_COOLDOWN_SEC = 60;
const MAX_VERIFY_FAILS = 5;
const VERIFY_LOCK_SEC = 15 * 60;
const STORAGE_KEY = 'vizium_otp_guard';

type GuardState = {
  sendUntil: Record<string, number>;
  verifyFails: Record<string, number>;
  verifyLockUntil: Record<string, number>;
};

const empty = (): GuardState => ({
  sendUntil: {},
  verifyFails: {},
  verifyLockUntil: {},
});

const norm = (email: string) => email.trim().toLowerCase();

const load = (): GuardState => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as GuardState;
    return {
      sendUntil: parsed.sendUntil || {},
      verifyFails: parsed.verifyFails || {},
      verifyLockUntil: parsed.verifyLockUntil || {},
    };
  } catch {
    return empty();
  }
};

const save = (state: GuardState) => {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignore quota / private mode */
  }
};

const remaining = (until: number) => Math.max(0, Math.ceil((until - Date.now()) / 1000));

export const otpSendCooldownSec = (email: string): number => {
  const state = load();
  return remaining(state.sendUntil[norm(email)] || 0);
};

export const markOtpSent = (email: string) => {
  const state = load();
  state.sendUntil[norm(email)] = Date.now() + SEND_COOLDOWN_SEC * 1000;
  save(state);
};

export const otpVerifyLockSec = (email: string): number => {
  const state = load();
  return remaining(state.verifyLockUntil[norm(email)] || 0);
};

export const markOtpVerifyFailed = (email: string): { lockedSec: number; fails: number } => {
  const key = norm(email);
  const state = load();
  const fails = (state.verifyFails[key] || 0) + 1;
  state.verifyFails[key] = fails;
  if (fails >= MAX_VERIFY_FAILS) {
    state.verifyLockUntil[key] = Date.now() + VERIFY_LOCK_SEC * 1000;
    state.verifyFails[key] = 0;
  }
  save(state);
  return { lockedSec: remaining(state.verifyLockUntil[key] || 0), fails };
};

export const clearOtpVerifyFails = (email: string) => {
  const key = norm(email);
  const state = load();
  delete state.verifyFails[key];
  delete state.verifyLockUntil[key];
  save(state);
};
