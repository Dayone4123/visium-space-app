import { corsHeadersFor, MAX_JSON_BYTES, rejectUnwantedRequest } from "../_shared/cors.ts";

export const BATCH_LIMIT = 25;
export const MAX_BATCHES = 4;
export const MAX_STORAGE_OPS = 80;
export const TIME_BUDGET_MS = 20_000;
export const STORAGE_TIMEOUT_MS = 8_000;
export const TRANSIENT_RETRIES = 2;
export const SOURCE_BUCKETS = new Set(["project-files", "chat-attachments"]);
export const ARCHIVE_BUCKET = "deletion-archive";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class DeletionError extends Error {
  code: string;
  httpStatus: number;
  constructor(code: string, httpStatus: number) {
    super(code);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class StorageOpError extends Error {
  kind: "missing" | "transient" | "permanent" | "conflict" | "fatal";
  constructor(kind: "missing" | "transient" | "permanent" | "conflict" | "fatal") {
    super(kind);
    this.kind = kind;
  }
}

const HTTP_STATUS_RE = /^[1-5][0-9]{2}$/;

export const readHttpStatus = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599) return value;
  if (typeof value === "string" && HTTP_STATUS_RE.test(value)) return Number(value);
  return null;
};

const isStorageSdkError = (error: object) =>
  (error as { __isStorageError?: unknown }).__isStorageError === true;

const statusFromSdkRecord = (row: Record<string, unknown>, allowNested: boolean): number | null => {
  if (Object.prototype.hasOwnProperty.call(row, "status")) {
    const outer = readHttpStatus(row.status);
    if (outer != null) return outer;
    return null;
  }
  if (Object.prototype.hasOwnProperty.call(row, "statusCode")) {
    const code = readHttpStatus(row.statusCode);
    if (code != null) return code;
  }
  if (!allowNested) return null;
  const nested = row.originalError;
  if (!nested || typeof nested !== "object") return null;
  return statusFromSdkRecord(nested as Record<string, unknown>, false);
};

/** HTTP status from a Storage SDK error, or from a Response status number. */
export const confirmedHttpStatus = (error: unknown): number | null => {
  if (typeof error === "number") return readHttpStatus(error);
  if (!error || typeof error !== "object") return null;
  if (!isStorageSdkError(error)) return null;
  return statusFromSdkRecord(error as Record<string, unknown>, true);
};

const isTimeoutError = (error: unknown) => {
  if (!error || typeof error !== "object") return false;
  const row = error as { name?: unknown; message?: unknown };
  const name = typeof row.name === "string" ? row.name : "";
  if (name === "TimeoutError" || name === "AbortError") return true;
  const message = typeof row.message === "string" ? row.message : "";
  return /timeout/i.test(message);
};

const isNetworkError = (error: unknown) => {
  if (typeof error === "string") return /failed to fetch|networkerror|fetch failed|load failed/i.test(error);
  if (!error || typeof error !== "object") return false;
  if (error instanceof TypeError) return true;
  const row = error as { name?: unknown; message?: unknown };
  const name = typeof row.name === "string" ? row.name : "";
  if (name === "NetworkError" || name === "TypeError") return true;
  const message = typeof row.message === "string" ? row.message : "";
  return /failed to fetch|networkerror|fetch failed|load failed|econnreset|enotfound/i.test(message);
};

/** Confirmed 404 is missing. Every other outcome is fatal and must not continue deletion. */
export const storageFailureKind = (error: unknown): "missing" | "fatal" => {
  const status = confirmedHttpStatus(error);
  if (status === 404) return "missing";
  if (isTimeoutError(error) || isNetworkError(error)) return "fatal";
  return "fatal";
};

export type Summary = {
  jobId: string;
  status: string;
  itemCount: number;
  copiedCount: number;
  cleanedCount: number;
  errorCode: string | null;
};

export type ClaimedItem = {
  itemId: string;
  claimToken: string;
  sourceBucket: string;
  sourceObjectPath: string;
  archiveObjectPath: string;
};

export type StorageObject = {
  size: number | null;
  contentType: string | null;
  hash: string | null;
  jobId: string | null;
  itemId: string | null;
};

export interface DeletionDb {
  begin(input: { requestId: string | null; projectId: string | null }): Promise<Summary>;
  summary(jobId: string): Promise<Summary>;
  copyBatch(jobId: string, limit: number): Promise<ClaimedItem[]>;
  markCopied(itemId: string, claimToken: string): Promise<void>;
  markCopyFailed(itemId: string, claimToken: string, code: string): Promise<void>;
  markSourceMissing(itemId: string, claimToken: string): Promise<void>;
  abortArchiveAttempt(jobId: string): Promise<string[]>;
  finishArchive(jobId: string): Promise<string>;
  commit(jobId: string): Promise<string>;
  recordCommitError?(jobId: string, code: string): Promise<void>;
  acquireRun?(jobId: string): Promise<string | null>;
  releaseRun?(jobId: string, token: string): Promise<void>;
  cleanupBatch(jobId: string, limit: number): Promise<ClaimedItem[]>;
  markCleaned(itemId: string, claimToken: string): Promise<void>;
  markCleanupFailed(itemId: string, claimToken: string, code: string): Promise<void>;
  finishCleanup(jobId: string): Promise<string>;
}

export interface StoragePort {
  stat(bucket: string, objectPath: string): Promise<StorageObject | null>;
  copy(args: {
    sourceBucket: string;
    sourcePath: string;
    destinationBucket: string;
    destinationPath: string;
    timeoutMs: number;
  }): Promise<void>;
  confirmPresent(bucket: string, objectPath: string, timeoutMs: number): Promise<"present" | "missing">;
  confirmByListing(bucket: string, objectPath: string, timeoutMs: number): Promise<"present" | "missing">;
  discardAttemptCopy(jobId: string, objectPath: string): Promise<void>;
  remove(bucket: string, objectPath: string, timeoutMs: number): Promise<"deleted" | "missing">;
}

export interface AuthPort {
  identify(authorization: string): Promise<"ok" | "unauthorized" | "forbidden">;
}

export type PublicBody = {
  job_id?: string;
  status?: string;
  item_count?: number;
  copied_count?: number;
  cleaned_count?: number;
  continue_required?: boolean;
  error?: string;
};

const SQL_MAP: Record<string, { status: number; error: string }> = {
  project_deletion_forbidden: { status: 403, error: "forbidden" },
  project_deletion_inactive_session: { status: 403, error: "forbidden" },
  project_deletion_bad_input: { status: 400, error: "invalid_request" },
  project_deletion_mismatch: { status: 409, error: "request_project_mismatch" },
  project_deletion_wrong_kind: { status: 400, error: "invalid_request" },
  project_deletion_not_pending: { status: 409, error: "job_conflict" },
  project_deletion_not_found: { status: 404, error: "invalid_request" },
  project_deletion_conflict: { status: 409, error: "job_conflict" },
  project_deletion_claim_lost: { status: 409, error: "job_conflict" },
  project_deletion_not_ready: { status: 409, error: "job_conflict" },
  project_deletion_archive_incomplete: { status: 409, error: "job_conflict" },
  project_deletion_bad_transition: { status: 409, error: "job_conflict" },
  project_deletion_bounds: { status: 409, error: "job_conflict" },
};

export const mapThrown = (error: unknown): { status: number; error: string } => {
  if (error instanceof DeletionError) return { status: error.httpStatus, error: error.code };
  const message = error instanceof Error
    ? error.message
    : typeof error === "object" && error && "message" in error
      ? String((error as { message: unknown }).message ?? "")
      : "";
  const match = message.match(/project_deletion_[a-z0-9_]+/);
  if (message.includes('VIZIUM_CLIENT_UPGRADE_REQUIRED')) return { status: 409, error: 'client_upgrade_required' };
  if (match && SQL_MAP[match[0]]) return SQL_MAP[match[0]];
  return { status: 500, error: "internal_error" };
};

const json = (req: Request, body: PublicBody, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(req), "Content-Type": "application/json" },
  });

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_RE.test(value);

export const parseBody = (text: string): 
  | { kind: "begin"; requestId: string | null; projectId: string | null }
  | { kind: "continue"; jobId: string } => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DeletionError("invalid_request", 400);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new DeletionError("invalid_request", 400);
  }
  const body = parsed as Record<string, unknown>;
  const keys = Object.keys(body);
  if (keys.length === 1 && keys[0] === "request_id" && isUuid(body.request_id)) {
    return { kind: "begin", requestId: body.request_id, projectId: null };
  }
  if (keys.length === 1 && keys[0] === "project_id" && isUuid(body.project_id)) {
    return { kind: "begin", requestId: null, projectId: body.project_id };
  }
  if (
    keys.length === 2
    && Object.prototype.hasOwnProperty.call(body, "job_id")
    && Object.prototype.hasOwnProperty.call(body, "action")
    && isUuid(body.job_id)
    && body.action === "continue"
  ) {
    return { kind: "continue", jobId: body.job_id };
  }
  throw new DeletionError("invalid_request", 400);
};

const summaryBody = (summary: Summary, extra: Partial<PublicBody> = {}): PublicBody => ({
  job_id: summary.jobId,
  status: summary.status,
  item_count: summary.itemCount,
  copied_count: summary.copiedCount,
  cleaned_count: summary.cleanedCount,
  continue_required: false,
  ...extra,
});

const safePath = (value: string) =>
  value.length > 0
  && value.length <= 1024
  && !value.includes("://")
  && !value.includes("\\")
  && !value.includes("..")
  && !value.startsWith("/")
  && !value.includes("//");

const destinationOwned = (info: StorageObject, jobId: string, item: ClaimedItem) => {
  if (item.archiveObjectPath !== `jobs/${jobId}/${item.itemId}`) return false;
  if (info.jobId && info.jobId !== jobId) return false;
  if (info.itemId && info.itemId !== item.itemId) return false;
  return true;
};

const metadataAgrees = (dest: StorageObject, source: StorageObject | null) => {
  if (!source) return true;
  if (dest.size != null && source.size != null && dest.size !== source.size) return false;
  if (dest.hash && source.hash && dest.hash !== source.hash) return false;
  if (dest.contentType && source.contentType && dest.contentType !== source.contentType) return false;
  return true;
};

const withTransient = async <T>(op: () => Promise<T>, attempts: number): Promise<T> => {
  let last: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await op();
    } catch (error) {
      last = error;
      if (!(error instanceof StorageOpError) || error.kind !== "transient") throw error;
    }
  }
  throw last;
};

type Step =
  | { kind: "next"; summary: Summary }
  | { kind: "stop"; status: number; body: PublicBody };

export async function executeDeletion(args: {
  mode: { kind: "begin"; requestId: string | null; projectId: string | null } | { kind: "continue"; jobId: string };
  db: DeletionDb;
  storage: StoragePort;
  now: () => number;
  startedAt: number;
  log: (event: string) => void;
  batchLimit?: number;
  maxBatches?: number;
  maxStorageOps?: number;
  timeBudgetMs?: number;
}): Promise<{ status: number; body: PublicBody }> {
  const batchLimit = args.batchLimit ?? BATCH_LIMIT;
  const maxBatches = args.maxBatches ?? MAX_BATCHES;
  const maxStorageOps = args.maxStorageOps ?? MAX_STORAGE_OPS;
  const timeBudgetMs = args.timeBudgetMs ?? TIME_BUDGET_MS;
  let batches = 0;
  let storageOps = 0;
  const overBudget = () =>
    args.now() - args.startedAt >= timeBudgetMs
    || batches >= maxBatches
    || storageOps >= maxStorageOps;

  let summary = args.mode.kind === "begin"
    ? await args.db.begin({ requestId: args.mode.requestId, projectId: args.mode.projectId })
    : await args.db.summary(args.mode.jobId);
  args.log(`job:${summary.jobId}:stage:${summary.status}`);
  const runToken = await args.db.acquireRun?.(summary.jobId);
  if (args.db.acquireRun && !runToken) return { status: 409, body: summaryBody(summary, { error: 'job_conflict' }) };

  const cont = (current: Summary) => ({
    status: 200,
    body: summaryBody(current, { continue_required: true, error: "continue_required" }),
  });

  try { for (let guard = 0; guard < 16; guard += 1) {
    if (summary.status === "completed") {
      return { status: 200, body: summaryBody(summary) };
    }
    if (summary.status === "failed_manual_review") {
      return {
        status: 409,
        body: summaryBody(summary, { error: summary.errorCode && SAFE_PUBLIC.has(summary.errorCode) ? summary.errorCode : "job_manual_review" }),
      };
    }
    if (overBudget()) return cont(summary);

    if (summary.status === "archive_preparing" || summary.status === "archive_failed_retryable") {
      const step = await archiveStep();
      if (step.kind === "stop") return { status: step.status, body: step.body };
      summary = step.summary;
      continue;
    }
    if (summary.status === "ready_for_database_delete") {
      try { await args.db.commit(summary.jobId); }
      catch (error) {
        const mapped = mapThrown(error);
        const code = mapped.error === 'internal_error' ? 'database_delete_failed' : mapped.error;
        const sqlState = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
        args.log(`job:${summary.jobId}:stage:database_delete:error:${code}:sqlstate:${/^[A-Z0-9]{5}$/.test(sqlState) ? sqlState : 'unknown'}`);
        if (code === 'database_delete_failed' || code === 'client_upgrade_required') {
          try { await args.db.recordCommitError?.(summary.jobId, code); } catch { args.log(`job:${summary.jobId}:diagnostic_write_failed`); }
        }
        return { status: mapped.status, body: summaryBody(summary, { error: code }) };
      }
      summary = await args.db.summary(summary.jobId);
      args.log(`stage:${summary.status}`);
      continue;
    }
    if (summary.status === "storage_cleanup_pending" || summary.status === "storage_cleanup_failed_retryable") {
      const step = await cleanupStep();
      if (step.kind === "stop") return { status: step.status, body: step.body };
      summary = step.summary;
      continue;
    }
    return { status: 409, body: summaryBody(summary, { error: "job_conflict" }) };
  }
  return cont(summary);
  } finally {
    if (runToken) { try { await args.db.releaseRun?.(summary.jobId,runToken); } catch { args.log(`job:${summary.jobId}:run_release_failed`); } }
  }

  async function archiveStep(): Promise<Step> {
    const items = await args.db.copyBatch(summary.jobId, batchLimit);
    batches += 1;
    if (items.length === 0) {
      try {
        await args.db.finishArchive(summary.jobId);
      } catch (error) {
        const mapped = mapThrown(error);
        if (mapped.error === "job_conflict") {
          return { kind: "stop", status: 409, body: summaryBody(summary, { error: "job_conflict" }) };
        }
        throw error;
      }
      const next = await args.db.summary(summary.jobId);
      args.log(`stage:${next.status}`);
      return { kind: "next", summary: next };
    }
    for (const item of items) {
      if (overBudget()) return { kind: "stop", status: 200, body: summaryBody(await args.db.summary(summary.jobId), { continue_required: true, error: "continue_required" }) };
      const outcome = await archiveItem(item);
      if (outcome === "manual") {
        const next = await args.db.summary(summary.jobId);
        return {
          kind: "stop",
          status: 409,
          body: summaryBody(next, { error: next.errorCode && SAFE_PUBLIC.has(next.errorCode) ? next.errorCode : "job_manual_review" }),
        };
      }
      if (outcome === "fatal") {
        const next = await args.db.summary(summary.jobId);
        return {
          kind: "stop",
          status: 503,
          body: summaryBody(next, { error: "archive_copy_failed", continue_required: true }),
        };
      }
      if (outcome === "retryable") {
        try {
          await args.db.finishArchive(summary.jobId);
        } catch {
          /* the failed item already keeps the job retryable on the next claim */
        }
        const next = await args.db.summary(summary.jobId);
        return { kind: "stop", status: 503, body: summaryBody(next, { error: "archive_copy_failed", continue_required: true }) };
      }
    }
    return { kind: "next", summary: await args.db.summary(summary.jobId) };
  }

  async function failAttempt(item: ClaimedItem): Promise<"fatal"> {
    const paths = await args.db.abortArchiveAttempt(summary.jobId);
    const current = item.archiveObjectPath === `jobs/${summary.jobId}/${item.itemId}`
      ? [item.archiveObjectPath]
      : [];
    for (const objectPath of [...new Set([...paths, ...current])]) {
      try {
        await args.storage.discardAttemptCopy(summary.jobId, objectPath);
      } catch {
        /* a leftover copy must not become a commit */
      }
    }
    return "fatal";
  }

  async function unconfirmedDownload(
    item: ClaimedItem,
    original: StorageOpError,
  ): Promise<"ok" | "retryable" | "manual" | "fatal"> {
    let listed: "present" | "missing";
    try {
      storageOps += 1;
      listed = await args.storage.confirmByListing(
        item.sourceBucket,
        item.sourceObjectPath,
        STORAGE_TIMEOUT_MS,
      );
    } catch {
      await args.db.markCopyFailed(item.itemId, item.claimToken, "storage_unavailable");
      return "retryable";
    }
    if (listed === "missing") return markMissing(item);
    if (original.kind === "transient") {
      await args.db.markCopyFailed(item.itemId, item.claimToken, "storage_unavailable");
      return "retryable";
    }
    return failAttempt(item);
  }

  async function markMissing(item: ClaimedItem): Promise<"ok" | "fatal"> {
    try {
      await args.storage.discardAttemptCopy(summary.jobId, item.archiveObjectPath);
      storageOps += 1;
      const still = await args.storage.stat(ARCHIVE_BUCKET, item.archiveObjectPath);
      if (still) return failAttempt(item);
    } catch {
      return failAttempt(item);
    }
    await args.db.markSourceMissing(item.itemId, item.claimToken);
    return "ok";
  }

  async function archiveItem(item: ClaimedItem): Promise<"ok" | "retryable" | "manual" | "fatal"> {
    const pathOk = safePath(item.sourceObjectPath)
      && safePath(item.archiveObjectPath)
      && item.archiveObjectPath === `jobs/${summary.jobId}/${item.itemId}`;
    if (!SOURCE_BUCKETS.has(item.sourceBucket) || !pathOk) {
      await args.db.markCopyFailed(
        item.itemId,
        item.claimToken,
        SOURCE_BUCKETS.has(item.sourceBucket) ? "path_rejected" : "bucket_rejected",
      );
      return "manual";
    }
    let dest: StorageObject | null;
    let source: StorageObject | null;
    try {
      storageOps += 1;
      dest = await args.storage.stat(ARCHIVE_BUCKET, item.archiveObjectPath);
      storageOps += 1;
      source = await args.storage.stat(item.sourceBucket, item.sourceObjectPath);
    } catch (error) {
      if (error instanceof StorageOpError && error.kind === "transient") {
        await args.db.markCopyFailed(item.itemId, item.claimToken, "storage_unavailable");
        return "retryable";
      }
      return failAttempt(item);
    }
    if (source && dest) {
      if (!destinationOwned(dest, summary.jobId, item) || !metadataAgrees(dest, source)) {
        await args.db.markCopyFailed(item.itemId, item.claimToken, "archive_conflict");
        return "manual";
      }
      await args.db.markCopied(item.itemId, item.claimToken);
      return "ok";
    }
    if (!source) {
      let presence: "present" | "missing";
      try {
        storageOps += 1;
        presence = await args.storage.confirmPresent(
          item.sourceBucket,
          item.sourceObjectPath,
          STORAGE_TIMEOUT_MS,
        );
      } catch (error) {
        if (error instanceof StorageOpError && error.kind === "missing") return markMissing(item);
        if (!(error instanceof StorageOpError)) return failAttempt(item);
        return unconfirmedDownload(item, error);
      }
      if (presence === "missing") return markMissing(item);
      if (dest && destinationOwned(dest, summary.jobId, item)) {
        await args.db.markCopied(item.itemId, item.claimToken);
        return "ok";
      }
      if (dest) {
        await args.db.markCopyFailed(item.itemId, item.claimToken, "archive_conflict");
        return "manual";
      }
    }
    let copyError: unknown = null;
    try {
      await withTransient(async () => {
        storageOps += 1;
        await args.storage.copy({
          sourceBucket: item.sourceBucket,
          sourcePath: item.sourceObjectPath,
          destinationBucket: ARCHIVE_BUCKET,
          destinationPath: item.archiveObjectPath,
          timeoutMs: STORAGE_TIMEOUT_MS,
        });
      }, TRANSIENT_RETRIES + 1);
    } catch (error) {
      copyError = error;
    }
    if (copyError instanceof StorageOpError && copyError.kind === "fatal") return failAttempt(item);
    if (copyError && !(copyError instanceof StorageOpError)) return failAttempt(item);
    storageOps += 1;
    const landed = await args.storage.stat(ARCHIVE_BUCKET, item.archiveObjectPath);
    if (
      landed
      && destinationOwned(landed, summary.jobId, item)
      && metadataAgrees(landed, source)
      && !(copyError instanceof StorageOpError && copyError.kind === "missing")
    ) {
      await args.db.markCopied(item.itemId, item.claimToken);
      return "ok";
    }
    if (copyError instanceof StorageOpError && copyError.kind === "missing") return markMissing(item);
    if (copyError instanceof StorageOpError && copyError.kind === "transient") {
      await args.db.markCopyFailed(item.itemId, item.claimToken, "storage_unavailable");
      return "retryable";
    }
    await args.db.markCopyFailed(item.itemId, item.claimToken, "archive_copy_failed");
    return "manual";
  }

  async function cleanupStep(): Promise<Step> {
    const items = await args.db.cleanupBatch(summary.jobId, batchLimit);
    batches += 1;
    if (items.length === 0) {
      await args.db.finishCleanup(summary.jobId);
      const next = await args.db.summary(summary.jobId);
      args.log(`stage:${next.status}`);
      return { kind: "next", summary: next };
    }
    let retryable = false;
    for (const item of items) {
      if (overBudget()) {
        return {
          kind: "stop",
          status: 200,
          body: summaryBody(await args.db.summary(summary.jobId), { continue_required: true, error: "continue_required" }),
        };
      }
      const outcome = await cleanupItem(item);
      if (outcome === "manual") {
        const next = await args.db.summary(summary.jobId);
        return { kind: "stop", status: 409, body: summaryBody(next, { error: "job_manual_review" }) };
      }
      if (outcome === "retryable") retryable = true;
    }
    if (retryable) {
      try {
        await args.db.finishCleanup(summary.jobId);
      } catch {
        /* retryable item remains claimed-cleared for the next call */
      }
      const next = await args.db.summary(summary.jobId);
      return { kind: "stop", status: 503, body: summaryBody(next, { error: "storage_cleanup_retryable", continue_required: true }) };
    }
    return { kind: "next", summary: await args.db.summary(summary.jobId) };
  }

  async function cleanupItem(item: ClaimedItem): Promise<"ok" | "retryable" | "manual"> {
    if (!SOURCE_BUCKETS.has(item.sourceBucket) || !safePath(item.sourceObjectPath)) {
      await args.db.markCleanupFailed(
        item.itemId,
        item.claimToken,
        SOURCE_BUCKETS.has(item.sourceBucket) ? "path_rejected" : "bucket_rejected",
      );
      return "manual";
    }
    try {
      const removed = await withTransient(async () => {
        storageOps += 1;
        return args.storage.remove(item.sourceBucket, item.sourceObjectPath, STORAGE_TIMEOUT_MS);
      }, TRANSIENT_RETRIES + 1);
      if (removed === "deleted" || removed === "missing") {
        await args.db.markCleaned(item.itemId, item.claimToken);
        return "ok";
      }
    } catch (error) {
      if (error instanceof StorageOpError && error.kind === "missing") {
        await args.db.markCleaned(item.itemId, item.claimToken);
        return "ok";
      }
      await args.db.markCleanupFailed(item.itemId, item.claimToken, "storage_unavailable");
      return "retryable";
    }
    await args.db.markCleaned(item.itemId, item.claimToken);
    return "ok";
  }
}

const SAFE_PUBLIC = new Set([
  "archive_source_missing",
  "archive_conflict",
  "archive_copy_failed",
  "bucket_rejected",
  "path_rejected",
  "client_upgrade_required",
  "database_delete_failed",
  "job_manual_review",
]);

export async function handleExecuteProjectDeletion(
  req: Request,
  deps: {
    auth: AuthPort;
    db: DeletionDb;
    storage: StoragePort;
    now?: () => number;
    log?: (event: string) => void;
    timeBudgetMs?: number;
    maxBatches?: number;
    maxStorageOps?: number;
  },
): Promise<Response> {
  const blocked = rejectUnwantedRequest(req, MAX_JSON_BYTES);
  if (blocked) return blocked;
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return json(req, { error: "invalid_request" }, 400);
  }
  const log = (event: string) => deps.log?.(event);
  let mode;
  try {
    const text = await req.text();
    if (text.length > MAX_JSON_BYTES) return json(req, { error: "invalid_request" }, 413);
    mode = parseBody(text);
  } catch (error) {
    const mapped = mapThrown(error);
    return json(req, { error: mapped.error }, mapped.status);
  }
  try {
    const identity = await deps.auth.identify(req.headers.get("authorization") || "");
    if (identity === "unauthorized") return json(req, { error: "unauthorized" }, 401);
    if (identity === "forbidden") return json(req, { error: "forbidden" }, 403);
    const now = deps.now ?? (() => Date.now());
    const result = await executeDeletion({
      mode,
      db: deps.db,
      storage: deps.storage,
      now,
      startedAt: now(),
      log,
      timeBudgetMs: deps.timeBudgetMs,
      maxBatches: deps.maxBatches,
      maxStorageOps: deps.maxStorageOps,
    });
    return json(req, result.body, result.status);
  } catch (error) {
    const mapped = mapThrown(error);
    log(`error:${mapped.error}`);
    return json(req, { error: mapped.error }, mapped.status);
  }
}
