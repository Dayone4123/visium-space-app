/**
 * Ops-only remediation for one completed job whose copies landed in the source buckets.
 * The only caller input is a job id. Paths come from the stored items.
 * Default is dry-run. This file does not add an Edge action.
 */
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function evaluateRepair(snapshot) {
  if (!snapshot || typeof snapshot.jobId !== "string" || !JOB_ID.test(snapshot.jobId)) {
    return { ok: false, code: "job_required" };
  }
  if (snapshot.jobStatus !== "completed") return { ok: false, code: "job_status" };
  if (snapshot.archiveStatus !== "COMPLETED") return { ok: false, code: "archive_status" };
  if (!Array.isArray(snapshot.items) || snapshot.items.length !== 2) {
    return { ok: false, code: "item_count" };
  }
  for (const item of snapshot.items) {
    if (!item || item.status !== "cleaned") return { ok: false, code: "item_status" };
    if (item.sourceBucket !== "project-files" && item.sourceBucket !== "chat-attachments") {
      return { ok: false, code: "source_bucket" };
    }
    if (item.archivePath !== `jobs/${snapshot.jobId}/${item.itemId}`) {
      return { ok: false, code: "archive_path" };
    }
    if (item.originalPresent) return { ok: false, code: "source_still_present" };
    if (item.destinationPresent) return { ok: false, code: "destination_present" };
    if (item.strayCount !== 1) return { ok: false, code: "stray_count" };
  }
  const buckets = snapshot.items.map((item) => item.sourceBucket).sort().join(",");
  if (buckets !== "chat-attachments,project-files") return { ok: false, code: "source_buckets" };
  return { ok: true, code: "dry_run", items: 2, destinations: 0, strays: 2, removed: 0, dbWrites: 0 };
}

export async function applyRepair(snapshot, storage) {
  const plan = evaluateRepair(snapshot);
  if (!plan.ok) return plan;
  if (snapshot.mode !== "apply") return plan;
  for (const item of snapshot.items) {
    await storage.copyStray(item);
    const verified = await storage.statDestination(item);
    const sizeMismatch = typeof verified?.bytes === "number"
      && typeof item.strayBytes === "number"
      && verified.bytes !== item.strayBytes;
    if (!verified || sizeMismatch) {
      return { ok: false, code: "destination_unverified", removed: storage.removed, dbWrites: 0 };
    }
  }
  for (const item of snapshot.items) {
    await storage.removeStray(item);
  }
  return { ok: true, code: "repaired", items: 2, destinations: 2, strays: 0, removed: storage.removed, dbWrites: 0 };
}

const headers = (env) => ({
  apikey: env.key,
  Authorization: `Bearer ${env.key}`,
  "Content-Type": "application/json",
});

const listedAt = async (env, bucket, objectPath) => {
  const slash = objectPath.lastIndexOf("/");
  const folder = slash >= 0 ? objectPath.slice(0, slash) : "";
  const name = slash >= 0 ? objectPath.slice(slash + 1) : objectPath;
  const response = await fetch(`${env.url}/storage/v1/object/list/${bucket}`, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({ prefix: folder, limit: 100, search: name }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("read_failed");
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("read_failed");
  const matches = rows.filter((row) => row && row.name === name);
  const size = matches[0] && matches[0].metadata && typeof matches[0].metadata.size === "number"
    ? matches[0].metadata.size
    : null;
  return { count: matches.length, bytes: size };
};

const readRows = async (env, path) => {
  const response = await fetch(`${env.url}/rest/v1/${path}`, {
    headers: { ...headers(env), Accept: "application/json" },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("read_failed");
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("read_failed");
  return rows;
};

export async function loadRepairSnapshot(env, jobId) {
  const jobs = await readRows(env, `project_deletion_jobs?id=eq.${jobId}&select=status,archive_id`);
  if (jobs.length !== 1) return { jobId, jobStatus: "missing", archiveStatus: "missing", items: [] };
  const archives = jobs[0].archive_id
    ? await readRows(env, `deletion_archives?id=eq.${jobs[0].archive_id}&select=status`)
    : [];
  const rows = await readRows(
    env,
    `project_deletion_job_items?job_id=eq.${jobId}&select=id,status,source_bucket,source_object_path,archive_object_path`,
  );
  const items = [];
  for (const row of rows) {
    const original = await listedAt(env, row.source_bucket, row.source_object_path);
    const destination = await listedAt(env, "deletion-archive", row.archive_object_path);
    const stray = await listedAt(env, row.source_bucket, row.archive_object_path);
    items.push({
      itemId: row.id,
      sourceBucket: row.source_bucket,
      archivePath: row.archive_object_path,
      status: row.status,
      originalPresent: original.count > 0,
      destinationPresent: destination.count > 0,
      strayCount: stray.count,
      strayBytes: stray.bytes,
    });
  }
  return {
    jobId,
    jobStatus: jobs[0].status,
    archiveStatus: archives.length === 1 ? archives[0].status : "missing",
    items,
  };
}

export function createLiveStorage(env) {
  return {
    removed: 0,
    async copyStray(item) {
      const response = await fetch(`${env.url}/storage/v1/object/copy`, {
        method: "POST",
        headers: headers(env),
        body: JSON.stringify({
          bucketId: item.sourceBucket,
          sourceKey: item.archivePath,
          destinationBucket: "deletion-archive",
          destinationKey: item.archivePath,
        }),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error("copy_failed");
    },
    async statDestination(item) {
      const listed = await listedAt(env, "deletion-archive", item.archivePath);
      return listed.count === 1 ? { bytes: listed.bytes } : null;
    },
    async removeStray(item) {
      const response = await fetch(`${env.url}/storage/v1/object/${item.sourceBucket}`, {
        method: "DELETE",
        headers: headers(env),
        body: JSON.stringify({ prefixes: [item.archivePath] }),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error("remove_failed");
      this.removed += 1;
    },
  };
}

const isMain = process.argv[1]
  && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, "/")}`).href;

if (isMain) {
  const jobArg = process.argv.find((arg) => arg.startsWith("--job-id="));
  const jobId = jobArg ? jobArg.slice("--job-id=".length) : "";
  const apply = process.argv.includes("--apply");
  const dryRun = process.argv.includes("--dry-run");
  if (!JOB_ID.test(jobId)) {
    console.error("job_required");
    process.exit(2);
  }
  if (apply && dryRun) {
    console.error("dry_run_required");
    process.exit(2);
  }
  if (!apply && !dryRun) {
    console.error("dry_run_required");
    process.exit(2);
  }
  if (apply && process.env.VIZIUM_REPAIR_APPLY !== "yes") {
    console.error("confirm_required");
    process.exit(2);
  }
  const url = process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) {
    console.error("config_required");
    process.exit(2);
  }
  try {
    const env = { url: url.replace(/\/$/, ""), key };
    const snapshot = await loadRepairSnapshot(env, jobId);
    snapshot.mode = apply ? "apply" : "dry_run";
    const result = apply ? await applyRepair(snapshot, createLiveStorage(env)) : evaluateRepair(snapshot);
    console.log(result.code);
    process.exit(result.ok ? 0 : 2);
  } catch {
    console.error("repair_failed");
    process.exit(2);
  }
}
