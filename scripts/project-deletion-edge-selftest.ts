/**
 * Isolated Edge orchestration tests. Mock RPC and mock Storage only.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ARCHIVE_BUCKET,
  StorageOpError,
  confirmedHttpStatus,
  handleExecuteProjectDeletion,
  storageFailureKind,
  type AuthPort,
  type ClaimedItem,
  type DeletionDb,
  type StorageObject,
  type StoragePort,
  type Summary,
} from "../supabase/functions/execute-project-deletion/orchestrator.ts";
import {
  LIST_MAX_PAGES,
  LIST_PAGE_LIMIT,
  createStorageAdapter,
  objectKeyParts,
} from "../supabase/functions/execute-project-deletion/storage.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const JOB = "11111111-1111-4111-8111-111111111111";
const ITEM_A = "22222222-2222-4222-8222-222222222221";
const ITEM_B = "22222222-2222-4222-8222-222222222222";
const PROJECT = "44444444-4444-4444-8444-444444444444";
const REQUEST = "55555555-5555-4555-8555-555555555555";
const SECRET = "SECRETPATH";

type Item = {
  id: string;
  status: "pending" | "copied" | "copy_failed" | "cleaned" | "cleanup_failed" | "source_missing";
  bucket: string;
  source: string;
  archive: string;
  token: string | null;
  until: number | null;
  retry: number;
  error: string | null;
};

type Job = {
  id: string;
  status: string;
  errorCode: string | null;
  projectId: string;
  requestId: string | null;
};

let failed = 0;
const fail = (name: string, detail: string) => {
  failed += 1;
  console.error(`FAIL ${name} ${detail}`);
};

const tokenFor = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;

class World {
  job: Job = {
    id: JOB,
    status: "archive_preparing",
    errorCode: null,
    projectId: PROJECT,
    requestId: REQUEST,
  };
  items: Item[] = [];
  objects = new Map<string, StorageObject>();
  now = 1_000_000;
  tokenSeq = 1;
  begins: Array<{ requestId: string | null; projectId: string | null }> = [];
  commits = 0;
  copyCalls = 0;
  removeCalls = 0;
  removeBuckets: string[] = [];
  removePaths: string[] = [];
  copyBatches = 0;
  cleanupBatches = 0;
  marks: string[] = [];
  events: string[] = [];
  mismatch = false;
  existing = true;
  copyMode: "ok" | "transient" | "permanent" | "missing" | "same_bucket" | "land_then_timeout" | "fatal-after-one" = "ok";
  confirmMode: "ok" | "fatal" | "timeout" = "ok";
  confirmCalls = 0;
  statMode: "map" | "hide" = "map";
  listMode: "map" | "absent" | "present" | "error" | "timeout" | "incomplete" = "map";
  listCalls = 0;
  listBuckets: string[] = [];
  listPaths: string[] = [];
  reappearAfterMissing = false;
  discardCalls = 0;
  removeMode: "ok" | "transient" | "permanent" | "missing" = "ok";
  markCopiedThrows = 0;
  crashAfterCommit = false;
  logs: string[] = [];

  summary(): Summary {
    const copied = this.items.filter((item) => item.status === "copied" || item.status === "cleaned" || item.status === "cleanup_failed").length;
    const cleaned = this.items.filter((item) => item.status === "cleaned").length;
    return {
      jobId: this.job.id,
      status: this.job.status,
      itemCount: this.items.length,
      copiedCount: copied,
      cleanedCount: cleaned,
      errorCode: this.job.errorCode,
    };
  }

  seed(ids: string[]) {
    this.items = ids.map((id) => ({
      id,
      status: "pending",
      bucket: "project-files",
      source: `${SECRET}/${id}`,
      archive: `jobs/${this.job.id}/${id}`,
      token: null,
      until: null,
      retry: 0,
      error: null,
    }));
    for (const item of this.items) {
      this.objects.set(`project-files\n${item.source}`, {
        size: 10,
        contentType: "image/png",
        hash: "abc",
        jobId: null,
        itemId: null,
      });
    }
  }
}

const claim = (world: World, item: Item): ClaimedItem => {
  item.token = tokenFor(world.tokenSeq);
  world.tokenSeq += 1;
  item.until = world.now + 120_000;
  return {
    itemId: item.id,
    claimToken: item.token,
    sourceBucket: item.bucket,
    sourceObjectPath: item.source,
    archiveObjectPath: item.archive,
  };
};

const own = (item: Item, token: string) => {
  if (item.token !== token || item.until == null || item.until <= worldNow(item)) {
    throw new Error("project_deletion_claim_lost");
  }
};

let activeNow = () => 0;
const worldNow = (_item: Item) => activeNow();

const dbFor = (world: World): DeletionDb => ({
  async begin(input) {
    world.begins.push(input);
    world.events.push("begin");
    if (world.mismatch) throw new Error("project_deletion_mismatch");
    if (!world.existing) throw new Error(`project_deletion_not_found ${SECRET}/missing`);
    return world.summary();
  },
  async summary() {
    return world.summary();
  },
  async copyBatch(_jobId, limit) {
    world.copyBatches += 1;
    world.events.push("copyBatch");
    if (limit < 1 || limit > 100) throw new Error("project_deletion_bad_input");
    if (world.job.status === "archive_failed_retryable") {
      world.job.status = "archive_preparing";
      world.job.errorCode = null;
    }
    if (world.job.status !== "archive_preparing") throw new Error("project_deletion_not_ready");
    return world.items
      .filter((item) => (item.status === "pending" || item.status === "copy_failed") && (item.until == null || item.until <= world.now))
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((item) => claim(world, item));
  },
  async markCopied(itemId, token) {
    const item = world.items.find((row) => row.id === itemId);
    if (!item) throw new Error("project_deletion_not_found");
    if (item.status === "copied") return;
    own(item, token);
    if (world.markCopiedThrows > 0) {
      world.markCopiedThrows -= 1;
      throw new Error("internal_error");
    }
    item.status = "copied";
    item.token = null;
    item.until = null;
    item.error = null;
    world.marks.push(`copied:${itemId}`);
  },
  async markCopyFailed(itemId, token, code) {
    const item = world.items.find((row) => row.id === itemId);
    if (!item) throw new Error("project_deletion_not_found");
    own(item, token);
    item.token = null;
    item.until = null;
    item.error = code;
    item.status = "copy_failed";
    if (["archive_source_missing", "archive_conflict", "archive_copy_failed", "bucket_rejected", "path_rejected"].includes(code)) {
      world.job.status = "failed_manual_review";
      world.job.errorCode = code;
      return;
    }
    item.retry += 1;
    if (item.retry >= 8) {
      world.job.status = "failed_manual_review";
      world.job.errorCode = "retry_exhausted";
    }
    world.marks.push(`copy_failed:${itemId}`);
  },
  async markSourceMissing(itemId, token) {
    const item = world.items.find((row) => row.id === itemId);
    if (!item) throw new Error("project_deletion_not_found");
    if (item.status === "source_missing") return;
    own(item, token);
    item.status = "source_missing";
    item.error = "source_missing";
    item.token = null;
    item.until = null;
    if (world.reappearAfterMissing) {
      world.objects.set(`${item.bucket}\n${item.source}`, {
        size: 10,
        contentType: "image/png",
        hash: "late",
        jobId: null,
        itemId: null,
      });
    }
    world.marks.push(`source_missing:${itemId}`);
  },
  async abortArchiveAttempt() {
    const paths = world.items.filter((item) => item.status === "copied").map((item) => item.archive);
    for (const item of world.items) {
      if (item.status === "copied") {
        item.status = "copy_failed";
        item.error = "archive_copy_failed";
      }
      item.token = null;
      item.until = null;
    }
    world.job.status = "archive_failed_retryable";
    world.job.errorCode = "archive_copy_failed";
    world.events.push("abort");
    return paths;
  },
  async finishArchive() {
    world.events.push("finishArchive");
    if (world.items.some((item) => item.status === "copy_failed")) {
      world.job.status = "archive_failed_retryable";
      world.job.errorCode = "storage_unavailable";
      return world.job.status;
    }
    if (world.items.some((item) => item.status === "pending")) {
      throw new Error("project_deletion_archive_incomplete");
    }
    world.job.status = "ready_for_database_delete";
    world.job.errorCode = null;
    return world.job.status;
  },
  async commit() {
    world.events.push("commit");
    if (["storage_cleanup_pending", "storage_cleanup_failed_retryable", "completed"].includes(world.job.status)) {
      return world.job.status;
    }
    if (world.job.status !== "ready_for_database_delete") throw new Error("project_deletion_not_ready");
    world.job.status = "storage_cleanup_pending";
    world.commits += 1;
    if (world.crashAfterCommit) throw new Error("internal_error");
    return world.job.status;
  },
  async cleanupBatch(_jobId, limit) {
    world.cleanupBatches += 1;
    world.events.push("cleanupBatch");
    if (world.job.status === "storage_cleanup_failed_retryable") {
      world.job.status = "storage_cleanup_pending";
      world.job.errorCode = null;
    }
    if (world.job.status !== "storage_cleanup_pending") throw new Error("project_deletion_not_ready");
    return world.items
      .filter((item) => (item.status === "copied" || item.status === "cleanup_failed" || item.status === "source_missing") && (item.until == null || item.until <= world.now))
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((item) => claim(world, item));
  },
  async markCleaned(itemId, token) {
    const item = world.items.find((row) => row.id === itemId);
    if (!item) throw new Error("project_deletion_not_found");
    if (item.status === "cleaned") return;
    own(item, token);
    item.status = "cleaned";
    item.token = null;
    item.until = null;
    world.marks.push(`cleaned:${itemId}`);
  },
  async markCleanupFailed(itemId, token, code) {
    const item = world.items.find((row) => row.id === itemId);
    if (!item) throw new Error("project_deletion_not_found");
    own(item, token);
    item.token = null;
    item.until = null;
    item.status = "cleanup_failed";
    item.error = code;
    if (code === "bucket_rejected" || code === "path_rejected") {
      world.job.status = "failed_manual_review";
      world.job.errorCode = code;
      return;
    }
    item.retry += 1;
    world.marks.push(`cleanup_failed:${itemId}`);
  },
  async finishCleanup() {
    world.events.push("finishCleanup");
    if (world.job.status === "completed") return "completed";
    if (world.items.some((item) => item.status !== "cleaned")) {
      world.job.status = "storage_cleanup_failed_retryable";
      world.job.errorCode = "storage_unavailable";
      return world.job.status;
    }
    world.job.status = "completed";
    world.job.errorCode = null;
    return "completed";
  },
});

const storageFor = (world: World): StoragePort => ({
  async stat(bucket, objectPath) {
    if (world.statMode === "hide") return null;
    return world.objects.get(`${bucket}\n${objectPath}`) ?? null;
  },
  async copy(args) {
    world.copyCalls += 1;
    if (args.destinationBucket !== ARCHIVE_BUCKET) throw new StorageOpError("permanent");
    if (world.copyMode === "transient") throw new StorageOpError("transient");
    if (world.copyMode === "permanent") throw new StorageOpError("permanent");
    if (world.copyMode === "fatal-after-one" && world.copyCalls > 1) throw new StorageOpError("fatal");
    if (world.copyMode === "missing" || !world.objects.has(`${args.sourceBucket}\n${args.sourcePath}`)) {
      throw new StorageOpError("missing");
    }
    const parts = args.destinationPath.split("/");
    const bucket = world.copyMode === "same_bucket" ? args.sourceBucket : ARCHIVE_BUCKET;
    world.objects.set(`${bucket}\n${args.destinationPath}`, {
      size: 10,
      contentType: "image/png",
      hash: "abc",
      jobId: parts[1] || null,
      itemId: parts[2] || null,
    });
    if (world.copyMode === "land_then_timeout") throw new StorageOpError("transient");
  },
  async confirmPresent(bucket, objectPath) {
    world.confirmCalls += 1;
    if (world.confirmMode === "fatal") throw new StorageOpError("fatal");
    if (world.confirmMode === "timeout") throw new StorageOpError("transient");
    return world.objects.has(`${bucket}\n${objectPath}`) ? "present" : "missing";
  },
  async confirmByListing(bucket, objectPath) {
    world.listCalls += 1;
    world.listBuckets.push(bucket);
    world.listPaths.push(objectPath);
    if (world.listMode === "error" || world.listMode === "incomplete") throw new StorageOpError("fatal");
    if (world.listMode === "timeout") throw new StorageOpError("transient");
    if (world.listMode === "absent") return "missing";
    if (world.listMode === "present") return "present";
    return world.objects.has(`${bucket}\n${objectPath}`) ? "present" : "missing";
  },
  async discardAttemptCopy(jobId, objectPath) {
    world.discardCalls += 1;
    const match = /^jobs\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/i.exec(objectPath);
    if (!match || match[1].toLowerCase() !== jobId.toLowerCase()) return;
    const foreign = objectPath.includes("foreign") || objectPath.includes("..");
    if (foreign) return;
    world.objects.delete(`${ARCHIVE_BUCKET}\n${objectPath}`);
  },
  async remove(bucket, objectPath) {
    world.removeCalls += 1;
    world.removeBuckets.push(bucket);
    world.removePaths.push(objectPath);
    if (bucket === ARCHIVE_BUCKET) throw new StorageOpError("permanent");
    if (world.removeMode === "transient") throw new StorageOpError("transient");
    if (world.removeMode === "permanent") throw new StorageOpError("permanent");
    if (world.removeMode === "missing") return "missing";
    world.objects.delete(`${bucket}\n${objectPath}`);
    return "deleted";
  },
});

const auth = (kind: "ok" | "unauthorized" | "forbidden"): AuthPort => ({
  async identify() {
    return kind;
  },
});

const call = async (
  world: World,
  body: unknown,
  options: {
    auth?: "ok" | "unauthorized" | "forbidden";
    method?: string;
    contentType?: string | null;
    raw?: string;
    timeBudgetMs?: number;
    authorization?: string;
  } = {},
) => {
  activeNow = () => world.now;
  const headers = new Headers();
  if (options.contentType !== null) headers.set("content-type", options.contentType ?? "application/json");
  headers.set("authorization", options.authorization ?? "Bearer eyJ.admin.jwt");
  const method = options.method ?? "POST";
  const response = await handleExecuteProjectDeletion(
    new Request("https://vizium-space.ru/functions/v1/execute-project-deletion", {
      method,
      headers,
      body: method === "GET" || method === "OPTIONS" ? undefined : options.raw ?? (body == null ? "" : JSON.stringify(body)),
    }),
    {
      auth: auth(options.auth ?? "ok"),
      db: dbFor(world),
      storage: storageFor(world),
      now: () => world.now,
      log: (event) => world.logs.push(event),
      timeBudgetMs: options.timeBudgetMs,
    },
  );
  const text = await response.text();
  const json = (response.headers.get("content-type") || "").includes("application/json");
  return { status: response.status, text, body: json && text ? JSON.parse(text) as Record<string, unknown> : {} };
};

const leaked = (value: string) =>
  value.includes(SECRET) || value.includes("eyJ") || value.includes("service_role") || value.includes("Bearer");

const expect = (name: string, ok: boolean, detail: string) => {
  if (!ok) fail(name, detail);
  else console.log(`OK ${name}`);
};

const staticSource = () => {
  const index = readFileSync(join(root, "supabase/functions/execute-project-deletion/index.ts"), "utf8");
  const storage = readFileSync(join(root, "supabase/functions/execute-project-deletion/storage.ts"), "utf8");
  const orchestrator = readFileSync(join(root, "supabase/functions/execute-project-deletion/orchestrator.ts"), "utf8");
  const deploy = readFileSync(join(root, ".github/workflows/deploy-ui.yml"), "utf8");
  const problems: string[] = [];
  if (!index.includes("cors") && !orchestrator.includes("rejectUnwantedRequest")) problems.push("cors");
  if (index.includes("Deno.serve") && /method === ["']GET["']/.test(index + orchestrator)) problems.push("get");
  if (!index.includes('rpc("begin_project_deletion"') && !index.includes('call(userDb, "begin_project_deletion"')) problems.push("begin-client");
  if (!index.includes('call(userDb, "commit_project_deletion"')) problems.push("commit-client");
  if (!index.includes('call(serviceDb, "project_deletion_copy_batch"')) problems.push("copy-service");
  if (index.includes("error.message")) problems.push("raw-error");
  const migrationAt = deploy.indexOf("20260925143000_project_deletion_jobs.sql");
  const selftestAt = deploy.indexOf("project-deletion-deploy-selftest.sql");
  const edgeAt = deploy.indexOf("Sync edge functions");
  if (!deploy.includes("execute-project-deletion")) problems.push("inventory");
  if (!storage.includes("destinationBucket !== ARCHIVE_BUCKET")) problems.push("dest-allow");
  if (!storage.includes('includes("://")')) problems.push("url-reject");
  if (!storage.includes('"/storage/v1/object/copy"')) problems.push("copy-endpoint");
  if (!storage.includes("destinationBucket: args.destinationBucket")) problems.push("dest-field");
  if (storage.includes(".copy(")) problems.push("sdk-copy");
  if (storage.includes("arrayBuffer(")) problems.push("buffered-download");
  if (storage.toLowerCase().includes("not found")) problems.push("message-missing");
  if (!index.includes('project_deletion_mark_item_source_missing')) problems.push("mark-missing");
  if (!index.includes('project_deletion_abort_archive_attempt')) problems.push("abort-attempt");
  if (!orchestrator.includes("confirmedHttpStatus")) problems.push("status-parser");
  const listAt = orchestrator.indexOf("args.storage.confirmByListing");
  const listSite = orchestrator.slice(listAt, listAt + 220);
  if (listAt < 0 || !listSite.includes("item.sourceBucket") || !listSite.includes("item.sourceObjectPath")) problems.push("list-target");
  if (!storage.includes("offset") || !storage.includes("LIST_MAX_PAGES")) problems.push("list-pages");
  if (storage.includes(".download(")) problems.push("buffered-download-call");
  const guardAt = deploy.indexOf("20260925180000_project_deletion_archive_guard.sql");
  if (!(migrationAt > 0 && guardAt > migrationAt && selftestAt > guardAt && edgeAt > selftestAt)) problems.push("deploy-order");
  return problems;
};

const problems = staticSource();
expect("static", problems.length === 0, problems.join(","));

const s1 = await call(new World(), { request_id: REQUEST }, { auth: "unauthorized" });
expect("1 no-jwt", s1.status === 401 && s1.body.error === "unauthorized" && !leaked(s1.text), `${s1.status} ${s1.text}`);

const world2 = new World();
world2.seed([ITEM_A]);
const s2 = await call(world2, { request_id: REQUEST }, { auth: "forbidden" });
expect("2 non-admin", s2.status === 403 && world2.copyCalls === 0 && world2.begins.length === 0 && world2.removeCalls === 0, s2.text);

const badBodies: unknown[] = [
  {},
  { request_id: REQUEST, project_id: PROJECT },
  { action: "continue" },
  { job_id: JOB, project_id: PROJECT },
  { job_id: JOB, action: "restart" },
  { request_id: REQUEST, bucket: "project-files" },
  { project_id: "not-a-uuid" },
];
let badOk = true;
for (const body of badBodies) {
  const result = await call(new World(), body);
  if (result.status !== 400 || result.body.error !== "invalid_request") badOk = false;
}
const malformed = await call(new World(), null, { raw: "{" });
const empty = await call(new World(), null, { raw: "" });
const typed = await call(new World(), { request_id: REQUEST }, { contentType: "text/plain" });
const options = await call(new World(), { request_id: REQUEST }, { method: "OPTIONS" });
const get = await call(new World(), { request_id: REQUEST }, { method: "GET" });
expect(
  "3 bad-body",
  badOk && malformed.status === 400 && empty.status === 400 && typed.status === 400 && options.status === 200 && get.status === 405,
  `malformed=${malformed.status} empty=${empty.status} type=${typed.status} options=${options.status} get=${get.status}`,
);

const world4 = new World();
world4.seed([ITEM_A]);
const s4 = await call(world4, { request_id: REQUEST }, { timeBudgetMs: 0 });
expect(
  "4 begin-request",
  s4.status === 200 && s4.body.job_id === JOB && world4.begins[0]?.requestId === REQUEST && world4.begins[0]?.projectId == null && world4.copyCalls === 0,
  s4.text,
);

const world5 = new World();
world5.job.requestId = null;
world5.seed([ITEM_A]);
const s5 = await call(world5, { project_id: PROJECT }, { timeBudgetMs: 0 });
expect("5 begin-direct", s5.status === 200 && world5.begins[0]?.projectId === PROJECT && world5.begins[0]?.requestId == null, s5.text);

const world6 = new World();
world6.mismatch = true;
const s6 = await call(world6, { request_id: REQUEST });
expect("6 mismatch", s6.status === 409 && s6.body.error === "request_project_mismatch" && world6.copyCalls === 0, s6.text);

const world7 = new World();
world7.seed([ITEM_A]);
const firstBegin = await call(world7, { project_id: PROJECT }, { timeBudgetMs: 0 });
const secondBegin = await call(world7, { project_id: PROJECT }, { timeBudgetMs: 0 });
expect("7 repeat-begin", firstBegin.body.job_id === secondBegin.body.job_id && world7.begins.length === 2 && world7.copyCalls === 0, `${firstBegin.body.job_id} ${secondBegin.body.job_id}`);

const world8 = new World();
world8.seed([ITEM_A, ITEM_B]);
const s8 = await call(world8, { request_id: REQUEST });
expect(
  "8 full-path",
  s8.status === 200
    && s8.body.status === "completed"
    && world8.commits === 1
    && world8.copyCalls === 2
    && world8.removeCalls === 2
    && world8.events.indexOf("begin") < world8.events.indexOf("copyBatch")
    && world8.events.indexOf("finishArchive") < world8.events.indexOf("commit")
    && world8.events.indexOf("commit") < world8.events.indexOf("cleanupBatch")
    && world8.events.includes("finishCleanup")
    && !world8.removeBuckets.includes(ARCHIVE_BUCKET)
    && !leaked(s8.text),
  `${s8.text} events=${world8.events.join(",")}`,
);

const world9 = new World();
world9.seed([ITEM_A]);
const missingSource = world9.items[0].source;
world9.objects.delete(`project-files\n${missingSource}`);
const foreign9 = "project-files\nforeign-owner/projects/other/COVER/keep";
world9.objects.set(foreign9, {
  size: 1,
  contentType: "image/png",
  hash: "f",
  jobId: null,
  itemId: null,
});
const s9 = await call(world9, { request_id: REQUEST });
expect(
  "9 source-missing",
  s9.status === 200
    && s9.body.status === "completed"
    && world9.commits === 1
    && world9.copyCalls === 0
    && world9.confirmCalls === 1
    && world9.listCalls === 0
    && world9.items[0].status === "cleaned"
    && world9.removeCalls === 1
    && world9.removePaths.length === 1
    && world9.removePaths[0] === missingSource
    && world9.removeBuckets.every((bucket) => bucket === "project-files")
    && !world9.objects.has(`project-files\n${missingSource}`)
    && world9.objects.has(foreign9)
    && !world9.objects.has(`${ARCHIVE_BUCKET}\n${world9.items[0].archive}`)
    && !leaked(s9.text),
  s9.text,
);

const world10 = new World();
world10.seed([ITEM_A]);
world10.copyMode = "transient";
const s10a = await call(world10, { request_id: REQUEST });
const failedItem = world10.items[0].id;
world10.copyMode = "ok";
world10.now += 120_000;
const s10b = await call(world10, { job_id: JOB, action: "continue" });
expect(
  "10 transient-retry",
  s10a.status === 503
    && s10a.body.error === "archive_copy_failed"
    && world10.commits === 1
    && s10b.body.status === "completed"
    && world10.marks.filter((mark) => mark === `copied:${failedItem}`).length === 1
    && world10.copyCalls === 4,
  `first=${s10a.status}/${s10a.body.error} commits=${world10.commits} copies=${world10.copyCalls} second=${s10b.body.status}`,
);

const world10p = new World();
world10p.seed([ITEM_A]);
world10p.copyMode = "permanent";
const s10p = await call(world10p, { request_id: REQUEST });
expect("10b permanent-once", s10p.status === 409 && world10p.copyCalls === 1 && world10p.commits === 0, `${s10p.status} copies=${world10p.copyCalls}`);

const world11 = new World();
world11.seed([ITEM_A]);
world11.objects.set(`${ARCHIVE_BUCKET}\n${world11.items[0].archive}`, {
  size: 10,
  contentType: "image/png",
  hash: "abc",
  jobId: JOB,
  itemId: ITEM_A,
});
const s11 = await call(world11, { job_id: JOB, action: "continue" });
expect("11 dest-resume", s11.body.status === "completed" && world11.copyCalls === 0 && world11.commits === 1, s11.text);

const world12 = new World();
world12.seed([ITEM_A]);
world12.objects.set(`${ARCHIVE_BUCKET}\n${world12.items[0].archive}`, {
  size: 99,
  contentType: "image/png",
  hash: "other",
  jobId: "99999999-9999-4999-8999-999999999999",
  itemId: ITEM_A,
});
const s12 = await call(world12, { job_id: JOB, action: "continue" });
expect("12 dest-conflict", s12.status === 409 && s12.body.error === "archive_conflict" && world12.copyCalls === 0 && world12.commits === 0, s12.text);

const world13 = new World();
world13.seed([ITEM_A]);
world13.markCopiedThrows = 1;
const s13a = await call(world13, { request_id: REQUEST });
world13.now += 120_000;
const copiesAfterCrash = world13.copyCalls;
const s13b = await call(world13, { job_id: JOB, action: "continue" });
expect(
  "13 resume-after-copy",
  s13a.status === 500
    && copiesAfterCrash === 1
    && world13.copyCalls === 1
    && s13b.body.status === "completed"
    && world13.commits === 1,
  `first=${s13a.status} copies=${world13.copyCalls} second=${s13b.body.status}`,
);

const world14 = new World();
world14.seed([ITEM_A]);
world14.crashAfterCommit = true;
const s14a = await call(world14, { request_id: REQUEST });
const copiesAtCommit = world14.copyCalls;
const batchesAtCommit = world14.copyBatches;
world14.crashAfterCommit = false;
const s14b = await call(world14, { job_id: JOB, action: "continue" });
expect(
  "14 resume-after-commit",
  s14a.status === 500
    && world14.job.status === "completed"
    && copiesAtCommit === 1
    && world14.copyCalls === copiesAtCommit
    && world14.copyBatches === batchesAtCommit
    && world14.begins.length === 1
    && s14b.body.status === "completed",
  `copies=${world14.copyCalls} batches=${world14.copyBatches} begins=${world14.begins.length} status=${s14b.body.status}`,
);

const world15 = new World();
world15.seed([ITEM_A]);
world15.removeMode = "missing";
const s15 = await call(world15, { request_id: REQUEST });
expect("15 cleanup-missing", s15.body.status === "completed" && world15.removeCalls === 1, s15.text);

const world16 = new World();
world16.seed([ITEM_A]);
world16.removeMode = "transient";
const s16a = await call(world16, { request_id: REQUEST });
world16.removeMode = "ok";
world16.now += 120_000;
const s16b = await call(world16, { job_id: JOB, action: "continue" });
expect(
  "16 cleanup-transient",
  s16a.status === 503 && s16a.body.error === "storage_cleanup_retryable" && s16b.body.status === "completed" && world16.removeCalls === 4,
  `first=${s16a.status}/${s16a.body.error} removes=${world16.removeCalls} second=${s16b.body.status}`,
);

const world17 = new World();
world17.job.status = "completed";
const s17 = await call(world17, { job_id: JOB, action: "continue" });
expect("17 completed-replay", s17.status === 200 && s17.body.status === "completed" && world17.copyCalls === 0 && world17.removeCalls === 0, s17.text);

const world18 = new World();
world18.job.status = "failed_manual_review";
world18.job.errorCode = "archive_conflict";
world18.seed([ITEM_A]);
const s18 = await call(world18, { job_id: JOB, action: "continue" });
expect("18 manual-replay", s18.status === 409 && world18.copyCalls === 0 && world18.removeCalls === 0 && world18.copyBatches === 0, s18.text);

const world19 = new World();
world19.seed([ITEM_A]);
const [p19a, p19b] = await Promise.all([
  call(world19, { job_id: JOB, action: "continue" }),
  call(world19, { job_id: JOB, action: "continue" }),
]);
expect(
  "19 parallel-workers",
  world19.copyCalls === 1 && [p19a.status, p19b.status].sort().join(",") === "200,409",
  `copies=${world19.copyCalls} statuses=${p19a.status},${p19b.status}`,
);

const world20 = new World();
world20.seed([ITEM_A]);
world20.items[0].token = tokenFor(50);
world20.items[0].until = world20.now + 120_000;
const s20a = await call(world20, { job_id: JOB, action: "continue" });
const copiesWhileLeased = world20.copyCalls;
world20.now += 120_000;
const s20b = await call(world20, { job_id: JOB, action: "continue" });
expect(
  "20 lease-expiry",
  s20a.status === 409 && copiesWhileLeased === 0 && s20b.body.status === "completed" && world20.copyCalls === 1,
  `first=${s20a.status} second=${s20b.body.status} copies=${world20.copyCalls}`,
);

const world21 = new World();
world21.seed([ITEM_A]);
world21.items[0].bucket = "avatars";
const s21 = await call(world21, { job_id: JOB, action: "continue" });
expect("21 unknown-bucket", s21.status === 409 && s21.body.error === "bucket_rejected" && world21.copyCalls === 0 && world21.listCalls === 0 && world21.removeCalls === 0, s21.text);

const world22 = new World();
world22.existing = false;
const s22 = await call(world22, { project_id: PROJECT });
expect("22 path-not-leaked", s22.status === 404 && !s22.text.includes(SECRET) && !world22.logs.join("\n").includes(SECRET), s22.text);

const world23 = new World();
world23.seed([ITEM_A, ITEM_B]);
const s23 = await call(world23, { request_id: REQUEST }, { timeBudgetMs: 0 });
expect(
  "23 time-budget",
  s23.status === 200 && s23.body.continue_required === true && s23.body.error === "continue_required" && world23.copyCalls === 0,
  s23.text,
);

const world24 = new World();
world24.seed([ITEM_A]);
const s24 = await call(world24, { request_id: REQUEST }, { authorization: "Bearer eyJ.service_role.secret" });
const joined = `${s24.text}\n${world24.logs.join("\n")}`;
expect("24 logs-redacted", s24.body.status === "completed" && !leaked(joined), joined);

const world25 = new World();
world25.seed([ITEM_A]);
world25.copyMode = "same_bucket";
const sameSource = `project-files\n${world25.items[0].source}`;
const sameArchive = world25.items[0].archive;
const s25 = await call(world25, { request_id: REQUEST });
expect(
  "25 same-bucket-copy",
  s25.status === 409
    && s25.body.error === "archive_copy_failed"
    && world25.items[0].status === "copy_failed"
    && world25.job.status === "failed_manual_review"
    && world25.commits === 0
    && world25.removeCalls === 0
    && world25.objects.has(sameSource)
    && world25.objects.has(`project-files\n${sameArchive}`)
    && !world25.objects.has(`${ARCHIVE_BUCKET}\n${sameArchive}`)
    && !s25.text.includes("jobs/"),
  `${s25.status} ${s25.body.error} status=${world25.job.status}`,
);

const world26 = new World();
world26.seed([ITEM_A]);
const chatSource = world26.items[0].source;
world26.objects.delete(`project-files\n${chatSource}`);
world26.items[0].bucket = "chat-attachments";
world26.objects.set(`chat-attachments\n${chatSource}`, {
  size: 10,
  contentType: "image/png",
  hash: "abc",
  jobId: null,
  itemId: null,
});
const s26 = await call(world26, { request_id: REQUEST });
expect(
  "26 chat-to-archive",
  s26.body.status === "completed"
    && world26.objects.has(`${ARCHIVE_BUCKET}\n${world26.items[0].archive}`)
    && !world26.objects.has(`chat-attachments\n${world26.items[0].archive}`)
    && world26.commits === 1,
  s26.text,
);

const world27 = new World();
world27.seed([ITEM_A]);
world27.copyMode = "land_then_timeout";
const s27 = await call(world27, { request_id: REQUEST });
const archiveCopies = [...world27.objects.keys()].filter((key) => key.startsWith(`${ARCHIVE_BUCKET}\n`));
expect(
  "27 timeout-after-upload",
  s27.body.status === "completed"
    && world27.copyCalls === 3
    && archiveCopies.length === 1
    && world27.commits === 1
    && !world27.objects.has(`project-files\n${world27.items[0].source}`),
  `status=${s27.body.status} copies=${world27.copyCalls} archives=${archiveCopies.length}`,
);

const world28 = new World();
world28.seed([ITEM_A]);
world28.copyMode = "permanent";
const writeSource = `project-files\n${world28.items[0].source}`;
const s28 = await call(world28, { request_id: REQUEST });
expect(
  "28 write-keeps-source",
  s28.status === 409 && world28.commits === 0 && world28.removeCalls === 0 && world28.objects.has(writeSource),
  `${s28.status} commits=${world28.commits}`,
);

const world29 = new World();
world29.seed([ITEM_A, ITEM_B]);
world29.objects.delete(`project-files\n${world29.items[1].source}`);
const s29 = await call(world29, { request_id: REQUEST });
const archives29 = [...world29.objects.keys()].filter((key) => key.startsWith(`${ARCHIVE_BUCKET}\n`));
expect(
  "29 copied-plus-missing",
  s29.status === 200
    && s29.body.status === "completed"
    && world29.commits === 1
    && archives29.length === 1
    && world29.items.filter((item) => item.status === "cleaned").length === 2
    && world29.removeCalls === 2
    && world29.removePaths.includes(world29.items[1].source)
    && !world29.objects.has(`project-files\n${world29.items[1].source}`)
    && !leaked(s29.text),
  `${s29.text} archives=${archives29.length}`,
);

const world30 = new World();
world30.seed([ITEM_A]);
world30.copyMode = "missing";
const racedSource = `project-files\n${world30.items[0].source}`;
const foreign30 = "project-files\nforeign-owner/projects/other/COVER/late";
world30.objects.set(foreign30, {
  size: 1,
  contentType: "image/png",
  hash: "f",
  jobId: null,
  itemId: null,
});
const s30 = await call(world30, { request_id: REQUEST });
expect(
  "30 manifest-download-race",
  s30.status === 200
    && s30.body.status === "completed"
    && world30.commits === 1
    && world30.copyCalls === 1
    && world30.items[0].status === "cleaned"
    && world30.removeCalls === 1
    && world30.removePaths.length === 1
    && world30.removePaths[0] === world30.items[0].source
    && !world30.objects.has(racedSource)
    && world30.objects.has(foreign30)
    && !world30.objects.has(`${ARCHIVE_BUCKET}\n${world30.items[0].archive}`),
  s30.text,
);

const world31 = new World();
world31.seed([ITEM_A, ITEM_B]);
world31.copyMode = "fatal-after-one";
const keptA = `project-files\n${world31.items[0].source}`;
const keptB = `project-files\n${world31.items[1].source}`;
const s31 = await call(world31, { request_id: REQUEST });
expect(
  "31 fatal-rolls-back-copies",
  s31.status === 503
    && s31.body.error === "archive_copy_failed"
    && s31.body.continue_required === true
    && world31.commits === 0
    && world31.job.status === "archive_failed_retryable"
    && world31.items[0].status === "copy_failed"
    && world31.items[1].status === "pending"
    && world31.objects.has(keptA)
    && world31.objects.has(keptB)
    && !world31.objects.has(`${ARCHIVE_BUCKET}\n${world31.items[0].archive}`)
    && !world31.objects.has(`${ARCHIVE_BUCKET}\n${world31.items[1].archive}`)
    && !leaked(s31.text),
  `${s31.status} ${s31.body.error} job=${world31.job.status}`,
);

const sdk = (row: Record<string, unknown>) => ({ __isStorageError: true, name: "StorageApiError", ...row });
expect(
  "32 404-any-text",
  storageFailureKind(sdk({ status: 404, message: "Object not found" })) === "missing"
    && storageFailureKind(sdk({ status: 404, message: "The resource was not found" })) === "missing"
    && storageFailureKind(sdk({ message: "Object not found" })) === "fatal",
  "text must not decide",
);
expect(
  "33 string-404",
  storageFailureKind(sdk({ status: "404", message: "no" })) === "missing"
    && storageFailureKind(sdk({ status: "404 ", message: "x" })) === "fatal"
    && confirmedHttpStatus(sdk({ status: "404abc" })) == null,
  "string status",
);
expect(
  "34 nested-404",
  storageFailureKind({
    __isStorageError: true,
    name: "StorageUnknownError",
    originalError: { statusCode: "404", message: "missing" },
  }) === "missing",
  "nested",
);
expect(
  "35 outer-403-wins",
  storageFailureKind(sdk({ status: 403, originalError: { status: 404 } })) === "fatal"
    && confirmedHttpStatus(sdk({ status: 403, originalError: { status: 404 } })) === 403
    && storageFailureKind({ status: 404, message: "Object not found" }) === "fatal",
  "forge",
);
expect(
  "36 fatal-statuses",
  [401, 409, 429, 500, 503].every((status) => storageFailureKind(status) === "fatal")
    && storageFailureKind(new TypeError("Failed to fetch")) === "fatal"
    && storageFailureKind({ name: "TimeoutError", message: "timed out" }) === "fatal"
    && storageFailureKind({ name: "AbortError", message: "aborted" }) === "fatal",
  "fatal class",
);

const world37 = new World();
world37.seed([ITEM_A]);
world37.objects.delete(`project-files\n${world37.items[0].source}`);
world37.removeMode = "permanent";
const s37a = await call(world37, { request_id: REQUEST });
const failedItem37 = world37.items[0].id;
const failedStatus37 = world37.items[0].status;
const failedJob37 = world37.job.status;
world37.removeMode = "ok";
world37.now += 120_000;
const s37b = await call(world37, { job_id: JOB, action: "continue" });
expect(
  "37 missing-cleanup-retry",
  s37a.status === 503
    && s37a.body.error === "storage_cleanup_retryable"
    && s37a.body.continue_required === true
    && world37.commits === 1
    && failedStatus37 === "cleanup_failed"
    && failedJob37 === "storage_cleanup_failed_retryable"
    && world37.begins.length === 1
    && s37b.status === 200
    && s37b.body.status === "completed"
    && world37.commits === 1
    && world37.items.length === 1
    && world37.items[0].id === failedItem37
    && world37.items[0].status === "cleaned"
    && world37.removeCalls === 2
    && world37.removePaths.every((objectPath) => objectPath === world37.items[0].source)
    && !world37.objects.has(`${ARCHIVE_BUCKET}\n${world37.items[0].archive}`)
    && !leaked(s37b.text),
  `first=${s37a.status}/${s37a.body.error} job=${failedJob37} second=${s37b.status}/${s37b.body.status} removes=${world37.removeCalls}`,
);

const world38 = new World();
world38.seed([ITEM_A]);
world38.job.status = "storage_cleanup_pending";
world38.items[0].status = "source_missing";
world38.items[0].source = `../${SECRET}`;
const planted38 = `project-files\n${SECRET}/stay`;
world38.objects.set(planted38, {
  size: 1,
  contentType: "image/png",
  hash: "f",
  jobId: null,
  itemId: null,
});
const s38 = await call(world38, { job_id: JOB, action: "continue" });
expect(
  "38 traversal-not-removed",
  s38.status === 409
    && s38.body.error === "job_manual_review"
    && world38.job.errorCode === "path_rejected"
    && world38.removeCalls === 0
    && world38.commits === 0
    && world38.objects.has(planted38)
    && !leaked(s38.text),
  s38.text,
);

const hideMissing = (world: World) => {
  world.objects.delete(`project-files\n${world.items[0].source}`);
  world.confirmMode = "fatal";
};

const world39 = new World();
world39.seed([ITEM_A]);
hideMissing(world39);
const s39 = await call(world39, { request_id: REQUEST });
const archives39 = [...world39.objects.keys()].filter((key) => key.startsWith(`${ARCHIVE_BUCKET}\n`));
expect(
  "39 unknown-download-list-absent",
  s39.status === 200
    && s39.body.status === "completed"
    && world39.commits === 1
    && world39.copyCalls === 0
    && world39.confirmCalls === 1
    && world39.listCalls === 1
    && world39.listBuckets[0] === "project-files"
    && world39.listPaths[0] === world39.items[0].source
    && world39.items[0].status === "cleaned"
    && world39.marks.filter((mark) => mark.startsWith("source_missing:")).length === 1
    && archives39.length === 0
    && world39.removeCalls === 1
    && !leaked(s39.text),
  `status=${s39.status} commits=${world39.commits} copies=${world39.copyCalls} lists=${world39.listCalls}`,
);

const world40 = new World();
world40.seed([ITEM_A]);
world40.statMode = "hide";
world40.confirmMode = "fatal";
const kept40 = `project-files\n${world40.items[0].source}`;
const s40 = await call(world40, { request_id: REQUEST });
expect(
  "40 unknown-download-object-present",
  s40.status === 503
    && s40.body.error === "archive_copy_failed"
    && s40.body.continue_required === true
    && world40.commits === 0
    && world40.copyCalls === 0
    && world40.listCalls === 1
    && world40.job.status === "archive_failed_retryable"
    && world40.job.errorCode === "archive_copy_failed"
    && world40.items[0].status === "pending"
    && world40.items[0].error == null
    && world40.objects.has(kept40)
    && !world40.objects.has(`${ARCHIVE_BUCKET}\n${world40.items[0].archive}`)
    && !leaked(s40.text),
  `status=${s40.status} job=${world40.job.status} item=${world40.items[0].status}`,
);

const world40t = new World();
world40t.seed([ITEM_A]);
world40t.statMode = "hide";
world40t.confirmMode = "timeout";
const s40t = await call(world40t, { request_id: REQUEST });
expect(
  "40b timeout-download-object-present",
  s40t.status === 503
    && s40t.body.continue_required === true
    && world40t.commits === 0
    && world40t.items[0].status === "copy_failed"
    && world40t.items[0].error === "storage_unavailable"
    && world40t.job.status === "archive_failed_retryable"
    && world40t.objects.has(`project-files\n${world40t.items[0].source}`)
    && !leaked(s40t.text),
  `status=${s40t.status} error=${world40t.items[0].error}`,
);

for (const [name, mode] of [
  ["41 list-error", "error"],
  ["41b list-timeout", "timeout"],
  ["41c list-incomplete", "incomplete"],
] as const) {
  const world = new World();
  world.seed([ITEM_A]);
  hideMissing(world);
  world.listMode = mode;
  const result = await call(world, { request_id: REQUEST });
  expect(
    name,
    result.status === 503
      && result.body.error === "archive_copy_failed"
      && result.body.continue_required === true
      && world.commits === 0
      && world.copyCalls === 0
      && world.listCalls === 1
      && world.items[0].status === "copy_failed"
      && world.items[0].error === "storage_unavailable"
      && world.job.status === "archive_failed_retryable"
      && world.begins.length === 1
      && !world.objects.has(`${ARCHIVE_BUCKET}\n${world.items[0].archive}`)
      && !leaked(result.text),
    `status=${result.status} item=${world.items[0].status} job=${world.job.status}`,
  );
}

const world42 = new World();
world42.seed([ITEM_A]);
hideMissing(world42);
world42.job.status = "archive_failed_retryable";
world42.job.errorCode = "archive_copy_failed";
const s42 = await call(world42, { job_id: JOB, action: "continue" });
expect(
  "42 continue-same-retryable-job",
  s42.status === 200
    && s42.body.job_id === JOB
    && s42.body.status === "completed"
    && world42.begins.length === 0
    && !world42.events.includes("begin")
    && world42.commits === 1
    && world42.items.length === 1
    && world42.items[0].status === "cleaned"
    && world42.marks.filter((mark) => mark.startsWith("source_missing:")).length === 1
    && world42.copyCalls === 0
    && ![...world42.objects.keys()].some((key) => key.startsWith(`${ARCHIVE_BUCKET}\n`))
    && !leaked(s42.text),
  `status=${s42.status} begins=${world42.begins.length} commits=${world42.commits}`,
);

const world43 = new World();
world43.seed([ITEM_A]);
hideMissing(world43);
const [p43a, p43b] = await Promise.all([
  call(world43, { job_id: JOB, action: "continue" }),
  call(world43, { job_id: JOB, action: "continue" }),
]);
expect(
  "43 parallel-continue",
  world43.commits === 1
    && world43.copyCalls === 0
    && world43.items.length === 1
    && world43.marks.filter((mark) => mark.startsWith("source_missing:")).length === 1
    && [p43a.status, p43b.status].sort().join(",") === "200,409"
    && !leaked(p43a.text)
    && !leaked(p43b.text),
  `commits=${world43.commits} marks=${world43.marks.join(",")} statuses=${p43a.status},${p43b.status}`,
);

const world44 = new World();
world44.seed([ITEM_A, ITEM_B]);
world44.objects.delete(`project-files\n${world44.items[1].source}`);
world44.confirmMode = "fatal";
const s44 = await call(world44, { request_id: REQUEST });
const archives44 = [...world44.objects.keys()].filter((key) => key.startsWith(`${ARCHIVE_BUCKET}\n`));
expect(
  "44 copied-plus-listed-missing",
  s44.status === 200
    && s44.body.status === "completed"
    && world44.commits === 1
    && archives44.length === 1
    && world44.items.every((item) => item.status === "cleaned")
    && world44.marks.filter((mark) => mark.startsWith("copied:")).length === 1
    && world44.marks.filter((mark) => mark.startsWith("source_missing:")).length === 1
    && world44.copyCalls === 1
    && !leaked(s44.text),
  `status=${s44.status} archives=${archives44.length} copies=${world44.copyCalls}`,
);

const world45 = new World();
world45.seed([ITEM_A]);
hideMissing(world45);
world45.reappearAfterMissing = true;
const source45 = world45.items[0].source;
const s45 = await call(world45, { request_id: REQUEST });
expect(
  "45 reappear-after-absence",
  s45.status === 200
    && s45.body.status === "completed"
    && world45.commits === 1
    && world45.copyCalls === 0
    && world45.removeCalls === 1
    && world45.removePaths[0] === source45
    && world45.items[0].status === "cleaned"
    && !world45.objects.has(`project-files\n${source45}`)
    && !world45.objects.has(`${ARCHIVE_BUCKET}\n${world45.items[0].archive}`)
    && !leaked(s45.text),
  `status=${s45.status} removes=${world45.removeCalls}`,
);

const world46 = new World();
world46.seed([ITEM_A]);
world46.items[0].source = `../${SECRET}`;
world46.confirmMode = "fatal";
const s46 = await call(world46, { job_id: JOB, action: "continue" });
expect(
  "46 traversal-not-listed",
  s46.status === 409
    && s46.body.error === "path_rejected"
    && world46.confirmCalls === 0
    && world46.listCalls === 0
    && world46.copyCalls === 0
    && world46.commits === 0
    && world46.removeCalls === 0
    && !leaked(s46.text),
  `status=${s46.status} lists=${world46.listCalls}`,
);

const listingAdapter = (
  list: (bucket: string, folder: string, limit: number, offset: number) => Promise<{ data: { name: string }[] | null; error: unknown }>,
) => createStorageAdapter({
  storage: {
    from(bucket: string) {
      return {
        list: (folder: string, options: { limit?: number; offset?: number }) =>
          list(bucket, folder, options.limit ?? 0, options.offset ?? 0),
        remove: () => Promise.resolve({ data: [], error: null }),
      };
    },
  },
} as never, {
  url: "https://storage.local",
  serviceKey: "local-test",
  fetch: async () => new Response(null, { status: 500 }),
});

const listedTarget = "owner/projects/one/VISUALIZATIONS/exact.png";
const listedFolder = "owner/projects/one/VISUALIZATIONS";
let pageCalls = 0;
const secondPage = await listingAdapter(async (bucket, folder, _limit, offset) => {
  pageCalls += 1;
  if (bucket !== "project-files" || folder !== listedFolder) return { data: [{ name: "exact.png" }], error: null };
  if (offset === 0) {
    return { data: Array.from({ length: LIST_PAGE_LIMIT }, (_, index) => ({ name: `other-${index}.png` })), error: null };
  }
  return { data: [{ name: "exact.png.bak" }, { name: "exact.png" }], error: null };
}).confirmByListing("project-files", listedTarget, 1_000);
expect("47 object-on-second-page", secondPage === "present" && pageCalls === 2, `presence=${secondPage} pages=${pageCalls}`);

const similarCalls: string[] = [];
const similar = await listingAdapter(async (bucket, folder) => {
  similarCalls.push(`${bucket}:${folder}`);
  return { data: [{ name: "exact.png.bak" }, { name: "exact.png.old" }], error: null };
}).confirmByListing("project-files", listedTarget, 1_000);
expect(
  "48 similar-name",
  similar === "missing" && similarCalls.length === 1 && similarCalls[0] === `project-files:${listedFolder}`,
  `presence=${similar} calls=${similarCalls.length}`,
);

let foreignLists = 0;
let foreignThrew = false;
try {
  await listingAdapter(async () => {
    foreignLists += 1;
    return { data: [], error: null };
  }).confirmByListing("avatars", listedTarget, 1_000);
} catch (error) {
  foreignThrew = error instanceof StorageOpError && error.kind === "permanent";
}
let traversalLists = 0;
let traversalThrew = false;
try {
  await listingAdapter(async () => {
    traversalLists += 1;
    return { data: [], error: null };
  }).confirmByListing("project-files", "../exact.png", 1_000);
} catch (error) {
  traversalThrew = error instanceof StorageOpError;
}
expect(
  "49 other-bucket-and-traversal",
  foreignThrew && foreignLists === 0 && traversalThrew && traversalLists === 0 && objectKeyParts("../exact.png") == null,
  `foreign=${foreignThrew}/${foreignLists} traversal=${traversalThrew}/${traversalLists}`,
);

let incompletePages = 0;
let incompleteThrew = false;
try {
  await listingAdapter(async () => {
    incompletePages += 1;
    return {
      data: Array.from({ length: LIST_PAGE_LIMIT }, (_, index) => ({ name: `page-${incompletePages}-${index}.png` })),
      error: null,
    };
  }).confirmByListing("project-files", listedTarget, 1_000);
} catch (error) {
  incompleteThrew = error instanceof StorageOpError && error.kind === "fatal";
}
expect(
  "50 incomplete-pagination",
  incompleteThrew && incompletePages === LIST_MAX_PAGES,
  `threw=${incompleteThrew} pages=${incompletePages}`,
);

let timeoutThrew = false;
try {
  await listingAdapter(() => new Promise(() => undefined)).confirmByListing("project-files", listedTarget, 20);
} catch (error) {
  timeoutThrew = error instanceof StorageOpError && error.kind === "transient";
}
expect("51 list-timeout-adapter", timeoutThrew, `threw=${timeoutThrew}`);

const refusedStatuses = [401, 403, 409, 429, 500, 404];
let refused = 0;
for (const status of refusedStatuses) {
  try {
    await listingAdapter(async () => ({
      data: null,
      error: { __isStorageError: true, name: "StorageApiError", status, message: "hidden" },
    })).confirmByListing("project-files", listedTarget, 1_000);
  } catch (error) {
    if (error instanceof StorageOpError && error.kind !== "missing") refused += 1;
  }
}
let malformedRows = 0;
for (const data of [null, [{ name: "" }], [{ name: "nested/exact.png" }]]) {
  try {
    await listingAdapter(async () => ({ data, error: null })).confirmByListing("project-files", listedTarget, 1_000);
  } catch (error) {
    if (error instanceof StorageOpError && error.kind === "fatal") malformedRows += 1;
  }
}
expect(
  "52 list-errors-are-not-absence",
  refused === refusedStatuses.length && malformedRows === 3,
  `refused=${refused} malformed=${malformedRows}`,
);

if (failed) {
  console.error(`project-deletion-edge-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("project-deletion-edge-selftest OK");
