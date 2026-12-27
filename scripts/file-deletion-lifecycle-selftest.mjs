/**
 * ACTIVE visualization deletion requests confirmation.
 * It does not call approve-file-deletion.
 * A pending file is confirmed once; a repeat is a no-op.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  claimPendingFileAction,
  claimWorkspaceFileDeletion,
  fileDeletionUserMessage,
  finishPendingFileAction,
  finishWorkspaceFileDeletion,
  resetFileDeletionClaimsForTests,
} from "../services/fileDeletionFlow.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

const workspace = read("components/dashboards/ProjectWorkspace.tsx");
const deleteFn = workspace.slice(
  workspace.indexOf("const handleDeleteFile"),
  workspace.indexOf("const fileDeleteHandler"),
);
if (deleteFn.includes("handleApproveDeletion") || deleteFn.includes("approve-file-deletion")) {
  fail("workspace delete calls approval");
}
if (!deleteFn.includes("handleRequestDeletion") || !deleteFn.includes("claimWorkspaceFileDeletion")) {
  fail("workspace delete does not request an active file");
}
if (deleteFn.includes("console.error")) fail("workspace delete logs the error object");

const queue = read("components/DeletionApprovalQueue.tsx");
const runFn = queue.slice(queue.indexOf("const run ="), queue.indexOf("return ("));
if (!runFn.includes("claimPendingFileAction") || !runFn.includes("file.lifecycleStatus")) {
  fail("queue approval does not require a pending file");
}
if (runFn.includes("err?.message") || runFn.includes("console.error")) fail("queue shows a raw error");

const edge = read("supabase/functions/approve-file-deletion/index.ts");
if (edge.includes("request_file_deletion") || edge.includes(".update(")) {
  fail("approval endpoint creates or rewrites the request");
}
if (!edge.includes("deletion_not_requested") || !edge.includes("path_mismatch")) {
  fail("approval endpoint dropped a refusal");
}
if (!edge.includes("allowedOwners") || !edge.includes("parts[2] !== String(file.project_id)")) {
  fail("approval endpoint weakened the owner or project path check");
}

const service = read("services/fileDeletionService.ts");
const approveFn = service.slice(service.indexOf("export const handleApproveDeletion"), service.indexOf("export const fetchRequesterNames"));
if (!approveFn.includes("PENDING_DELETION") || !approveFn.includes("deletion_not_requested")) {
  fail("approval client can be called for an active file");
}

resetFileDeletionClaimsForTests();
const calls = [];
const approve = async (lifecycle) => {
  if (lifecycle !== "PENDING_DELETION") {
    calls.push("blocked");
    return;
  }
  if (!claimPendingFileAction("file-1", lifecycle, "approve")) {
    calls.push("noop");
    return;
  }
  calls.push("approve");
  finishPendingFileAction("file-1", "approve", true);
};

if (claimWorkspaceFileDeletion("file-1", "ACTIVE") !== true) fail("active file did not claim a request");
if (claimWorkspaceFileDeletion("file-1", "ACTIVE") !== false) fail("parallel request was not blocked");
finishWorkspaceFileDeletion("file-1", true);
if (claimWorkspaceFileDeletion("file-1", "ACTIVE") !== false) fail("repeat request was not idempotent");
if (claimWorkspaceFileDeletion("file-1", "PENDING_DELETION") !== false) fail("pending file used the request claim");
await approve("ACTIVE");
if (calls.includes("approve")) fail("active file called approval");
await approve("PENDING_DELETION");
await approve("PENDING_DELETION");
if (calls.filter((item) => item === "approve").length !== 1 || !calls.includes("noop")) {
  fail("pending approval was not confirmed once");
}

const parallel = await Promise.all([
  (async () => claimPendingFileAction("file-2", "PENDING_DELETION", "approve"))(),
  (async () => claimPendingFileAction("file-2", "PENDING_DELETION", "approve"))(),
]);
if (parallel.filter(Boolean).length !== 1) fail("parallel approval both started");
finishPendingFileAction("file-2", "approve", false);
if (claimPendingFileAction("file-2", "PENDING_DELETION", "approve") !== true) fail("failed approval could not be retried");

const message = await fileDeletionUserMessage({ context: { json: async () => ({ error: "deletion_not_requested" }) } }, "approve");
if (message !== "Файл ещё не отправлен на удаление" || message.includes("Protected")) fail("user message is not specific");
const pathMessage = await fileDeletionUserMessage({ code: "path_mismatch" }, "approve");
if (pathMessage !== "Файл не принадлежит этому проекту") fail("path mismatch message");
const fallback = await fileDeletionUserMessage({ message: "Edge Function returned a non-2xx status code" }, "approve");
if (fallback !== "Не удалось удалить файл" || fallback.includes("Protected") || fallback.includes("non-2xx")) {
  fail("unknown approval error is not a plain sentence");
}

if (failed) {
  console.error(`file-deletion-lifecycle-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("file-deletion-lifecycle-selftest OK");
