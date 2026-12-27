/**
 * Confirmed missing sources can finish a user deletion.
 * Other storage failures stop before the user is deleted.
 * No database, no Storage, no Telegram.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ArchiveCopyFatalError,
  archiveIdForOperation,
  archiveInsertConflict,
  classifyStorageFailure,
  confirmedSourceMissing,
  copyObjectsOrRollback,
  sourceRemovalSucceeded,
} from "../services/userDeletionArchiveCopy.ts";
import {
  claimDeletionAttempt,
  deletionSourceMissingNote,
  describeDeletionArchiveOutcome,
} from "../services/userDeletionResume.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

const blob = () => new Blob(["x"]);
const sdk = (name, row) => ({ __isStorageError: true, name, ...row });
const MISSING = sdk("StorageApiError", { message: "Object not found", statusCode: "404" });
const live = (key) => ({ bucket: "project-files", key });

const attempt = async (options) => {
  const store = new Map(options.seed || []);
  const removed = [];
  const downloaded = [];
  const prefix = options.prefix || "attempt";
  let inserted = 0;
  let deleted = 0;
  let notified = 0;
  try {
    const result = await copyObjectsOrRollback({
      jobs: options.jobs,
      download: async (bucket, key) => {
        downloaded.push(`${bucket}/${key}`);
        return options.download(bucket, key);
      },
      upload: async (dest) => {
        store.set(dest, true);
        return null;
      },
      verify: async (dest) => {
        if (options.failVerify && dest.endsWith(`/${options.failVerify}`)) {
          return { data: null, error: MISSING };
        }
        if (!store.has(dest)) return { data: null, error: MISSING };
        return { data: blob(), error: null };
      },
      removeUploaded: async (keys) => {
        removed.push(...keys);
        if (options.failCleanup) throw new Error(keys.join(","));
        for (const key of keys) store.delete(key);
      },
      destKey: (bucket, key) => `${prefix}/${bucket}/${key}`,
    });
    inserted = 1;
    deleted = 1;
    notified = 1;
    return { result, store, removed, downloaded, inserted, deleted, notified, error: null };
  } catch (error) {
    return { result: null, store, removed, downloaded, inserted, deleted, notified, error };
  }
};

const kept = "completed-archive/project-files/kept";
const seed = [[kept, true]];

if (!confirmedSourceMissing(MISSING)) fail("exact 404 is not confirmed missing");
if (!confirmedSourceMissing(sdk("StorageApiError", { message: "Object not found", status: 404 }))) fail("numeric status 404 is not confirmed missing");
if (!confirmedSourceMissing(sdk("StorageApiError", { message: "Object not found", statusCode: 404 }))) fail("numeric statusCode 404 is not confirmed missing");
if (!confirmedSourceMissing(sdk("StorageApiError", { message: "Not Found", status: "404" }))) fail("string status 404 is not confirmed missing");
if (!confirmedSourceMissing(sdk("StorageUnknownError", { originalError: { statusCode: "404", message: "missing" } }))) {
  fail("nested storage-js 404 is not confirmed missing");
}
if (confirmedSourceMissing(sdk("StorageApiError", { message: "Object not found" }))) fail("message without 404 is missing");
if (confirmedSourceMissing(sdk("StorageApiError", { message: "Object not found", status: 403, originalError: { statusCode: "404" } }))) {
  fail("outer 403 was hidden by a nested 404");
}
if (confirmedSourceMissing(sdk("StorageApiError", { message: "Object not found", statusCode: 403 }))) fail("403 with the missing text is missing");
if (confirmedSourceMissing(sdk("StorageApiError", { statusCode: "404 " })) || confirmedSourceMissing(sdk("StorageApiError", { status: "404abc" }))) {
  fail("a non-numeric status was treated as 404");
}
if (
  confirmedSourceMissing({ status: 404, message: "Object not found" })
  || confirmedSourceMissing({ statusCode: "404" })
  || confirmedSourceMissing({ name: "StorageApiError", status: 404 })
  || confirmedSourceMissing({ __isStorageError: true, status: 404 })
) {
  fail("a user object forged 404");
}
for (const status of [401, 403, 409, 429, 500, 503]) {
  if (classifyStorageFailure(sdk("StorageApiError", { message: "no", statusCode: status })) === "missing") fail(`${status} classified as missing`);
  if (classifyStorageFailure({ message: "no", statusCode: status }) !== "unknown") fail(`${status} on a user object was trusted`);
}
if (classifyStorageFailure(Object.assign(new Error("timeout"), { name: "TimeoutError" })) !== "timeout") {
  fail("timeout classification");
}
if (classifyStorageFailure(new TypeError("Failed to fetch")) !== "network") fail("network classification");
if (classifyStorageFailure({ message: "teapot", statusCode: 418 }) !== "unknown") fail("unknown classification");
if (!sourceRemovalSucceeded(null) || !sourceRemovalSucceeded(MISSING)) fail("404 removal is not success");
if (sourceRemovalSucceeded({ message: "no", statusCode: 500 })) fail("500 removal is success");
if (!archiveInsertConflict({ code: "23505" }) || archiveInsertConflict({ code: "23514" })) fail("insert conflict detection");

const positions = [
  ["first", 0],
  ["middle", 1],
  ["last", 2],
];
for (const [label, index] of positions) {
  const keys = ["a", "b", "c"];
  const outcome = await attempt({
    jobs: keys.map(live),
    seed,
    download: async (_bucket, key) => (
      key === keys[index] ? { data: null, error: MISSING } : { data: blob(), error: null }
    ),
  });
  if (outcome.error || outcome.deleted !== 1 || outcome.notified !== 1) fail(`${label} 404 aborted the deletion`);
  if (outcome.result?.copied !== 2 || outcome.result?.sourceMissingCount !== 1) fail(`${label} 404 count`);
  if (outcome.result?.sourceMissing.some((entry) => JSON.stringify(entry).includes(`"${keys[index]}"`) || Object.keys(entry).join() !== "bucket")) {
    fail(`${label} 404 record contains a path`);
  }
  if ([...outcome.store.keys()].some((dest) => dest.endsWith(`/${keys[index]}`))) fail(`${label} 404 was copied`);
  if (!outcome.store.has(kept) || outcome.removed.some((key) => key === kept)) fail(`${label} 404 touched another archive`);
  if (outcome.removed.length !== 0) fail(`${label} 404 rolled back existing copies`);
}

const mixed = await attempt({
  jobs: [
    { bucket: "project-files", key: "gone" },
    { bucket: "avatars", key: "portrait" },
    { bucket: "chat-attachments", key: "voice" },
  ],
  seed,
  download: async (bucket, key) => (
    bucket === "project-files" && key === "gone" ? { data: null, error: MISSING } : { data: blob(), error: null }
  ),
});
if (mixed.result?.copied !== 2 || mixed.result?.sourceMissingCount !== 1 || mixed.result?.sourceMissing[0]?.bucket !== "project-files") {
  fail("one missing object among existing ones");
}
if (JSON.stringify(mixed.result?.sourceMissing || "").includes("gone")) fail("mixed missing record contains a path");

const none = await attempt({
  jobs: ["a", "b", "c"].map(live),
  seed,
  download: async () => ({ data: null, error: MISSING }),
});
if (none.error || none.result?.copied !== 0 || none.result?.sourceMissingCount !== 3 || none.result?.destKeys.length !== 0) {
  fail("all missing sources did not finish as zero copies");
}
if (none.store.size !== 1 || !none.store.has(kept) || none.removed.length !== 0) fail("all missing sources changed stored copies");

const fatalCases = [
  ["403", sdk("StorageApiError", { message: "forbidden", statusCode: 403 }), "forbidden"],
  ["500", sdk("StorageApiError", { message: "unavailable", statusCode: 500 }), "server"],
  ["401", sdk("StorageApiError", { message: "unauthorized", statusCode: 401 }), "unauthorized"],
  ["409", sdk("StorageApiError", { message: "conflict", statusCode: 409 }), "conflict"],
  ["429", sdk("StorageApiError", { message: "slow down", statusCode: 429 }), "rate_limited"],
  ["timeout", Object.assign(new Error("timeout"), { name: "TimeoutError" }), "timeout"],
  ["network", new TypeError("Failed to fetch"), "network"],
  ["unknown", { message: "Object not found" }, "unknown"],
  ["text-404", { message: "404 Object not found" }, "unknown"],
  ["empty", null, "unknown"],
];
for (const [label, error, failure] of fatalCases) {
  const outcome = await attempt({
    jobs: ["live-a", "bad", "live-b"].map(live),
    seed,
    download: async (_bucket, key) => {
      if (key !== "bad") return { data: blob(), error: null };
      return error ? { data: null, error } : { data: null, error: null };
    },
  });
  if (!(outcome.error instanceof ArchiveCopyFatalError) || outcome.error.failure !== failure) fail(`${label} did not stop as ${failure}`);
  if (outcome.deleted || outcome.inserted || outcome.notified) fail(`${label} deleted, archived, or notified`);
  if (outcome.downloaded.includes("project-files/live-b")) fail(`${label} copied past the failure`);
  if ([...outcome.store.keys()].some((key) => key.startsWith("attempt/"))) fail(`${label} left an attempt copy`);
  if (!outcome.store.has(kept)) fail(`${label} removed a completed archive`);
  if (String(outcome.error.message).includes("live-") || String(outcome.error.message).includes("project-files")) {
    fail(`${label} error reveals an object path`);
  }
}

const otherMessage = await attempt({
  jobs: [live("present"), live("absent")],
  seed,
  download: async (_bucket, key) => (
    key === "absent"
      ? { data: null, error: sdk("StorageApiError", { status: 404, message: "The resource was not found" }) }
      : { data: blob(), error: null }
  ),
});
if (
  otherMessage.error
  || otherMessage.deleted !== 1
  || otherMessage.result?.copied !== 1
  || otherMessage.result?.sourceMissingCount !== 1
) {
  fail("a 404 with another message did not archive the existing object");
}
if (JSON.stringify(otherMessage.result?.sourceMissing || "").includes("absent")) {
  fail("alternate 404 record contains a path");
}

const raced = await attempt({
  jobs: [live("present"), live("vanished")],
  seed,
  download: async (_bucket, key) => {
    if (key === "vanished") throw sdk("StorageApiError", { status: 404, message: "Object gone" });
    return { data: blob(), error: null };
  },
});
if (raced.error || raced.result?.copied !== 1 || raced.result?.sourceMissingCount !== 1 || raced.deleted !== 1) {
  fail("a 404 between preflight and download aborted the deletion");
}

const thrownMissing = await attempt({
  jobs: [live("present"), live("absent")],
  seed,
  download: async (_bucket, key) => {
    if (key === "absent") throw MISSING;
    return { data: blob(), error: null };
  },
});
if (thrownMissing.error || thrownMissing.result?.sourceMissingCount !== 1 || thrownMissing.result?.copied !== 1) {
  fail("a thrown confirmed 404 aborted the deletion");
}
const thrownNetwork = await attempt({
  jobs: [live("present"), live("later")],
  seed,
  download: async (_bucket, key) => {
    if (key === "later") throw new TypeError("Failed to fetch");
    return { data: blob(), error: null };
  },
});
if (thrownNetwork.error?.failure !== "network" || thrownNetwork.deleted || thrownNetwork.store.has("attempt/project-files/present")) {
  fail("a thrown network error did not stop and roll back");
}

const afterCopies = await attempt({
  jobs: ["one", "two", "three"].map(live),
  seed,
  download: async (_bucket, key) => (
    key === "three" ? { data: null, error: sdk("StorageApiError", { message: "boom", statusCode: 500 }) } : { data: blob(), error: null }
  ),
});
if (afterCopies.error?.failure !== "server" || afterCopies.removed.length !== 2 || afterCopies.deleted) {
  fail("error after copies did not roll back only this attempt");
}
if ([...afterCopies.store.keys()].some((key) => key.startsWith("attempt/")) || !afterCopies.store.has(kept)) {
  fail("error after copies left this attempt or removed a completed archive");
}

const cleanup = await attempt({
  jobs: ["one", "two", "three"].map(live),
  seed,
  failCleanup: true,
  download: async (_bucket, key) => (
    key === "three" ? { data: null, error: sdk("StorageApiError", { message: "boom", statusCode: 500 }) } : { data: blob(), error: null }
  ),
});
if (cleanup.error?.failure !== "cleanup" || cleanup.deleted || cleanup.notified) fail("cleanup failure did not surface before deletion");
if (cleanup.error?.message !== "Не удалось подготовить архив") fail("cleanup failure reveals a path");
if (cleanup.removed.some((key) => key === kept || !key.startsWith("attempt/"))) fail("cleanup targeted another archive");
if (!cleanup.store.has("attempt/project-files/one") || !cleanup.store.has(kept)) fail("cleanup failure changed the wrong copies");

const unverified = await attempt({
  jobs: [live("bad-dest")],
  seed,
  failVerify: "bad-dest",
  download: async () => ({ data: blob(), error: null }),
});
if (unverified.error?.failure !== "incomplete" || unverified.result?.sourceMissingCount || unverified.deleted) {
  fail("destination 404 was treated as a missing source");
}
if (unverified.store.has("attempt/project-files/bad-dest")) fail("unverified destination was kept");

const sameKey = "request:same-request";
const archiveId = await archiveIdForOperation(sameKey);
const repeatedId = await archiveIdForOperation(sameKey);
const otherId = await archiveIdForOperation("admin:CLIENT:same-request");
if (archiveId !== repeatedId || archiveId === otherId) fail("retry does not reuse one archive id");
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(archiveId)) {
  fail("archive id is not a uuid v5");
}
const firstPass = await attempt({
  prefix: archiveId,
  jobs: [live("present"), live("absent")],
  download: async (_bucket, key) => (
    key === "absent" ? { data: null, error: MISSING } : { data: blob(), error: null }
  ),
});
const secondPass = await attempt({
  prefix: archiveId,
  jobs: [live("present"), live("absent")],
  seed: [...firstPass.store],
  download: async (_bucket, key) => (
    key === "absent" ? { data: null, error: MISSING } : { data: blob(), error: null }
  ),
});
const attemptKeys = [...secondPass.store.keys()].filter((key) => key.startsWith(`${archiveId}/`));
if (firstPass.result?.sourceMissingCount !== 1 || secondPass.result?.sourceMissingCount !== 1 || attemptKeys.length !== 1) {
  fail("retry created another prefix or changed the missing count");
}

const gate = { current: false };
let started = 0;
const start = async () => {
  if (!claimDeletionAttempt(gate)) return "blocked";
  try {
    started += 1;
    await Promise.resolve();
    return "started";
  } finally {
    gate.current = false;
  }
};
const parallel = await Promise.all([start(), start()]);
if (started !== 1 || parallel.filter((item) => item === "started").length !== 1 || !parallel.includes("blocked")) {
  fail("parallel start ran twice");
}
if (await start() !== "started") fail("repeat after release did not run");

const note = deletionSourceMissingNote(2);
if (note !== "Удаление завершено; 2 объектов отсутствовали до операции") fail("missing-source sentence");
if (deletionSourceMissingNote(0) || deletionSourceMissingNote("2 объекта ../secret") || deletionSourceMissingNote(1.5)) {
  fail("missing-source sentence accepted an unsafe count");
}
const completed = describeDeletionArchiveOutcome({ archiveStatus: "COMPLETED", sourceMissingCount: 2 });
if (completed.badge !== "Выполнено" || completed.note !== note) fail("completed archive hides a missing source");
const clean = describeDeletionArchiveOutcome({ archiveStatus: "COMPLETED", sourceMissingCount: 0 });
if (clean.note) fail("complete archive without gaps shows a missing-source sentence");
const pending = describeDeletionArchiveOutcome({ archiveStatus: "FAILED", linkedRequestStatus: "pending", sourceMissingCount: 2 });
if (pending.badge !== "Ошибка" || pending.note) fail("unfinished archive says deletion completed");

const flow = read("services/dataService.ts");
const requestFn = flow.slice(flow.indexOf("export const archiveAndExecuteDeletion"), flow.indexOf("export const archiveAndExecuteAdminDeletion"));
const adminFn = flow.slice(flow.indexOf("export const archiveAndExecuteAdminDeletion"), flow.indexOf("export const fetchDeletionArchives"));
const requestCreate = requestFn.slice(requestFn.indexOf("if (!archiveId)"));
const adminCreate = adminFn.slice(adminFn.indexOf("const snapshot = await collectDeletionSnapshot"));
const rollbackHelper = flow.slice(flow.indexOf("const rollbackIfUnowned"), flow.indexOf("const copyUserStorageToArchive"));
if (rollbackHelper.indexOf("archiveInsertConflict") < 0 || rollbackHelper.indexOf("rollbackArchiveObjects") < rollbackHelper.indexOf("archiveInsertConflict")) {
  fail("a conflicting archive can be rolled back");
}
if (!rollbackHelper.includes("throw new Error('Удаление уже выполняется')")) fail("insert conflict does not stop");
for (const [name, body] of [["request", requestCreate], ["direct", adminCreate]]) {
  const copyAt = body.indexOf("copyUserStorageToArchive(");
  const deleteAt = body.indexOf("deleteUser(");
  if (copyAt < 0 || deleteAt < copyAt) fail(`${name} deletion does not copy before deleteUser`);
  if (!body.includes("rollbackIfUnowned(")) fail(`${name} deletion does not protect an existing archive`);
  if (!body.includes("await archiveIdForOperation(operationKey)")) fail(`${name} deletion mints a new archive prefix`);
  if (body.includes("archiveId = crypto.randomUUID()") || body.includes("const archiveId = crypto.randomUUID()")) {
    fail(`${name} deletion still uses a random archive id`);
  }
  if (!body.includes("source_missing_count: archivedCopy.sourceMissingCount")) fail(`${name} snapshot drops the missing count`);
  if (!body.includes("source_missing: archivedCopy.sourceMissing")) fail(`${name} snapshot drops missing sources`);
  if (body.includes(".download(")) fail(`${name} deletion bypasses the shared copy`);
  if (/update\(\{[^}]*COMPLETED[^}]*snapshot/.test(body)) fail(`${name} completion rewrites the snapshot`);
}
if (!requestFn.includes("chooseDeletionArchiveResume") || !adminFn.includes("chooseDeletionArchiveResume")) {
  fail("retry does not resume the same operation");
}
if (requestFn.includes("status: 'FAILED'") || adminFn.includes("status: 'FAILED'")) {
  fail("deletion rewrites archive history through a forbidden status change");
}
const unlinked = flow.slice(flow.indexOf("const rollbackUnlinkedAttempt"), flow.indexOf("const rollbackIfUnowned"));
if (unlinked.indexOf("if (data?.id) return") < 0 || unlinked.indexOf("rollbackArchiveObjects") < unlinked.indexOf("if (data?.id) return")) {
  fail("rollback can delete a linked archive");
}
if (requestFn.includes("notify") || adminFn.includes("telegram")) fail("deletion service sends Telegram");
const purgeAt = flow.indexOf("await purgeUserStorage(userId)");
if (purgeAt < 0 || !flow.slice(flow.indexOf("const purgeUserStorage"), purgeAt).includes("sourceRemovalSucceeded")) {
  fail("source cleanup does not treat 404 as success");
}
const keepFn = requestFn.slice(requestFn.indexOf("resume.action === 'keep'"), requestFn.indexOf("} else {"));
if (keepFn.includes("copyUserStorageToArchive") || keepFn.includes("copyObjectsOrRollback")) {
  fail("resuming a failed archive copies storage again");
}

const dashboard = read("components/dashboards/AdminDashboard.tsx");
const approve = dashboard.slice(dashboard.indexOf("const handleApproveDeletion"), dashboard.indexOf("const handleRejectDeletion"));
const direct = dashboard.slice(dashboard.indexOf("const handleDeleteUser"), dashboard.indexOf("const deletionTargetLabel"));
for (const [name, body, call] of [
  ["request", approve, "await archiveAndExecuteDeletion"],
  ["direct", direct, "await archiveAndExecuteAdminDeletion"],
]) {
  const claim = body.indexOf("claimDeletionAttempt(deletionInFlight)");
  const confirm = body.indexOf("window.confirm");
  const run = body.indexOf(call);
  const release = body.lastIndexOf("deletionInFlight.current = false");
  if (!(claim >= 0 && claim < confirm && confirm < run && release > run)) fail(`${name} deletion is not guarded against a second click`);
}
const notifyAt = approve.indexOf("requestDeletionRequestResolvedTelegramNotify");
const catchAt = approve.indexOf("} catch");
if (!(approve.indexOf("await archiveAndExecuteDeletion") < notifyAt && notifyAt < catchAt)) {
  fail("request notify is not after a successful archive");
}
if (approve.slice(catchAt).includes("requestDeletionRequestResolvedTelegramNotify") || direct.includes("telegram")) {
  fail("failure or direct deletion sends Telegram");
}
if (!approve.includes("deletionSourceMissingNote") || !direct.includes("deletionSourceMissingNote")) {
  fail("deletion success does not report missing sources");
}
if (approve.includes("err.message")) fail("request error toast can reveal an object path");

const helper = read("services/userDeletionArchiveCopy.ts");
for (const forbidden of ["delete_user", "telegram", "smtp", "api.telegram.org", "fetch(", "console."]) {
  if (helper.includes(forbidden)) fail(`archive copy helper contains ${forbidden}`);
}
if (helper.includes("Object not found")) fail("missing detection still depends on the exact storage message");
if (!helper.includes("=== 404")) fail("missing detection does not require HTTP 404");
const panel = read("components/DeletionArchivePanel.tsx");
if (!panel.includes("deletionSourceMissingNote") || panel.includes("f.storage_path") || panel.includes("source_missing.map")) {
  fail("archive panel can present a path or hide a missing source");
}

const workflow = read(".github/workflows/deletion-archive-orphan-discover.yml");
const discoverSql = read("scripts/deletion-archive-orphan-discover.sql");
const discoverShell = read("scripts/deletion-archive-orphan-discover.sh");
if (!workflow.includes("workflow_dispatch:") || /^\s+push:/m.test(workflow) || workflow.includes("${{")) {
  fail("orphan discover workflow is not dispatch-only");
}
if (!workflow.includes("group: vizium-production-change") || !workflow.includes("cancel-in-progress: false")) {
  fail("orphan discover workflow can overlap a production change");
}
if (/\b(delete|update|insert|truncate|drop|alter|grant)\b/i.test(discoverSql)) fail("orphan discover sql can write");
if (!discoverShell.includes("ORPHAN_DISCOVER_OUTPUT_REJECTED") || !discoverShell.includes("TELEGRAM_OUTBOUND_PAUSED_OK")) {
  fail("orphan discover can print an unfiltered result or skip the pause gate");
}

if (failed) {
  console.error(`user-deletion-missing-object-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("user-deletion-missing-object-selftest OK");
