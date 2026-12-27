/**
 * Visualization deletion is two steps.
 * request_file_deletion creates the request and moves ACTIVE to PENDING_DELETION.
 * approve-file-deletion confirms a file that is already PENDING_DELETION.
 * The confirmation endpoint must not create the request.
 * There is no workspace action that deletes an ACTIVE file directly.
 */

const ACTIVE = 'ACTIVE';
const PENDING_DELETION = 'PENDING_DELETION';

export const FILE_DELETION_REQUEST_CONFIRM =
  'Отправить файл на удаление? Подтверждение выполняется отдельно, когда файл уже ожидает удаления.';

const inFlight = new Set<string>();
const requested = new Set<string>();
const approved = new Set<string>();

export function resetFileDeletionClaimsForTests(): void {
  inFlight.clear();
  requested.clear();
  approved.clear();
}

export function claimWorkspaceFileDeletion(fileId: string, lifecycle: string | null | undefined): boolean {
  if (!fileId || lifecycle !== ACTIVE) return false;
  if (requested.has(fileId) || inFlight.has(fileId)) return false;
  inFlight.add(fileId);
  return true;
}

export function finishWorkspaceFileDeletion(fileId: string, succeeded: boolean): void {
  inFlight.delete(fileId);
  if (succeeded) requested.add(fileId);
}

export function claimPendingFileAction(
  fileId: string,
  lifecycle: string | null | undefined,
  action: 'approve' | 'reject',
): boolean {
  if (!fileId || lifecycle !== PENDING_DELETION) return false;
  if (action === 'approve' && approved.has(fileId)) return false;
  if (inFlight.has(fileId)) return false;
  inFlight.add(fileId);
  return true;
}

export function finishPendingFileAction(fileId: string, action: 'approve' | 'reject', succeeded: boolean): void {
  inFlight.delete(fileId);
  if (succeeded && action === 'approve') approved.add(fileId);
}

const KNOWN_CODES = new Set([
  'deletion_not_requested',
  'path_mismatch',
  'forbidden',
  'unauthorized',
]);

function codeFromUnknown(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const row = value as { code?: unknown; error?: unknown; message?: unknown };
  for (const candidate of [row.code, row.error, row.message]) {
    if (typeof candidate === 'string' && KNOWN_CODES.has(candidate)) return candidate;
  }
  return '';
}

export async function readFileDeletionErrorCode(error: unknown): Promise<string> {
  const direct = codeFromUnknown(error);
  if (direct) return direct;
  if (!error || typeof error !== 'object') return '';
  const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
  if (!context || typeof context.json !== 'function') return '';
  try {
    return codeFromUnknown(await context.json());
  } catch {
    return '';
  }
}

export async function fileDeletionUserMessage(error: unknown, action: 'request' | 'approve' | 'reject'): Promise<string> {
  const code = await readFileDeletionErrorCode(error);
  if (code === 'deletion_not_requested') return 'Файл ещё не отправлен на удаление';
  if (code === 'path_mismatch') return 'Файл не принадлежит этому проекту';
  if (code === 'forbidden') return 'Недостаточно прав для этого удаления';
  if (code === 'unauthorized') return 'Сессия истекла. Войдите снова';
  if (action === 'request') return 'Не удалось отправить запрос на удаление';
  if (action === 'reject') return 'Не удалось отклонить запрос на удаление';
  return 'Не удалось удалить файл';
}
