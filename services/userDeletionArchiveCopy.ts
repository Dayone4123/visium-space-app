/** Copy user-deletion objects into one archive attempt. */

export type ArchiveCopyFailure =
  | "unauthorized"
  | "forbidden"
  | "conflict"
  | "rate_limited"
  | "server"
  | "timeout"
  | "network"
  | "unknown"
  | "incomplete"
  | "cleanup";

export class ArchiveCopyFatalError extends Error {
  readonly failure: ArchiveCopyFailure;

  constructor(failure: ArchiveCopyFailure) {
    super("Не удалось подготовить архив");
    this.name = "ArchiveCopyFatalError";
    this.failure = failure;
  }
}

const DELETION_ARCHIVE_NAMESPACE = "6f4b2a1e-9c3d-4e5f-a6b7-c8d9e0f1a2b3";

type StorageParts = { status: number; message: string };

/** HTTP status as stored by @supabase/storage-js 2.5.5: number on StorageApiError.status, or a 3-digit string. */
function parseHttpStatus(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 100 && raw <= 599) return raw;
  if (typeof raw === "string" && /^[1-5][0-9]{2}$/.test(raw)) return Number(raw);
  return null;
}

function statusFromRecord(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(row, "status")) return parseHttpStatus(row.status);
  if (Object.prototype.hasOwnProperty.call(row, "statusCode")) return parseHttpStatus(row.statusCode);
  return null;
}

const isExpectedStorageError = (error: object) => {
  if ((error as { __isStorageError?: unknown }).__isStorageError !== true) return false;
  const name = (error as { name?: unknown }).name;
  return name === "StorageApiError" || name === "StorageUnknownError";
};

/**
 * StorageApiError carries Response.status.
 * StorageUnknownError carries one nested originalError.
 * A present outer status wins, so a nested 404 cannot hide 401, 403, 409, 429, or 5xx.
 * A user object with its own status field is not a Storage error.
 */
export function confirmedHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !isExpectedStorageError(error)) return null;
  if (
    Object.prototype.hasOwnProperty.call(error, "status")
    || Object.prototype.hasOwnProperty.call(error, "statusCode")
  ) {
    return statusFromRecord(error);
  }
  return statusFromRecord((error as { originalError?: unknown }).originalError);
}

function storageParts(error: unknown): StorageParts | null {
  const status = confirmedHttpStatus(error);
  if (status === null) return null;
  const message = error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string"
    ? (error as { message: string }).message
    : "";
  return { status, message };
}

/** True only for a confirmed HTTP 404. The message text is not part of the decision. */
export function confirmedSourceMissing(error: unknown): boolean {
  return confirmedHttpStatus(error) === 404;
}

export function sourceRemovalSucceeded(error: unknown): boolean {
  return error == null || confirmedSourceMissing(error);
}

function isTimeout(error: unknown): boolean {
  if (confirmedHttpStatus(error) === 408) return true;
  if (!error || typeof error !== "object") return false;
  const row = error as { name?: unknown; message?: unknown };
  const name = typeof row.name === "string" ? row.name : "";
  if (name === "TimeoutError" || name === "AbortError") return true;
  const message = typeof row.message === "string" ? row.message : "";
  return /timeout/i.test(message);
}

function isNetwork(error: unknown): boolean {
  if (typeof error === "string") return /failed to fetch|networkerror|fetch failed|load failed/i.test(error);
  if (!error || typeof error !== "object") return false;
  if (error instanceof TypeError) return true;
  const row = error as { name?: unknown; message?: unknown };
  const name = typeof row.name === "string" ? row.name : "";
  if (name === "NetworkError" || name === "TypeError") return true;
  const message = typeof row.message === "string" ? row.message : "";
  return /failed to fetch|networkerror|fetch failed|load failed|econnreset|enotfound/i.test(message);
}

export function classifyStorageFailure(error: unknown): "missing" | ArchiveCopyFailure {
  if (confirmedSourceMissing(error)) return "missing";
  const status = storageParts(error)?.status ?? 0;
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status >= 500 && status <= 599) return "server";
  if (isTimeout(error)) return "timeout";
  if (isNetwork(error)) return "network";
  return "unknown";
}

function fatalOf(error: unknown, missingAs: ArchiveCopyFailure = "unknown"): ArchiveCopyFailure {
  const failure = classifyStorageFailure(error);
  return failure === "missing" ? missingAs : failure;
}

export function archiveInsertConflict(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (String(error.code || "") === "23505") return true;
  return String(error.message || "").toLowerCase().includes("duplicate key");
}

function uuidBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new ArchiveCopyFatalError("unknown");
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Stable archive id, and therefore one storage prefix, for one operation key. */
export async function archiveIdForOperation(operationKey: string): Promise<string> {
  if (!operationKey || operationKey.length > 200 || !globalThis.crypto?.subtle) {
    throw new ArchiveCopyFatalError("unknown");
  }
  const namespace = uuidBytes(DELETION_ARCHIVE_NAMESPACE);
  const name = new TextEncoder().encode(operationKey);
  const data = new Uint8Array(namespace.length + name.length);
  data.set(namespace, 0);
  data.set(name, namespace.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", data));
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type SourceMissingRecord = { bucket: string };

export async function copyObjectsOrRollback(args: {
  jobs: ReadonlyArray<{ bucket: string; key: string }>;
  download: (bucket: string, key: string) => Promise<{ data: Blob | null; error: unknown }>;
  upload: (destKey: string, data: Blob) => Promise<unknown>;
  verify: (destKey: string) => Promise<{ data: Blob | null; error: unknown }>;
  removeUploaded: (destKeys: string[]) => Promise<void>;
  destKey: (bucket: string, key: string) => string;
}): Promise<{
  copied: number;
  destKeys: string[];
  sourceMissing: SourceMissingRecord[];
  sourceMissingCount: number;
}> {
  const uploaded: string[] = [];
  const sourceMissing: SourceMissingRecord[] = [];
  try {
    let copied = 0;
    for (const job of args.jobs) {
      let result: { data: Blob | null; error: unknown };
      try {
        result = await args.download(job.bucket, job.key);
      } catch (error) {
        if (confirmedSourceMissing(error)) {
          sourceMissing.push({ bucket: job.bucket });
          continue;
        }
        throw new ArchiveCopyFatalError(fatalOf(error));
      }
      if (result.error || !result.data) {
        if (result.error && confirmedSourceMissing(result.error)) {
          sourceMissing.push({ bucket: job.bucket });
          continue;
        }
        throw new ArchiveCopyFatalError(result.error ? fatalOf(result.error) : "unknown");
      }
      const dest = args.destKey(job.bucket, job.key);
      const uploadError = await args.upload(dest, result.data);
      if (uploadError) throw new ArchiveCopyFatalError(fatalOf(uploadError, "incomplete"));
      uploaded.push(dest);
      let verified: { data: Blob | null; error: unknown };
      try {
        verified = await args.verify(dest);
      } catch (error) {
        throw new ArchiveCopyFatalError(fatalOf(error, "incomplete"));
      }
      if (verified.error || !verified.data) {
        throw new ArchiveCopyFatalError(verified.error ? fatalOf(verified.error, "incomplete") : "incomplete");
      }
      copied += 1;
    }
    if (
      copied !== uploaded.length
      || copied + sourceMissing.length !== args.jobs.length
      || sourceMissing.some((entry) => Object.keys(entry).length !== 1 || typeof entry.bucket !== "string" || !entry.bucket)
    ) {
      throw new ArchiveCopyFatalError("incomplete");
    }
    return {
      copied,
      destKeys: uploaded.slice(),
      sourceMissing,
      sourceMissingCount: sourceMissing.length,
    };
  } catch (error) {
    if (uploaded.length > 0) {
      try {
        await args.removeUploaded(uploaded.slice());
      } catch {
        throw new ArchiveCopyFatalError("cleanup");
      }
    }
    if (error instanceof ArchiveCopyFatalError) throw error;
    throw new ArchiveCopyFatalError("unknown");
  }
}
