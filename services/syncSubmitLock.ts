/** Immediate in-memory lock. React state is too late to stop a second click/Enter. */
export type SyncLock = { current: boolean };

export const acquireSyncLock = (lock: SyncLock): boolean => {
  if (lock.current) return false;
  lock.current = true;
  return true;
};

export const releaseSyncLock = (lock: SyncLock): void => {
  lock.current = false;
};
