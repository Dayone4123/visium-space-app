/**
 * Static and local checks for the Program 10 archive repair phases.
 * No production client and no secret values.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONFIRM_PHRASE,
  DISCOVERY_SQL,
  applySequential,
  assertOpsIdle,
  buildAttestation,
  classifyDiscovery,
  countState,
  discoveryReport,
  itemFingerprint,
  loadDiscoveryWorld,
  postcheckLine,
  readContainerValue,
  resultLine,
  sha256,
  statusLine,
  verifyAttestation,
} from "./program10-archive-repair.mjs";
import { evaluateRepair } from "../../scripts/project-deletion-archive-repair.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`FAIL ${message}`);
};

const jobId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const otherJob = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const fileItem = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1";
const chatItem = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2";
const gitSha = "b15f0a9f5539060d9205f80f96061aa53be54f7f";
const otherSha = "a088e3d3d81c0834972030b5f142696474d994a4";

const item = (bucket, id) => ({
  itemId: id,
  sourceBucket: bucket,
  archivePath: `jobs/${jobId}/${id}`,
  status: "cleaned",
  originalPresent: false,
  destinationPresent: false,
  strayCount: 1,
  strayBytes: 4,
});

const good = () => ({
  jobId,
  jobStatus: "completed",
  archiveStatus: "COMPLETED",
  items: [item("project-files", fileItem), item("chat-attachments", chatItem)],
});

const now = 1_800_000_000;
const built = buildAttestation({ jobId, gitSha, snapshot: good(), now, readiness: "ok" });
if (!built.ok || built.code !== "dry_run" || built.dbWrites !== 0 || built.destinations !== 0 || built.strays !== 2) {
  fail("dry-run attestation");
}
const attestation = built.attestation;
const raw = JSON.stringify(attestation);
if (raw.includes(jobId) || raw.includes("jobs/") || raw.includes(fileItem)) fail("attestation leaks");
if (attestation.job_id_sha256 !== sha256(jobId) || attestation.git_sha !== gitSha) fail("attestation fields");
if (verifyAttestation({ attestation, jobId, gitSha, snapshot: good(), now: now + 60, confirm: CONFIRM_PHRASE }).ok !== true) {
  fail("fresh attestation");
}
if (verifyAttestation({ attestation, jobId, gitSha, snapshot: good(), now: now + 60, confirm: "no" }).code !== "confirm_required") {
  fail("confirm");
}
if (verifyAttestation({ attestation: null, jobId, gitSha, snapshot: good(), now, confirm: CONFIRM_PHRASE }).code !== "attestation_missing") {
  fail("missing attestation");
}
if (verifyAttestation({ attestation, jobId, gitSha, snapshot: good(), now: now + 1801, confirm: CONFIRM_PHRASE }).code !== "attestation_expired") {
  fail("expired");
}
if (verifyAttestation({ attestation, jobId, gitSha: otherSha, snapshot: good(), now, confirm: CONFIRM_PHRASE }).code !== "sha") {
  fail("sha");
}
if (verifyAttestation({ attestation, jobId: otherJob, gitSha, snapshot: { ...good(), jobId: otherJob }, now, confirm: CONFIRM_PHRASE }).code !== "job_hash") {
  fail("job hash");
}
const changed = good();
changed.items[0] = { ...changed.items[0], strayCount: 0 };
if (itemFingerprint(changed) === attestation.fingerprint) fail("fingerprint stable");
if (verifyAttestation({ attestation, jobId, gitSha, snapshot: changed, now, confirm: CONFIRM_PHRASE }).code !== "fingerprint") {
  fail("fingerprint");
}
if (assertOpsIdle({ backup: "inactive", restore: "inactive", deploy: "inactive", workers: 1 }).ok !== true) fail("idle");
if (assertOpsIdle({ backup: "active" }).code !== "busy_backup") fail("backup busy");
if (assertOpsIdle({ deploy: "active" }).code !== "busy_deploy") fail("deploy busy");
if (assertOpsIdle({ workers: 2 }).code !== "busy_runner") fail("runner busy");

const calls = [];
const sentinel = "sentinel-service-role-value";
const read = readContainerValue((cmd, args) => {
  calls.push([cmd, ...args]);
  if (args[0] === "ps") return "supabase-edge-functions\n";
  if (args[0] === "exec") return `${sentinel}\n`;
  throw new Error("unexpected");
}, "SUPABASE_SERVICE_ROLE_KEY");
if (read.value !== sentinel) fail("container read");
if (calls.flat().includes(sentinel)) fail("key in argv");
if (calls.some((args) => args.includes("--job-id") || args.join(" ").includes(jobId))) fail("job in container argv");

class Model {
  constructor() {
    this.events = [];
    this.archive = new Map();
    this.stray = new Map(good().items.map((row) => [`${row.sourceBucket}\n${row.archivePath}`, row.strayBytes]));
    this.removed = 0;
    this.failOn = "";
  }
  async copyStray(row) {
    this.events.push(`copy:${row.sourceBucket}`);
    if (this.failOn === row.sourceBucket) throw new Error("copy_failed");
    this.archive.set(row.archivePath, this.stray.get(`${row.sourceBucket}\n${row.archivePath}`));
  }
  async statDestination(row) {
    this.events.push(`stat:${row.sourceBucket}`);
    const bytes = this.archive.get(row.archivePath);
    return bytes == null ? null : { bytes };
  }
  async removeStray(row) {
    this.events.push(`remove:${row.sourceBucket}`);
    this.removed += 1;
    this.stray.delete(`${row.sourceBucket}\n${row.archivePath}`);
  }
}

const store = new Model();
const applied = await applySequential(good(), store);
if (!applied.ok || applied.removed !== 2 || applied.dbWrites !== 0 || store.stray.size !== 0 || store.archive.size !== 2) {
  fail("sequential apply");
}
if (store.events.join(",") !== "copy:chat-attachments,stat:chat-attachments,remove:chat-attachments,copy:project-files,stat:project-files,remove:project-files") {
  fail("apply order");
}
const stopped = new Model();
stopped.failOn = "project-files";
let threw = false;
try {
  await applySequential(good(), stopped);
} catch (error) {
  threw = error instanceof Error && error.message === "copy_failed";
}
if (!threw || stopped.removed !== 1 || stopped.archive.size !== 1) fail("stop on first error");
const flagDir = mkdtempSync(`${tmpdir()}/vizium-repair-flag-`);
const flagPath = join(flagDir, "mutation");
process.env.PROGRAM10_REPAIR_MUTATION_FLAG = flagPath;
const flagged = new Model();
flagged.failOn = "chat-attachments";
let flaggedThrow = false;
try {
  await applySequential(good(), flagged);
} catch (error) {
  flaggedThrow = error instanceof Error && error.message === "copy_failed";
}
delete process.env.PROGRAM10_REPAIR_MUTATION_FLAG;
if (!flaggedThrow || flagged.removed !== 0 || readFileSync(flagPath, "utf8") !== "1") fail("mutation flag");
rmSync(flagDir, { recursive: true, force: true });
if (evaluateRepair(good()).code !== "dry_run") fail("repair plan");
const line = resultLine(applied);
if (line !== "RESULT code=repaired jobs=1 archives=1 items=2 destinations=2 strays=0 originals=0 projects=0 db_writes=0 removed=2") {
  fail("result line");
}
if (line.includes(jobId) || line.includes("jobs/")) fail("result leaks");

const archiveId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const otherArchive = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const sourceFile = "owner/projects/synthetic.txt";
const sourceChat = "owner/chat/synthetic.txt";
const worldItem = (bucket, id, source) => ({
  id,
  job_id: jobId,
  status: "cleaned",
  source_bucket: bucket,
  source_object_path: source,
  archive_object_path: `jobs/${jobId}/${id}`,
});
const exactWorld = () => ({
  jobs: [{
    id: jobId,
    status: "completed",
    deletion_request_id: null,
    error_code: null,
    archive_id: archiveId,
    project_present: false,
  }],
  items: [worldItem("project-files", fileItem, sourceFile), worldItem("chat-attachments", chatItem, sourceChat)],
  archives: [
    { id: archiveId, kind: "admin_project", status: "COMPLETED" },
    { id: otherArchive, kind: "self", status: "COMPLETED" },
  ],
  objects: [
    { bucket_id: "project-files", name: `jobs/${jobId}/${fileItem}` },
    { bucket_id: "chat-attachments", name: `jobs/${jobId}/${chatItem}` },
  ],
});
const expectReject = (world, code) => {
  const found = classifyDiscovery(world);
  const report = `${discoveryReport(found)}\n${resultLine(found)}`;
  if (found.ok || found.code !== code) fail(code);
  if (report.includes(jobId) || report.includes(fileItem) || report.includes("jobs/") || report.includes(sourceFile)) fail(`${code} leak`);
};
expectReject({ jobs: [], items: [], archives: [], objects: [] }, "discover_none");
const second = exactWorld();
second.jobs.push({ ...second.jobs[0], id: otherJob, archive_id: otherArchive });
expectReject(second, "discover_ambiguous");
const partial = exactWorld();
partial.jobs.push({ ...partial.jobs[0], id: otherJob, status: "archive_preparing", archive_id: otherArchive });
expectReject(partial, "discover_ambiguous");
const requested = exactWorld();
requested.jobs[0] = { ...requested.jobs[0], deletion_request_id: otherJob };
expectReject(requested, "discover_request");
const wrongStatus = exactWorld();
wrongStatus.jobs[0] = { ...wrongStatus.jobs[0], status: "failed_manual_review" };
expectReject(wrongStatus, "discover_status");
const oneItem = exactWorld();
oneItem.items = [oneItem.items[0]];
oneItem.objects = [oneItem.objects[0]];
expectReject(oneItem, "discover_item_count");
const destination = exactWorld();
destination.objects.push({ bucket_id: "deletion-archive", name: `jobs/${jobId}/${fileItem}` });
expectReject(destination, "discover_destination");
const oneStray = exactWorld();
oneStray.objects = [oneStray.objects[0]];
expectReject(oneStray, "discover_stray");
const erred = exactWorld();
erred.jobs[0] = { ...erred.jobs[0], error_code: "storage_unavailable" };
expectReject(erred, "discover_error");
const copiedOnly = exactWorld();
copiedOnly.items[0] = { ...copiedOnly.items[0], status: "copied" };
expectReject(copiedOnly, "discover_item_count");
const threeItems = exactWorld();
threeItems.items.push({ ...threeItems.items[0], id: otherJob });
expectReject(threeItems, "discover_item_count");
const threeStrays = exactWorld();
threeStrays.objects.push({ ...threeStrays.objects[0] });
expectReject(threeStrays, "discover_stray");
const sameBucket = exactWorld();
sameBucket.items[1] = { ...sameBucket.items[1], source_bucket: "project-files" };
sameBucket.objects[1] = { ...sameBucket.objects[1], bucket_id: "project-files" };
expectReject(sameBucket, "discover_buckets");
const original = exactWorld();
original.objects.push({ bucket_id: "project-files", name: sourceFile });
expectReject(original, "discover_source");
const extraPrefix = exactWorld();
extraPrefix.objects.push({ bucket_id: "project-files", name: `jobs/${jobId}/extra` });
expectReject(extraPrefix, "discover_prefix");
const projectLeft = exactWorld();
projectLeft.jobs[0] = { ...projectLeft.jobs[0], project_present: true };
expectReject(projectLeft, "discover_project");
const unique = classifyDiscovery(exactWorld());
const uniqueReport = `${discoveryReport(unique)}\n${resultLine(unique)}`;
if (!unique.ok || unique.code !== "discover_unique" || unique.jobs !== 1 || unique.strays !== 2 || unique.destinations !== 0 || unique.projects !== 0) {
  fail("unique candidate");
}
if (uniqueReport.includes(jobId) || uniqueReport.includes(sourceFile) || uniqueReport.includes("jobs/")) fail("unique leak");
const discoveredSnapshot = { ...unique.snapshot, archiveCount: unique.archiveTotal };
const discovered = buildAttestation({
  jobId,
  gitSha,
  snapshot: discoveredSnapshot,
  now,
  readiness: "ok",
  discovered: true,
});
if (!discovered.ok || discovered.code !== "dry_run" || discovered.destinations !== 0 || discovered.strays !== 2 || discovered.projects !== 0) {
  fail("unique dry-run");
}
if (discovered.attestation.discovered_unique_candidate !== true || discovered.attestation.job_count !== 1 || discovered.attestation.archive_count !== 2) {
  fail("discovered attestation");
}
if (discovered.attestation.max_age_seconds !== 1800 || "discovered_unique_candidate" in attestation) fail("ttl or secret flag");
if (statusLine(discoveredSnapshot) !== "STATUS job=completed archive=COMPLETED") fail("status line");
const discoveredRaw = JSON.stringify(discovered.attestation);
if (discoveredRaw.includes(jobId) || discoveredRaw.includes(sourceFile) || discoveredRaw.includes("jobs/")) fail("discovered leak");
if (verifyAttestation({
  attestation: discovered.attestation,
  jobId,
  gitSha,
  snapshot: discoveredSnapshot,
  now,
  confirm: CONFIRM_PHRASE,
  requireDiscovered: true,
}).ok !== true) {
  fail("discovered verify");
}
if (verifyAttestation({
  attestation: discovered.attestation,
  jobId,
  gitSha,
  snapshot: { ...discoveredSnapshot, archiveCount: 3 },
  now,
  confirm: CONFIRM_PHRASE,
  requireDiscovered: true,
}).code !== "discover_archive") {
  fail("archive total changed");
}
if (verifyAttestation({ attestation, jobId, gitSha, snapshot: good(), now, confirm: CONFIRM_PHRASE, requireDiscovered: true }).code !== "attestation_missing") {
  fail("apply without discovered attestation");
}
const widened = { ...attestation, max_age_seconds: 999999 };
if (verifyAttestation({ attestation: widened, jobId, gitSha, snapshot: good(), now, confirm: CONFIRM_PHRASE }).code !== "attestation_expired") {
  fail("widened ttl");
}
const loaded = loadDiscoveryWorld(() => `${JSON.stringify(exactWorld())}\n`);
if (loaded.jobs.length !== 1 || loaded.items.length !== 2 || loaded.objects.length !== 2) fail("load world");
try {
  loadDiscoveryWorld(() => {
    throw new Error(`boom ${jobId} jobs/${jobId}`);
  });
  fail("load failure");
} catch (error) {
  if (!(error instanceof Error) || error.message !== "discover_failed" || String(error).includes(jobId) || String(error).includes("jobs/")) {
    fail("load leak");
  }
}
if (/\b(email|full_name|reason|snapshot|message)\b/i.test(DISCOVERY_SQL)) fail("sql columns");
const repairedWorld = exactWorld();
repairedWorld.objects = [
  { bucket_id: "deletion-archive", name: `jobs/${jobId}/${fileItem}` },
  { bucket_id: "deletion-archive", name: `jobs/${jobId}/${chatItem}` },
];
const after = countState(repairedWorld);
const afterLine = postcheckLine(after);
if (!after.ok || after.destinations !== 2 || after.strays !== 0 || after.originals !== 0 || after.projects !== 0 || after.jobs !== 1) {
  fail("postcheck");
}
if (afterLine.includes(jobId) || afterLine.includes("jobs/") || afterLine.includes(sourceFile)) fail("postcheck leak");
const partialRepair = exactWorld();
partialRepair.objects = [
  { bucket_id: "deletion-archive", name: `jobs/${jobId}/${fileItem}` },
  { bucket_id: "chat-attachments", name: `jobs/${jobId}/${chatItem}` },
];
if (countState(partialRepair).ok) fail("partial postcheck");

const yml = readFileSync(join(root, ".github", "workflows", "program10-ops.yml"), "utf8");
const deploy = readFileSync(join(root, ".github", "workflows", "deploy-ui.yml"), "utf8");
const shell = readFileSync(join(root, ".github", "scripts", "program10-archive-repair.sh"), "utf8");
const repair = readFileSync(join(root, "scripts", "project-deletion-archive-repair.mjs"), "utf8");
if (!yml.startsWith("name: Program 10 operations audit")) fail("workflow name");
if (!/^\s*workflow_dispatch:\s*$/m.test(yml) || /^\s*push:\s*$/m.test(yml) || /^\s*pull_request:\s*$/m.test(yml)) fail("dispatch only");
if (!yml.includes("permissions:\n  contents: read")) fail("permissions");
if (!yml.includes("group: vizium-production-change")) fail("concurrency");
if (!yml.includes("cancel-in-progress: false")) fail("concurrency cancel");
if (!yml.includes("project-deletion-archive-repair-dry-run") || !yml.includes("project-deletion-archive-repair-apply")) fail("phases");
if (!yml.includes("secrets.PROJECT_DELETION_ARCHIVE_REPAIR_JOB_ID")) fail("job secret");
if (yml.includes("SUPABASE_SERVICE_ROLE") || yml.includes("secrets.GITHUB_TOKEN")) fail("key passed to runner");
if (yml.includes("--job-id") || yml.includes("bucket") && yml.includes("workflow_dispatch") && yml.includes("source_path")) fail("path input");
const baseline = "github.event.inputs.phase == 'baseline' || github.event.inputs.phase == 'baseline-restore' || github.event.inputs.phase == 'harden' || github.event.inputs.phase == 'reboot'";
if (!yml.includes(baseline)) fail("baseline phases");
if (!yml.includes("github.event.inputs.phase == 'restore' || github.event.inputs.phase == 'baseline-restore'")) fail("restore phases");
if (!yml.includes("github.event.inputs.phase == 'harden' || github.event.inputs.phase == 'reboot'")) fail("harden phases");
if (!yml.includes('phase == \'project-deletion-archive-repair-dry-run\'') || yml.includes("dry-run") && yml.includes("PROGRAM10_REPAIR_MODE: apply\n          PROGRAM10_REPAIR_CONFIRM") && yml.split("repair dry-run")[1].includes("PROGRAM10_REPAIR_MODE: apply")) {
  const dryStep = yml.split("Project deletion archive repair dry-run")[1].split("Project deletion archive repair apply")[0];
  if (dryStep.includes("PROGRAM10_REPAIR_MODE: apply") || dryStep.includes("applyRepair")) fail("dry-run can apply");
}
if (!shell.includes('== "dry-run"') || shell.includes("applySequential") || /^[ \t]*set[ \t]+.*-x/m.test(shell) || shell.includes("--job-id=") || shell.includes("SUPABASE_SERVICE_ROLE_KEY")) {
  fail("shell guards");
}
if (!shell.includes("ACTOR_REJECTED") || !shell.includes("github-runner") || !shell.includes('trap cleanup EXIT')) fail("actor or trap");
if (!shell.includes("JOB_SECRET_MISSING") || !shell.includes("unset PROGRAM10_REPAIR_JOB_ID")) fail("secret file");
if (!repair.includes('destinationBucket: "deletion-archive"')) fail("repair destination");
const deployPaths = deploy.split("paths:")[1].split("permissions:")[0];
if (deployPaths.includes(".github/workflows/program10-ops.yml") || deployPaths.includes(".github/scripts/")) fail("deploy path");
if (CONFIRM_PHRASE.includes("-") && /[0-9a-f]{8}-/.test(CONFIRM_PHRASE)) fail("phrase id");
const discoverStep = yml.split("- name: Project deletion archive repair discover dry-run")[1].split("- name: Project deletion archive repair dry-run")[0];
const secretDry = yml.split("- name: Project deletion archive repair dry-run")[1].split("- name: Project deletion archive repair apply")[0];
const secretApply = yml.split("- name: Project deletion archive repair apply")[1].split("- name: Apply log")[0];
if (!discoverStep || discoverStep.includes("PROJECT_DELETION_ARCHIVE_REPAIR_JOB_ID") || discoverStep.includes("PROGRAM10_REPAIR_MODE: apply")) {
  fail("discover uses secret");
}
if (!secretDry.includes("secrets.PROJECT_DELETION_ARCHIVE_REPAIR_JOB_ID") || !secretDry.includes("PROGRAM10_REPAIR_MODE: dry-run")) {
  fail("secret dry-run");
}
if (!secretApply.includes("secrets.PROJECT_DELETION_ARCHIVE_REPAIR_JOB_ID") || !secretApply.includes("PROGRAM10_REPAIR_MODE: apply")) {
  fail("secret apply");
}
for (const name of ["Live baseline", "Isolated restore test", "Health checks", "Apply log/journal/health units", "Controlled reboot"]) {
  const step = yml.split(`- name: ${name}`)[1].split("- name:")[0];
  if (step.includes("program10-archive-repair")) fail(`${name} runs repair`);
}
if (!yml.includes("phase != 'project-deletion-archive-repair-discover-dry-run'")) fail("health excludes discover");
if (!shell.includes("OUTPUT_REJECTED") || !shell.includes("JOB_FILE_REMOVED") || !shell.includes("ATTESTATION_REMOVED")) fail("discover shell");
if (!shell.includes("printf '%s' \"$secret\" >\"$job_file\"") || !shell.includes("JOB_SECRET_MISSING")) fail("secret path");
if (!shell.includes('"$mode" == "discover-dry-run"') || !shell.includes("unset PROGRAM10_REPAIR_JOB_ID")) fail("discover unsets secret");
const nodeGate = shell.indexOf("if ! require_node; then");
const jobFile = shell.indexOf('job_file="$(mktemp)"');
if (nodeGate < 0 || jobFile < 0 || nodeGate > jobFile) fail("node gate order");
if (!shell.includes('echo "NODE_MISSING"') || !shell.includes('echo "NODE_MAJOR=20"')) fail("node messages");
const setup = yml.split("- name: Set up Node for archive repair")[1].split("- name: Project deletion archive repair discover dry-run")[0];
if (!setup.includes("actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020") || !setup.includes("node-version: 20")) {
  fail("setup-node");
}
if (!setup.includes("project-deletion-archive-repair-discover-dry-run") || !setup.includes("project-deletion-archive-repair-dry-run") || !setup.includes("project-deletion-archive-repair-apply")) {
  fail("setup-node phases");
}
for (const phase of ["baseline", "baseline-restore", "restore", "harden", "reboot"]) {
  if (setup.includes(`phase == '${phase}'`)) fail(`setup-node on ${phase}`);
}
if (!deploy.includes("node:20-bookworm")) fail("deploy node major");
const setupAt = yml.indexOf("- name: Set up Node for archive repair");
const discoverAt = yml.indexOf("- name: Project deletion archive repair discover dry-run");
if (setupAt < 0 || discoverAt < 0 || setupAt > discoverAt) fail("setup-node order");
const rejectStep = yml.split("- name: Reject unconfirmed archive repair apply")[1].split("- name: Project deletion archive repair apply")[0];
if (!rejectStep || rejectStep.includes("program10-archive-repair.sh") || !rejectStep.includes("CONFIRM_REJECTED")) {
  fail("unconfirmed apply calls wrapper");
}
if (!rejectStep.includes("confirm != 'CONFIRM PROJECT DELETION ARCHIVE REPAIR'")) fail("confirm gate");
if (!secretApply.includes("confirm == 'CONFIRM PROJECT DELETION ARCHIVE REPAIR'")) fail("apply requires phrase");
if (shell.indexOf('echo "CONFIRM_REJECTED"') > shell.indexOf("trap cleanup EXIT")) fail("confirm after trap");

try {
  const out = execFileSync("bash", [join(root, ".github", "scripts", "program10-archive-repair.sh"), "--self-test"], { encoding: "utf8" });
  if (!out.includes("NODE_MODEL_OK") || !out.includes("PROGRAM10_REPAIR_SELFTEST_OK")) fail("shell self-test");
} catch {
  fail("shell self-test");
}

if (failed) {
  console.error(`program10-archive-repair-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("program10-archive-repair-selftest OK");
