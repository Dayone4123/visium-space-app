/**
 * Dry-run and local apply checks for the archive repair tool.
 * The model is synthetic. No production client is constructed.
 */
import { applyRepair, evaluateRepair } from "./project-deletion-archive-repair.mjs";

const jobId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const fileItem = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
const chatItem = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2";
let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`FAIL ${message}`);
};

const item = (bucket, id, bytes = 4) => ({
  itemId: id,
  sourceBucket: bucket,
  archivePath: `jobs/${jobId}/${id}`,
  status: "cleaned",
  originalPresent: false,
  destinationPresent: false,
  strayCount: 1,
  strayBytes: bytes,
});

const good = () => ({
  jobId,
  jobStatus: "completed",
  archiveStatus: "COMPLETED",
  items: [item("project-files", fileItem), item("chat-attachments", chatItem)],
});

const dry = evaluateRepair(good());
if (!dry.ok || dry.code !== "dry_run" || dry.removed !== 0 || dry.dbWrites !== 0) fail("dry-run");
if (evaluateRepair({}).code !== "job_required") fail("missing job");
if (evaluateRepair({ ...good(), jobStatus: "archive_preparing" }).ok) fail("open job");
if (evaluateRepair({ ...good(), archiveStatus: "ARCHIVED" }).ok) fail("archive status");
if (evaluateRepair({ ...good(), items: [good().items[0]] }).ok) fail("one item");

const strayMissing = good();
strayMissing.items[0] = { ...strayMissing.items[0], strayCount: 0 };
if (evaluateRepair(strayMissing).code !== "stray_count") fail("missing stray");
const sourceLeft = good();
sourceLeft.items[1] = { ...sourceLeft.items[1], originalPresent: true };
if (evaluateRepair(sourceLeft).code !== "source_still_present") fail("source present");
const destLeft = good();
destLeft.items[0] = { ...destLeft.items[0], destinationPresent: true };
if (evaluateRepair(destLeft).code !== "destination_present") fail("destination present");

class Model {
  constructor() {
    this.archive = new Map();
    this.stray = new Map(good().items.map((row) => [`${row.sourceBucket}\n${row.archivePath}`, row.strayBytes]));
    this.removed = 0;
    this.dbWrites = 0;
    this.failVerify = false;
  }
  async copyStray(row) {
    const bytes = this.stray.get(`${row.sourceBucket}\n${row.archivePath}`);
    this.archive.set(row.archivePath, bytes);
  }
  async statDestination(row) {
    if (this.failVerify && row.sourceBucket === "chat-attachments") return null;
    const bytes = this.archive.get(row.archivePath);
    return bytes == null ? null : { bytes };
  }
  async removeStray(row) {
    this.removed += 1;
    this.stray.delete(`${row.sourceBucket}\n${row.archivePath}`);
  }
}

const blocked = new Model();
blocked.failVerify = true;
const blockedResult = await applyRepair({ ...good(), mode: "apply" }, blocked);
if (blockedResult.ok || blockedResult.code !== "destination_unverified" || blocked.removed !== 0 || blocked.archive.size !== 2) {
  fail("verify stop");
}

const appliedStore = new Model();
const applied = await applyRepair({ ...good(), mode: "apply" }, appliedStore);
if (!applied.ok || applied.code !== "repaired" || applied.dbWrites !== 0 || appliedStore.removed !== 2 || appliedStore.stray.size !== 0 || appliedStore.archive.size !== 2) {
  fail("apply");
}

const again = await applyRepair({ ...good(), mode: "apply", items: good().items.map((row) => ({ ...row, destinationPresent: true, strayCount: 0 })) }, appliedStore);
if (again.ok || again.code !== "destination_present" || appliedStore.removed !== 2) fail("second apply");

if (failed) {
  console.error(`project-deletion-archive-repair-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("project-deletion-archive-repair-selftest OK");
