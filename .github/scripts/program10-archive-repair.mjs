/**
 * Program 10 bridge for one archive repair.
 * Job id is read from a mode-600 file. The service-role key is read from the
 * Edge container environment and is never printed or placed in argv.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  createLiveStorage,
  evaluateRepair,
  loadRepairSnapshot,
} from "../../scripts/project-deletion-archive-repair.mjs";

export const CONFIRM_PHRASE = "CONFIRM PROJECT DELETION ARCHIVE REPAIR";
export const MAX_ATTESTATION_AGE_SECONDS = 30 * 60;
export const PUBLIC_API = "https://api.vizium-space.ru";

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{40}$/;

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function itemFingerprint(snapshot) {
  const items = [...snapshot.items].map((item) => ({
    status: item.status,
    sourceBucket: item.sourceBucket,
    strayCount: item.strayCount,
    strayBytes: item.strayBytes ?? null,
    destinationPresent: item.destinationPresent === true,
    originalPresent: item.originalPresent === true,
    archivePathHash: sha256(String(item.archivePath)),
    itemIdHash: sha256(String(item.itemId)),
  })).sort((left, right) => left.itemIdHash.localeCompare(right.itemIdHash));
  return sha256(JSON.stringify({
    jobStatus: snapshot.jobStatus,
    archiveStatus: snapshot.archiveStatus,
    projectPresent: snapshot.projectPresent === true,
    items,
  }));
}

export function assertOpsIdle(state) {
  if (state.backup === "active" || state.backup === "activating") return { ok: false, code: "busy_backup" };
  if (state.restore === "active" || state.restore === "activating") return { ok: false, code: "busy_restore" };
  if (state.deploy === "active") return { ok: false, code: "busy_deploy" };
  if ((state.workers ?? 1) > 1) return { ok: false, code: "busy_runner" };
  return { ok: true, code: "idle" };
}

export function buildAttestation({ jobId, gitSha, snapshot, now, readiness, discovered = false }) {
  const plan = evaluateRepair(snapshot);
  if (!plan.ok) return plan;
  if (readiness !== "ok") return { ok: false, code: "readiness" };
  if (!SHA.test(gitSha)) return { ok: false, code: "sha" };
  if (!JOB_ID.test(jobId)) return { ok: false, code: "job_required" };
  if (discovered && (!Number.isInteger(snapshot.archiveCount) || snapshot.archiveCount < 1)) {
    return { ok: false, code: "discover_archive" };
  }
  return {
    ok: true,
    code: "dry_run",
    jobs: 1,
    archives: 1,
    attestation: {
      job_id_sha256: sha256(jobId),
      git_sha: gitSha,
      fingerprint: itemFingerprint(snapshot),
      created_at: now,
      max_age_seconds: MAX_ATTESTATION_AGE_SECONDS,
      readiness: "ok",
      ...(discovered ? {
        discovered_unique_candidate: true,
        job_count: 1,
        archive_count: snapshot.archiveCount,
      } : {}),
    },
    items: plan.items,
    destinations: plan.destinations,
    strays: plan.strays,
    originals: 0,
    projects: 0,
    removed: 0,
    dbWrites: 0,
  };
}

export function verifyAttestation({ attestation, jobId, gitSha, snapshot, now, confirm, requireDiscovered = false }) {
  if (!attestation || typeof attestation !== "object") return { ok: false, code: "attestation_missing" };
  if (requireDiscovered && attestation.discovered_unique_candidate !== true) return { ok: false, code: "attestation_missing" };
  if (attestation.max_age_seconds !== MAX_ATTESTATION_AGE_SECONDS) return { ok: false, code: "attestation_expired" };
  if (requireDiscovered) {
    if (attestation.job_count !== 1) return { ok: false, code: "discover_ambiguous" };
    if (!Number.isInteger(attestation.archive_count) || attestation.archive_count !== snapshot.archiveCount) {
      return { ok: false, code: "discover_archive" };
    }
  }
  if (confirm !== CONFIRM_PHRASE) return { ok: false, code: "confirm_required" };
  if (attestation.job_id_sha256 !== sha256(jobId)) return { ok: false, code: "job_hash" };
  if (attestation.git_sha !== gitSha) return { ok: false, code: "sha" };
  if (attestation.fingerprint !== itemFingerprint(snapshot)) return { ok: false, code: "fingerprint" };
  if (attestation.readiness !== "ok") return { ok: false, code: "readiness" };
  if (!Number.isInteger(attestation.created_at)) return { ok: false, code: "attestation_time" };
  const age = now - attestation.created_at;
  if (age < 0 || age > MAX_ATTESTATION_AGE_SECONDS) return { ok: false, code: "attestation_expired" };
  const raw = JSON.stringify(attestation);
  if (raw.includes(jobId) || /jobs\//.test(raw)) return { ok: false, code: "attestation_leaks" };
  return { ok: true, code: "attestation_ok" };
}

export async function applySequential(snapshot, storage) {
  const plan = evaluateRepair(snapshot);
  if (!plan.ok) return plan;
  const items = [...snapshot.items].sort((left, right) => left.sourceBucket.localeCompare(right.sourceBucket));
  let removed = 0;
  let marked = false;
  const mutationFlag = process.env.PROGRAM10_REPAIR_MUTATION_FLAG || "";
  for (const item of items) {
    if (!marked && mutationFlag) {
      writeFileSync(mutationFlag, "1", { mode: 0o600 });
      marked = true;
    }
    await storage.copyStray(item);
    const verified = await storage.statDestination(item);
    const sizeMismatch = typeof verified?.bytes === "number"
      && typeof item.strayBytes === "number"
      && verified.bytes !== item.strayBytes;
    if (!verified || sizeMismatch) {
      return { ok: false, code: "destination_unverified", removed, dbWrites: 0, jobs: 1, archives: 1, items: 2, destinations: removed + 1, strays: 2 - removed };
    }
    await storage.removeStray(item);
    removed += 1;
  }
  return { ok: true, code: "repaired", jobs: 1, archives: 1, items: 2, destinations: 2, strays: 0, removed, dbWrites: 0 };
}

export function resultLine(result) {
  const line = [
    "RESULT",
    `code=${result.code}`,
    `jobs=${result.jobs ?? 0}`,
    `archives=${result.archives ?? 0}`,
    `items=${result.items ?? 0}`,
    `destinations=${result.destinations ?? 0}`,
    `strays=${result.strays ?? 0}`,
    `originals=${result.originals ?? 0}`,
    `projects=${result.projects ?? 0}`,
    `db_writes=${result.dbWrites ?? 0}`,
    `removed=${result.removed ?? 0}`,
  ].join(" ");
  if (!/^RESULT code=[a-z0-9_]+ jobs=\d+ archives=\d+ items=\d+ destinations=\d+ strays=\d+ originals=\d+ projects=\d+ db_writes=\d+ removed=\d+$/.test(line)) {
    throw new Error("output_rejected");
  }
  return line;
}

export const DISCOVERY_SQL = `
SELECT json_build_object(
  'jobs', COALESCE((
    SELECT json_agg(json_build_object(
      'id', j.id,
      'status', j.status,
      'deletion_request_id', j.deletion_request_id,
      'error_code', j.error_code,
      'archive_id', j.archive_id,
      'project_present', EXISTS (SELECT 1 FROM public.projects p WHERE p.id = j.project_id)
    ))
    FROM public.project_deletion_jobs j
  ), '[]'::json),
  'items', COALESCE((
    SELECT json_agg(json_build_object(
      'id', i.id,
      'job_id', i.job_id,
      'status', i.status,
      'source_bucket', i.source_bucket,
      'source_object_path', i.source_object_path,
      'archive_object_path', i.archive_object_path
    ))
    FROM public.project_deletion_job_items i
  ), '[]'::json),
  'archives', COALESCE((
    SELECT json_agg(json_build_object(
      'id', a.id,
      'kind', a.kind,
      'status', a.status
    ))
    FROM public.deletion_archives a
  ), '[]'::json),
  'objects', COALESCE((
    SELECT json_agg(json_build_object('bucket_id', o.bucket_id, 'name', o.name))
    FROM storage.objects o
    WHERE o.name LIKE 'jobs/%'
       OR EXISTS (
         SELECT 1 FROM public.project_deletion_job_items i
         WHERE i.source_bucket = o.bucket_id AND i.source_object_path = o.name
       )
  ), '[]'::json)
);
`;

function countWhere(rows, predicate) {
  return rows.reduce((count, row) => count + (predicate(row) ? 1 : 0), 0);
}

export function classifyDiscovery(world) {
  const jobs = Array.isArray(world?.jobs) ? world.jobs : [];
  const items = Array.isArray(world?.items) ? world.items : [];
  const archives = Array.isArray(world?.archives) ? world.archives : [];
  const objects = Array.isArray(world?.objects) ? world.objects : [];
  const base = {
    jobs: jobs.length,
    archives: 0,
    archiveTotal: archives.length,
    items: 0,
    destinations: 0,
    strays: 0,
    originals: 0,
    projects: 0,
  };
  if (jobs.length === 0) return { ok: false, code: "discover_none", ...base };
  if (jobs.length !== 1) return { ok: false, code: "discover_ambiguous", ...base };
  const job = jobs[0];
  const owned = items.filter((item) => item.job_id === job.id);
  const linked = archives.filter((archive) => archive.id === job.archive_id);
  const projects = job.project_present ? 1 : 0;
  const counts = {
    jobs: 1,
    archives: linked.length,
    archiveTotal: archives.length,
    items: owned.length,
    destinations: 0,
    strays: 0,
    originals: 0,
    projects,
  };
  const reject = (code) => ({ ok: false, code, ...counts });
  if (job.deletion_request_id) return reject("discover_request");
  if (job.status !== "completed") return reject("discover_status");
  if (job.error_code) return reject("discover_error");
  if (items.length !== owned.length || owned.length !== 2) return reject("discover_item_count");
  const copied = owned.filter((item) => ["copied", "cleaned", "cleanup_failed"].includes(item.status)).length;
  const cleaned = owned.filter((item) => item.status === "cleaned").length;
  if (copied !== 2 || cleaned !== 2) return reject("discover_item_count");
  if (linked.length !== 1 || linked[0].kind !== "admin_project" || linked[0].status !== "COMPLETED") {
    return reject("discover_archive");
  }
  if (projects !== 0) return reject("discover_project");
  const buckets = owned.map((item) => item.source_bucket).sort().join(",");
  if (buckets !== "chat-attachments,project-files") return reject("discover_buckets");
  for (const item of owned) {
    const stray = countWhere(objects, (object) => object.bucket_id === item.source_bucket && object.name === item.archive_object_path);
    const destination = countWhere(objects, (object) => object.bucket_id === "deletion-archive" && object.name === item.archive_object_path);
    const original = countWhere(objects, (object) => object.bucket_id === item.source_bucket && object.name === item.source_object_path);
    counts.strays += stray;
    counts.destinations += destination;
    counts.originals += original;
    if (destination !== 0) return reject("discover_destination");
    if (original !== 0) return reject("discover_source");
    if (stray !== 1) return reject("discover_stray");
  }
  const prefix = `jobs/${job.id}/`;
  const prefixed = objects.filter((object) => String(object.name).startsWith(prefix));
  if (prefixed.length !== 2) return reject("discover_prefix");
  for (const object of prefixed) {
    const expected = owned.some((item) => item.source_bucket === object.bucket_id && item.archive_object_path === object.name);
    if (!expected) return reject("discover_prefix");
  }
  const snapshot = {
    jobId: job.id,
    jobStatus: job.status,
    archiveStatus: linked[0].status,
    projectPresent: false,
    items: owned.map((item) => ({
      itemId: item.id,
      sourceBucket: item.source_bucket,
      archivePath: item.archive_object_path,
      status: item.status,
      originalPresent: false,
      destinationPresent: false,
      strayCount: 1,
      strayBytes: null,
    })),
  };
  const plan = evaluateRepair(snapshot);
  if (!plan.ok) return reject(plan.code);
  return {
    ok: true,
    code: "discover_unique",
    jobId: job.id,
    snapshot,
    ...counts,
    destinations: 0,
    strays: 2,
    originals: 0,
    projects: 0,
  };
}

export function countState(world) {
  const jobs = Array.isArray(world?.jobs) ? world.jobs : [];
  const items = Array.isArray(world?.items) ? world.items : [];
  const archives = Array.isArray(world?.archives) ? world.archives : [];
  const objects = Array.isArray(world?.objects) ? world.objects : [];
  const empty = {
    ok: false,
    code: "postcheck_failed",
    jobs: jobs.length,
    archives: 0,
    archiveTotal: archives.length,
    items: 0,
    destinations: 0,
    strays: 0,
    originals: 0,
    projects: 0,
    removed: 0,
    dbWrites: 0,
  };
  if (jobs.length !== 1) return { ...empty, code: "discover_ambiguous" };
  const job = jobs[0];
  const owned = items.filter((item) => item.job_id === job.id);
  const linked = archives.filter((archive) => archive.id === job.archive_id);
  let destinations = 0;
  let strays = 0;
  let originals = 0;
  for (const item of owned) {
    destinations += countWhere(objects, (object) => object.bucket_id === "deletion-archive" && object.name === item.archive_object_path);
    strays += countWhere(objects, (object) => object.bucket_id === item.source_bucket && object.name === item.archive_object_path);
    originals += countWhere(objects, (object) => object.bucket_id === item.source_bucket && object.name === item.source_object_path);
  }
  const prefix = `jobs/${job.id}/`;
  const prefixed = objects.filter((object) => String(object.name).startsWith(prefix));
  const projects = job.project_present ? 1 : 0;
  const repaired = job.status === "completed"
    && !job.deletion_request_id
    && !job.error_code
    && items.length === 2
    && owned.length === 2
    && linked.length === 1
    && linked[0].kind === "admin_project"
    && linked[0].status === "COMPLETED"
    && projects === 0
    && destinations === 2
    && strays === 0
    && originals === 0
    && prefixed.length === 2
    && prefixed.every((object) => object.bucket_id === "deletion-archive");
  return {
    ok: repaired,
    code: repaired ? "postcheck_ok" : "postcheck_failed",
    jobs: 1,
    archives: linked.length,
    archiveTotal: archives.length,
    items: owned.length,
    destinations,
    strays,
    originals,
    projects,
    removed: repaired ? 2 : 0,
    dbWrites: 0,
  };
}

export function statusLine(snapshot) {
  const jobStatus = snapshot?.jobStatus === "completed" ? "completed" : "other";
  const archiveStatus = snapshot?.archiveStatus === "COMPLETED" ? "COMPLETED" : "other";
  const line = `STATUS job=${jobStatus} archive=${archiveStatus}`;
  if (!/^STATUS job=(completed|other) archive=(COMPLETED|other)$/.test(line)) throw new Error("output_rejected");
  return line;
}

export function postcheckLine(state) {
  const line = [
    "POSTCHECK",
    `jobs=${state.jobs ?? 0}`,
    `archives=${state.archives ?? 0}`,
    `archive_total=${state.archiveTotal ?? 0}`,
    `items=${state.items ?? 0}`,
    `destinations=${state.destinations ?? 0}`,
    `strays=${state.strays ?? 0}`,
    `originals=${state.originals ?? 0}`,
    `projects=${state.projects ?? 0}`,
  ].join(" ");
  if (!/^POSTCHECK jobs=\d+ archives=\d+ archive_total=\d+ items=\d+ destinations=\d+ strays=\d+ originals=\d+ projects=\d+$/.test(line)) {
    throw new Error("output_rejected");
  }
  return line;
}

export function discoveryReport(result) {
  const line = `DISCOVER_CODE=${result.ok ? "discover_ok" : result.code}`;
  if (!/^DISCOVER_CODE=[a-z0-9_]+$/.test(line)) throw new Error("output_rejected");
  return line;
}

export function loadDiscoveryWorld(execFile) {
  let stdout = "";
  try {
    stdout = execFile(
      "docker",
      ["exec", "-i", "supabase-db", "psql", "-U", "supabase_admin", "-d", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1"],
      { input: DISCOVERY_SQL, encoding: "utf8" },
    );
  } catch {
    throw new Error("discover_failed");
  }
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error("discover_failed");
  }
  return {
    jobs: parsed.jobs || [],
    items: parsed.items || [],
    archives: parsed.archives || [],
    objects: parsed.objects || [],
  };
}

export function readContainerValue(execFile, name) {
  const listed = execFile("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8" });
  const container = listed.split(/\n/).map((row) => row.trim()).find((row) =>
    row.includes("edge-functions") || row === "functions" || row === "supabase-functions");
  if (!container) throw new Error("config_required");
  const value = execFile("docker", ["exec", container, "printenv", name], { encoding: "utf8" }).trim();
  if (!value) throw new Error("config_required");
  return { container, value };
}

function fail(code) {
  process.stderr.write(`${code}\n`);
  process.exit(2);
}

function emit(result) {
  const line = resultLine(result);
  if (line.includes("jobs/") || /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(line)) {
    fail("output_rejected");
  }
  process.stdout.write(`${line}\n`);
}

async function main() {
  const mode = process.env.PROGRAM10_REPAIR_MODE || "";
  const jobFile = process.env.PROGRAM10_REPAIR_JOB_FILE || "";
  const gitSha = process.env.GITHUB_SHA || "";
  const stage = process.env.PROGRAM10_REPAIR_ATTESTATION_STAGE || "";
  const attestationFile = process.env.PROGRAM10_REPAIR_ATTESTATION_FILE || "";
  const discovered = process.env.PROGRAM10_REPAIR_DISCOVERED === "yes" || mode === "discover-dry-run";
  if (mode !== "dry-run" && mode !== "apply" && mode !== "discover-dry-run") fail("mode_rejected");
  const now = Math.floor(Date.now() / 1000);
  let jobId = "";
  let discoveredMeta = null;
  if (mode === "discover-dry-run") {
    const found = classifyDiscovery(loadDiscoveryWorld(execFileSync));
    process.stdout.write(`${discoveryReport(found)}\n`);
    if (!found.ok) {
      emit(found);
      process.exit(2);
    }
    jobId = found.jobId;
    if (!jobFile) fail("job_required");
    writeFileSync(jobFile, jobId, { mode: 0o600 });
    discoveredMeta = found;
  } else {
    if (!jobFile) fail("job_required");
    jobId = readFileSync(jobFile, "utf8").trim();
    if (!JOB_ID.test(jobId)) fail("job_required");
  }
  if (discovered && mode === "apply") {
    const found = classifyDiscovery(loadDiscoveryWorld(execFileSync));
    if (!found.ok || found.jobId !== jobId) fail(found.ok ? "discover_ambiguous" : found.code);
    discoveredMeta = found;
  }
  const keyRead = readContainerValue(execFileSync, "SUPABASE_SERVICE_ROLE_KEY");
  const env = { url: PUBLIC_API, key: keyRead.value };
  const snapshot = await loadRepairSnapshot(env, jobId);
  snapshot.projectPresent = false;
  if (discoveredMeta) snapshot.archiveCount = discoveredMeta.archiveTotal;
  if (mode === "dry-run" || mode === "discover-dry-run") {
    const built = buildAttestation({ jobId, gitSha, snapshot, now, readiness: "ok", discovered });
    if (!built.ok) {
      emit({
        ...built,
        jobs: snapshot.jobStatus === "missing" ? 0 : 1,
        archives: snapshot.archiveStatus === "missing" ? 0 : 1,
        items: Array.isArray(snapshot.items) ? snapshot.items.length : 0,
        destinations: 0,
        strays: 0,
        originals: 0,
        projects: 0,
        removed: 0,
        dbWrites: 0,
      });
      process.exit(2);
    }
    if (!stage) fail("attestation_missing");
    writeFileSync(stage, `${JSON.stringify(built.attestation)}\n`, { mode: 0o600 });
    emit({ ...built, projects: 0, originals: 0 });
    process.stdout.write(`${statusLine(snapshot)}\n`);
    return;
  }
  if (process.env.PROGRAM10_REPAIR_CONFIRM !== CONFIRM_PHRASE) fail("confirm_required");
  if (!attestationFile) fail("attestation_missing");
  const attestation = JSON.parse(readFileSync(attestationFile, "utf8"));
  const verified = verifyAttestation({
    attestation,
    jobId,
    gitSha,
    snapshot,
    now,
    confirm: process.env.PROGRAM10_REPAIR_CONFIRM,
    requireDiscovered: discovered,
  });
  if (!verified.ok) fail(verified.code);
  const applied = await applySequential(snapshot, createLiveStorage(env));
  if (!applied.ok) {
    emit({ ...applied, projects: 0, originals: 0 });
    process.exit(2);
  }
  let after = null;
  if (discovered) {
    after = countState(loadDiscoveryWorld(execFileSync));
    if (!after.ok || attestation.archive_count !== after.archiveTotal) {
      emit(after.ok ? { ...after, ok: false, code: "discover_archive" } : after);
      process.exit(2);
    }
  }
  emit({ ...applied, projects: 0, originals: 0 });
  process.stdout.write(`${statusLine(snapshot)}\n`);
  if (after) process.stdout.write(`${postcheckLine(after)}\n`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((error) => {
    const code = error instanceof Error && /^[a-z0-9_]+$/.test(error.message) ? error.message : "repair_failed";
    fail(code);
  });
}
