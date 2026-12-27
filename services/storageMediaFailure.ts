const reported = new Set<string>();
const REPORT_LIMIT = 20;

/** One plain console line per media identity. Never logs the error object or the object path. */
export function reportStorageMediaFailure(identity: string): void {
  const key = identity.trim().slice(0, 180);
  if (!key || reported.has(key) || reported.size >= REPORT_LIMIT) return;
  reported.add(key);
  console.warn("Изображение недоступно");
}

export function resetStorageMediaFailuresForTests(): void {
  reported.clear();
}
