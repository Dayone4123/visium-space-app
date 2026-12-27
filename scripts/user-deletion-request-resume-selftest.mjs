/**
 * Decision table for resuming a designer-client deletion archive.
 * No database and no credentials.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chooseDeletionArchiveResume, describeDeletionArchiveOutcome } from "../services/userDeletionResume.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

const fresh = chooseDeletionArchiveResume([]);
if (fresh.action !== "create") fail("new request must create one archive");

const completed = chooseDeletionArchiveResume([{ id: "archive-done", status: "COMPLETED" }]);
if (completed.action !== "idempotent" || completed.id !== "archive-done") fail("completed retry");

const archived = chooseDeletionArchiveResume([{ id: "archive-open", status: "ARCHIVED" }]);
if (archived.action !== "complete" || archived.id !== "archive-open") fail("archived retry");

const failedRow = chooseDeletionArchiveResume([{ id: "archive-failed", status: "FAILED" }]);
if (failedRow.action !== "keep" || failedRow.id !== "archive-failed") fail("failed retry");

const preferOpen = chooseDeletionArchiveResume([
  { id: "archive-failed", status: "FAILED" },
  { id: "archive-open", status: "ARCHIVED" },
]);
if (preferOpen.action !== "complete" || preferOpen.id !== "archive-open") fail("open archive wins over failed");

const prior = describeDeletionArchiveOutcome({ archiveStatus: "FAILED", linkedRequestStatus: "approved" });
if (!prior.priorAttemptCompleted || prior.badge !== "Прежняя попытка" || prior.note !== "Удаление затем выполнено") {
  fail("failed archive with an approved request must read as a completed prior attempt");
}
const stillFailed = describeDeletionArchiveOutcome({ archiveStatus: "FAILED", linkedRequestStatus: "pending" });
if (stillFailed.priorAttemptCompleted || stillFailed.badge !== "Ошибка") fail("pending failed archive must stay an error");
const done = describeDeletionArchiveOutcome({ archiveStatus: "COMPLETED", linkedRequestStatus: "approved" });
if (done.badge !== "Выполнено" || done.priorAttemptCompleted) fail("completed archive label");

const flow = read("services/dataService.ts");
const rpcAt = flow.indexOf("rpc('delete_user_securely'");
const purgeAt = flow.indexOf("await purgeUserStorage(userId)");
if (!(rpcAt >= 0 && purgeAt > rpcAt)) fail("storage purge runs before the user-delete transaction");
const requestFn = flow.slice(flow.indexOf("export const archiveAndExecuteDeletion"), flow.indexOf("export const archiveAndExecuteAdminDeletion"));
if (requestFn.includes("status: 'FAILED'") || requestFn.includes('status: "FAILED"')) {
  fail("request approval rewrites a rolled-back archive to FAILED");
}
if (!requestFn.includes("chooseDeletionArchiveResume")) fail("request approval does not use the resume decision");
const keepFn = requestFn.slice(requestFn.indexOf("resume.action === 'keep'"), requestFn.indexOf("} else {"));
if (keepFn.includes("copyPrefixToArchive") || keepFn.includes("copyObjectToArchive")) {
  fail("resuming a failed archive copies storage again");
}

const admin = read("components/dashboards/AdminDashboard.tsx");
if (!admin.includes("describeDeletionArchiveOutcome")) fail("archive history does not describe a prior failed attempt");
if (!admin.includes("prior_attempt: true") || !admin.includes("outcome: 'completed'") || !admin.includes("archive_status: 'FAILED'")) {
  fail("completed prior attempt is not written to the admin audit");
}
if (admin.includes("archive_status: 'FAILED'") && /prior_attempt: true[\s\S]{0,200}(email|storage_path|object_path)/.test(admin)) {
  fail("prior-attempt audit includes a personal or storage field");
}

const migration = read("supabase/migrations/20260926190000_keep_linked_deletion_requests.sql");
for (const forbidden of [
  "protect_deletion_archive_history",
  "commit_project_deletion",
  "execute-project-deletion",
  "destinationBucket",
]) {
  if (migration.includes(forbidden)) fail(`migration mentions ${forbidden}`);
}
if (!migration.includes("ON DELETE RESTRICT")) fail("migration does not restrict archive request deletes");
if (!migration.includes("DELETE FROM public.deletion_requests WHERE user_id")) fail("unreferenced requests are no longer deleted");
if (!migration.includes("GRANT EXECUTE ON FUNCTION public.delete_user_internal(uuid) TO service_role")) {
  fail("internal delete is not granted to service_role");
}
if (!migration.includes("deletion_archive_request_exists")) fail("second archive for one request is not rejected");
if (!migration.includes("IF NEW.request_id IS NULL THEN")) fail("archives without a request would be rejected");
const revokeAt = migration.lastIndexOf("REVOKE ALL ON FUNCTION public.delete_user_internal(uuid) FROM PUBLIC, anon, authenticated");
const grantAt = migration.indexOf("GRANT EXECUTE ON FUNCTION public.delete_user_internal(uuid) TO service_role");
if (!(revokeAt >= 0 && grantAt > revokeAt)) fail("service_role grant does not follow the client revoke");

const guard = read("supabase/migrations/20260925180000_project_deletion_archive_guard.sql");
const projectFn = read("supabase/functions/execute-project-deletion/orchestrator.ts");
if (!guard.includes("project_deletion_archive_destination_ok")) fail("project guard missing");
if (!projectFn.includes("destinationBucket: ARCHIVE_BUCKET")) fail("project copy destination changed");

if (failed) {
  console.error(`user-deletion-request-resume-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("user-deletion-request-resume-selftest OK");
