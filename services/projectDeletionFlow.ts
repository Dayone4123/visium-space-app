export const PROJECT_DELETION_STATUSES = [
  "archive_preparing",
  "archive_failed_retryable",
  "ready_for_database_delete",
  "storage_cleanup_pending",
  "storage_cleanup_failed_retryable",
  "failed_manual_review",
  "completed",
] as const;

export type ProjectDeletionStatus = (typeof PROJECT_DELETION_STATUSES)[number];

export type ProjectDeletionJob = {
  jobId: string;
  requestId: string | null;
  projectId: string;
  status: ProjectDeletionStatus;
  itemCount: number;
  copiedCount: number;
  cleanedCount: number;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
  canContinue: boolean;
};

export type EdgeDeletionPayload = {
  job_id?: string;
  status?: string;
  item_count?: number;
  copied_count?: number;
  cleaned_count?: number;
  continue_required?: boolean;
  error?: string;
};

export const STATUS_LABEL: Record<ProjectDeletionStatus, string> = {
  archive_preparing: "Подготовка архива",
  archive_failed_retryable: "Требуется повтор",
  ready_for_database_delete: "Архив готов",
  storage_cleanup_pending: "Очистка файлов",
  storage_cleanup_failed_retryable: "Требуется повтор",
  failed_manual_review: "Требуется проверка",
  completed: "Завершено",
};

const PUBLIC_CODES = new Set([
  "unauthorized",
  "forbidden",
  "invalid_request",
  "request_project_mismatch",
  "job_conflict",
  "job_manual_review",
  "archive_source_missing",
  "archive_copy_failed",
  "archive_conflict",
  "storage_cleanup_retryable",
  "continue_required",
  "internal_error",
  "bucket_rejected",
  "path_rejected",
  "client_upgrade_required",
  "database_delete_failed",
]);

export const ERROR_LABEL: Record<string, string> = {
  unauthorized: "Нужна повторная авторизация",
  forbidden: "Недостаточно прав",
  invalid_request: "Запрос отклонён",
  request_project_mismatch: "Заявка не соответствует проекту",
  job_conflict: "Операция уже выполняется",
  job_manual_review: "Требуется проверка",
  archive_source_missing: "Не удалось подготовить архив",
  archive_copy_failed: "Не удалось скопировать архив",
  archive_conflict: "Конфликт архива",
  storage_cleanup_retryable: "Очистку файлов нужно повторить",
  continue_required: "Можно продолжить",
  internal_error: "Сервер не подтвердил результат. Обновите список операций и проверьте текущий этап",
  client_upgrade_required: "Удаление данных отклонено защитой версии клиента. Обновите страницу и повторите выполнение",
  database_delete_failed: "Архив готов, но удалить данные не удалось. Операцию можно повторить; причина записана в серверный журнал",
  bucket_rejected: "Требуется проверка",
  path_rejected: "Требуется проверка",
};

export class ProjectDeletionClientError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_RE.test(value);

export const publicErrorCode = (value: unknown): string =>
  typeof value === "string" && PUBLIC_CODES.has(value) ? value : "internal_error";

export const errorLabel = (code: string | null | undefined): string => {
  if (!code || !PUBLIC_CODES.has(code)) return "";
  return ERROR_LABEL[code] || "";
};

export const statusLabel = (status: string): string =>
  status in STATUS_LABEL ? STATUS_LABEL[status as ProjectDeletionStatus] : "Требуется проверка";

export const isFinalSuccess = (status: string): boolean => status === "completed";

export const showsRetry = (status: string): boolean =>
  status === "archive_failed_retryable" || status === "storage_cleanup_failed_retryable";

export const canContinueStatus = (status: string): boolean =>
  showsRetry(status)
  || status === "archive_preparing"
  || status === "ready_for_database_delete"
  || status === "storage_cleanup_pending";

export const isActivePollStatus = (status: string): boolean =>
  status === "archive_preparing"
  || status === "ready_for_database_delete"
  || status === "storage_cleanup_pending";

export const projectRemovedFromWorkspace = (status: string): boolean =>
  status === "storage_cleanup_pending"
  || status === "storage_cleanup_failed_retryable"
  || status === "completed";

export const canSeeProjectDeletionJobs = (role: string): boolean => role === "ADMIN";

export function beginDeletionBody(input: { requestId?: string | null; projectId?: string | null }): Record<string, string> {
  const requestId = input.requestId || null;
  const projectId = input.projectId || null;
  if (requestId && !projectId && isUuid(requestId)) return { request_id: requestId };
  if (projectId && !requestId && isUuid(projectId)) return { project_id: projectId };
  throw new ProjectDeletionClientError("invalid_request");
}

export function continueDeletionBody(jobId: string): { job_id: string; action: "continue" } {
  if (!isUuid(jobId)) throw new ProjectDeletionClientError("invalid_request");
  return { job_id: jobId, action: "continue" };
}

export function sanitizeEdgePayload(value: unknown): EdgeDeletionPayload {
  const row = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const status = typeof row.status === "string" && row.status in STATUS_LABEL ? row.status : undefined;
  return {
    job_id: isUuid(row.job_id) ? row.job_id : undefined,
    status,
    item_count: typeof row.item_count === "number" ? row.item_count : undefined,
    copied_count: typeof row.copied_count === "number" ? row.copied_count : undefined,
    cleaned_count: typeof row.cleaned_count === "number" ? row.cleaned_count : undefined,
    continue_required: row.continue_required === true,
    error: typeof row.error === "string" && PUBLIC_CODES.has(row.error) ? row.error : undefined,
  };
}

export function mapListedJob(row: Record<string, unknown>): ProjectDeletionJob | null {
  if (!isUuid(row.job_id) || !isUuid(row.project_id) || typeof row.status !== "string" || !(row.status in STATUS_LABEL)) {
    return null;
  }
  return {
    jobId: row.job_id,
    requestId: isUuid(row.request_id) ? row.request_id : null,
    projectId: row.project_id,
    status: row.status as ProjectDeletionStatus,
    itemCount: Number(row.item_count ?? 0),
    copiedCount: Number(row.copied_count ?? 0),
    cleanedCount: Number(row.cleaned_count ?? 0),
    errorCode: typeof row.error_code === "string" && PUBLIC_CODES.has(row.error_code) ? row.error_code : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : "",
    canContinue: row.can_continue === true,
  };
}

const payloadJob = (payload: EdgeDeletionPayload, previous: ProjectDeletionJob | null): ProjectDeletionJob | null => {
  const jobId = payload.job_id || previous?.jobId;
  if (!jobId || !payload.status) return previous;
  return {
    jobId,
    requestId: previous?.requestId ?? null,
    projectId: previous?.projectId ?? "",
    status: payload.status as ProjectDeletionStatus,
    itemCount: payload.item_count ?? previous?.itemCount ?? 0,
    copiedCount: payload.copied_count ?? previous?.copiedCount ?? 0,
    cleanedCount: payload.cleaned_count ?? previous?.cleanedCount ?? 0,
    errorCode: payload.error && payload.error !== "continue_required" ? payload.error : previous?.errorCode ?? null,
    createdAt: previous?.createdAt ?? "",
    updatedAt: previous?.updatedAt ?? "",
    canContinue: canContinueStatus(payload.status),
  };
};

export async function runProjectDeletion(args: {
  mode: { requestId: string } | { projectId: string } | { jobId: string };
  call: (body: Record<string, unknown>) => Promise<unknown>;
  loadJob: (jobId: string) => Promise<ProjectDeletionJob | null>;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  signal: AbortSignal;
  maxRounds?: number;
  onUpdate?: (job: ProjectDeletionJob) => void;
}): Promise<ProjectDeletionJob> {
  const maxRounds = args.maxRounds ?? 8;
  let jobId = "jobId" in args.mode ? args.mode.jobId : null;
  let current: ProjectDeletionJob | null = null;
  let began = false;

  for (let round = 0; round < maxRounds; round += 1) {
    if (args.signal.aborted) throw new ProjectDeletionClientError("aborted");
    const body = !began && !("jobId" in args.mode)
      ? beginDeletionBody("requestId" in args.mode
        ? { requestId: args.mode.requestId }
        : { projectId: args.mode.projectId })
      : continueDeletionBody(jobId || "");
    began = true;
    let payload: EdgeDeletionPayload;
    try {
      payload = sanitizeEdgePayload(await args.call(body));
    } catch (error) {
      if (error instanceof ProjectDeletionClientError && error.code === "aborted") throw error;
      if (!jobId) throw new ProjectDeletionClientError(publicErrorCode(error instanceof ProjectDeletionClientError ? error.code : ""));
      const recovered = await args.loadJob(jobId);
      if (!recovered) throw new ProjectDeletionClientError("internal_error");
      args.onUpdate?.(recovered);
      return recovered;
    }
    if (payload.job_id) jobId = payload.job_id;
    const loaded = jobId ? await args.loadJob(jobId) : null;
    current = loaded ?? payloadJob(payload, current);
    if (!current) throw new ProjectDeletionClientError(publicErrorCode(payload.error));
    if (payload.error && payload.error !== 'continue_required') current = { ...current, errorCode: publicErrorCode(payload.error) };
    args.onUpdate?.(current);
    if (current.status === "failed_manual_review" || payload.error === "job_manual_review") return current;
    if (current.status === "completed") return current;
    if (!payload.continue_required) return current;
    await args.sleep(400 * (round + 1), args.signal);
  }
  if (jobId) {
    const last = await args.loadJob(jobId);
    if (last) {
      args.onUpdate?.(last);
      return last;
    }
  }
  if (current) return current;
  throw new ProjectDeletionClientError("continue_required");
}

export function claimDeletionStart(busy: boolean): boolean {
  return !busy;
}
