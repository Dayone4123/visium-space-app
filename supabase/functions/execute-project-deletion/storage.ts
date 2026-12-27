import type { SupabaseClient } from "npm:@supabase/supabase-js@2.39.7";
import {
  ARCHIVE_BUCKET,
  SOURCE_BUCKETS,
  StorageOpError,
  storageFailureKind,
  type StoragePort,
} from "./orchestrator.ts";

const ARCHIVE_ITEM_RE = /^jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;

const rejectLocation = (bucket: string, objectPath: string) => {
  if (!bucket || bucket.includes("://") || bucket.includes("/") || bucket.includes("\\")) {
    throw new StorageOpError("permanent");
  }
  if (
    !objectPath
    || objectPath.includes("://")
    || objectPath.includes("\\")
    || objectPath.includes("..")
    || objectPath.startsWith("/")
    || objectPath.includes("//")
  ) {
    throw new StorageOpError("permanent");
  }
};

const asFailure = (error: unknown) => new StorageOpError(storageFailureKind(error));

export const LIST_PAGE_LIMIT = 100;
export const LIST_MAX_PAGES = 50;

export const objectKeyParts = (objectPath: string): { folder: string; name: string } | null => {
  if (
    !objectPath
    || objectPath.includes("://")
    || objectPath.includes("\\")
    || objectPath.includes("..")
    || objectPath.startsWith("/")
    || objectPath.includes("//")
  ) {
    return null;
  }
  const slash = objectPath.lastIndexOf("/");
  const folder = slash >= 0 ? objectPath.slice(0, slash) : "";
  const name = slash >= 0 ? objectPath.slice(slash + 1) : objectPath;
  if (!name || name.includes("/") || name === "." || name === "..") return null;
  const full = folder ? `${folder}/${name}` : name;
  if (full !== objectPath) return null;
  return { folder, name };
};

const listedNameMatches = (objectPath: string, entryName: string) => {
  const parts = objectKeyParts(objectPath);
  if (!parts || entryName !== parts.name) return false;
  const full = parts.folder ? `${parts.folder}/${entryName}` : entryName;
  return full === objectPath;
};

const withTimeout = async <T>(work: PromiseLike<T>, timeoutMs: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(work),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new StorageOpError("transient")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export const ARCHIVE_COPY_PATH = "/storage/v1/object/copy";
const MAX_ARCHIVE_OBJECT_BYTES = 83_886_080;

export const archiveCopyRequest = (args: {
  sourceBucket: string;
  sourcePath: string;
  destinationBucket: string;
  destinationPath: string;
}) => {
  if (args.destinationBucket !== ARCHIVE_BUCKET) throw new StorageOpError("permanent");
  return {
    path: ARCHIVE_COPY_PATH,
    maxBytes: MAX_ARCHIVE_OBJECT_BYTES,
    body: {
      bucketId: args.sourceBucket,
      sourceKey: args.sourcePath,
      destinationBucket: args.destinationBucket,
      destinationKey: args.destinationPath,
    },
  };
};

export const createStorageAdapter = (
  client: SupabaseClient,
  transport: { url: string; serviceKey: string; fetch: typeof fetch },
): StoragePort => ({
  async stat(bucket, objectPath) {
    if (bucket !== ARCHIVE_BUCKET && !SOURCE_BUCKETS.has(bucket)) throw new StorageOpError("permanent");
    rejectLocation(bucket, objectPath);
    const slash = objectPath.lastIndexOf("/");
    const folder = slash >= 0 ? objectPath.slice(0, slash) : "";
    const name = slash >= 0 ? objectPath.slice(slash + 1) : objectPath;
    const listed = await client.storage.from(bucket).list(folder, { limit: 100, search: name });
    if (listed.error) {
      const failure = asFailure(listed.error);
      throw failure.kind === "missing" ? new StorageOpError("fatal") : failure;
    }
    const row = (listed.data || []).find((entry) => entry.name === name);
    if (!row) return null;
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    return {
      size: typeof meta.size === "number" ? meta.size : null,
      contentType: typeof meta.mimetype === "string" ? meta.mimetype : null,
      hash: typeof meta.eTag === "string" ? meta.eTag : null,
      jobId: typeof meta.job_id === "string" ? meta.job_id : null,
      itemId: typeof meta.item_id === "string" ? meta.item_id : null,
    };
  },
  async copy(args) {
    if (!SOURCE_BUCKETS.has(args.sourceBucket) || args.destinationBucket !== ARCHIVE_BUCKET) {
      throw new StorageOpError("permanent");
    }
    rejectLocation(args.sourceBucket, args.sourcePath);
    rejectLocation(args.destinationBucket, args.destinationPath);
    const request = archiveCopyRequest(args);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), args.timeoutMs);
    try {
      const response = await transport.fetch(`${transport.url.replace(/\/$/, "")}${request.path}`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${transport.serviceKey}`,
          apikey: transport.serviceKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(request.body),
      });
      await response.body?.cancel();
      if (!response.ok) throw asFailure(response.status);
    } catch (error) {
      if (error instanceof StorageOpError) throw error;
      throw asFailure(error);
    } finally {
      clearTimeout(timer);
    }
  },
  async confirmPresent(bucket, objectPath, timeoutMs) {
    if (!SOURCE_BUCKETS.has(bucket)) throw new StorageOpError("fatal");
    rejectLocation(bucket, objectPath);
    const encoded = objectPath.split("/").map((part) => encodeURIComponent(part)).join("/");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await transport.fetch(
        `${transport.url.replace(/\/$/, "")}/storage/v1/object/${bucket}/${encoded}`,
        {
          method: "GET",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${transport.serviceKey}`,
            apikey: transport.serviceKey,
          },
        },
      );
      await response.body?.cancel();
      if (response.status === 404) return "missing";
      if (response.ok) return "present";
      throw asFailure(response.status);
    } catch (error) {
      if (error instanceof StorageOpError) throw error;
      throw asFailure(error);
    } finally {
      clearTimeout(timer);
    }
  },
  async confirmByListing(bucket, objectPath, timeoutMs) {
    if (!SOURCE_BUCKETS.has(bucket)) throw new StorageOpError("permanent");
    rejectLocation(bucket, objectPath);
    const parts = objectKeyParts(objectPath);
    if (!parts) throw new StorageOpError("permanent");
    let offset = 0;
    for (let page = 0; page < LIST_MAX_PAGES; page += 1) {
      let listed: { data: { name?: unknown }[] | null; error: unknown };
      try {
        listed = await withTimeout(
          client.storage.from(bucket).list(parts.folder, {
            limit: LIST_PAGE_LIMIT,
            offset,
            sortBy: { column: "name", order: "asc" },
          }),
          timeoutMs,
        );
      } catch (error) {
        if (error instanceof StorageOpError) throw error;
        throw asFailure(error);
      }
      if (listed.error) {
        const failure = asFailure(listed.error);
        throw failure.kind === "missing" ? new StorageOpError("fatal") : failure;
      }
      if (!Array.isArray(listed.data)) throw new StorageOpError("fatal");
      for (const entry of listed.data) {
        const name = entry && typeof entry.name === "string" ? entry.name : "";
        if (!name || name.includes("/") || name.includes("\\")) {
          throw new StorageOpError("fatal");
        }
        if (listedNameMatches(objectPath, name)) return "present";
      }
      if (listed.data.length < LIST_PAGE_LIMIT) return "missing";
      offset += listed.data.length;
    }
    throw new StorageOpError("fatal");
  },
  async discardAttemptCopy(jobId, objectPath) {
    const match = ARCHIVE_ITEM_RE.exec(objectPath);
    if (!match || match[1].toLowerCase() !== jobId.toLowerCase()) throw new StorageOpError("fatal");
    const removed = await client.storage.from(ARCHIVE_BUCKET).remove([objectPath]);
    if (!removed.error) return;
    const failure = asFailure(removed.error);
    if (failure.kind === "missing") return;
    throw new StorageOpError("fatal");
  },
  async remove(bucket, objectPath, timeoutMs) {
    if (!SOURCE_BUCKETS.has(bucket) || bucket === ARCHIVE_BUCKET) throw new StorageOpError("permanent");
    rejectLocation(bucket, objectPath);
    const removed = await withTimeout(client.storage.from(bucket).remove([objectPath]), timeoutMs);
    if (removed.error) {
      const mapped = asFailure(removed.error);
      if (mapped.kind === "missing") return "missing";
      throw mapped;
    }
    return "deleted";
  },
});
