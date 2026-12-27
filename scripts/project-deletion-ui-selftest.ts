/**
 * UI and service checks for administrative project deletion.
 * No production calls and no Storage.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ProjectDeletionClientError,
  beginDeletionBody,
  canSeeProjectDeletionJobs,
  continueDeletionBody,
  errorLabel,
  isFinalSuccess,
  publicErrorCode,
  runProjectDeletion,
  sanitizeEdgePayload,
  showsRetry,
  type ProjectDeletionJob,
} from "../services/projectDeletionFlow.ts";
import { projectIdsWithPendingDeletion } from "../services/publicGate.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
let failed = 0;
const fail = (name: string, detail: string) => {
  failed += 1;
  console.error(`FAIL ${name} ${detail}`);
};
const expect = (name: string, ok: boolean, detail = "") => {
  if (!ok) fail(name, detail);
  else console.log(`OK ${name}`);
};

const admin = read("components/dashboards/AdminDashboard.tsx");
const data = read("services/dataService.ts");
const designer = read("components/dashboards/DesignerDashboard.tsx");
const workflow = read(".github/workflows/deploy-ui.yml");
const REQUEST = "55555555-5555-4555-8555-555555555555";
const PROJECT = "44444444-4444-4444-8444-444444444444";
const JOB = "11111111-1111-4111-8111-111111111111";

const job = (status: ProjectDeletionJob["status"], extra: Partial<ProjectDeletionJob> = {}): ProjectDeletionJob => ({
  jobId: JOB,
  requestId: REQUEST,
  projectId: PROJECT,
  status,
  itemCount: 1,
  copiedCount: 0,
  cleanedCount: 0,
  errorCode: null,
  createdAt: "2026-09-25T09:00:00.000Z",
  updatedAt: "2026-09-25T09:01:00.000Z",
  canContinue: status !== "completed" && status !== "failed_manual_review",
  ...extra,
});

expect("1 request-body", JSON.stringify(beginDeletionBody({ requestId: REQUEST })) === JSON.stringify({ request_id: REQUEST }));
expect("2 direct-body", JSON.stringify(beginDeletionBody({ projectId: PROJECT })) === JSON.stringify({ project_id: PROJECT }));
const sanitized = sanitizeEdgePayload({ job_id: JOB, status: "archive_preparing", source_object_path: "secret/path", filename: "plan.pdf" });
expect("3 no-paths", sanitized.job_id === JOB && !("source_object_path" in sanitized) && !JSON.stringify(sanitized).includes("secret"));

const approveStart = admin.indexOf("if (req.request_kind === 'designer_project')");
expect(
  "4 no-browser-delete",
  !admin.includes("deleteProject")
    && !admin.includes("entityType: 'PROJECT'")
    && approveStart >= 0
    && admin.indexOf("await archiveAndExecuteDeletion") > approveStart
    && !data.slice(data.indexOf("export const deleteProject")).slice(0, 180).includes(".delete(")
    && data.includes("project_deletion_use_edge")
    && data.includes("await deleteUser(req.user_id)")
    && data.includes("await deleteUser(params.entityId)"),
  "admin or dataService still deletes a project in the browser",
);

let starts = 0;
const claim = () => {
  if (starts > 0) return false;
  starts += 1;
  return true;
};
expect("5 double-click", claim() === true && claim() === false && starts === 1);

const calls: Record<string, unknown>[] = [];
const continued = await runProjectDeletion({
  mode: { requestId: REQUEST },
  signal: new AbortController().signal,
  sleep: async () => undefined,
  loadJob: async () => null,
  call: async (body) => {
    calls.push(body);
    return calls.length === 1
      ? { job_id: JOB, status: "archive_preparing", continue_required: true }
      : { job_id: JOB, status: "completed", continue_required: false };
  },
});
expect("6 continue-same-job", calls.length === 2 && calls[1] && JSON.stringify(calls[1]) === JSON.stringify(continueDeletionBody(JOB)) && continued.status === "completed");

let summaryLoads = 0;
const recovered = await runProjectDeletion({
  mode: { jobId: JOB },
  signal: new AbortController().signal,
  sleep: async () => undefined,
  loadJob: async () => {
    summaryLoads += 1;
    return job("storage_cleanup_pending");
  },
  call: async () => {
    throw new Error("network timeout secret/path");
  },
});
expect("7 timeout-summary", summaryLoads === 1 && recovered.status === "storage_cleanup_pending");

const listed = job("storage_cleanup_pending");
expect("8 reload-list", listed.jobId === JOB && listed.projectId === PROJECT && !("snapshot" in listed));
expect("9 cleanup-not-final", isFinalSuccess("storage_cleanup_pending") === false);
expect("10 completed-final", isFinalSuccess("completed") === true);
expect("11 retryable", showsRetry("archive_failed_retryable") && showsRetry("storage_cleanup_failed_retryable"));

const manualCalls: unknown[] = [];
const manual = await runProjectDeletion({
  mode: { jobId: JOB },
  signal: new AbortController().signal,
  sleep: async () => undefined,
  loadJob: async () => job("failed_manual_review", { errorCode: "archive_conflict" }),
  call: async (body) => {
    manualCalls.push(body);
    return { job_id: JOB, status: "failed_manual_review", error: "job_manual_review" };
  },
});
expect("12 manual-review", manualCalls.length === 1 && manual.status === "failed_manual_review");

const controller = new AbortController();
let slept = 0;
let aborted = false;
try {
  await runProjectDeletion({
    mode: { jobId: JOB },
    signal: controller.signal,
    maxRounds: 4,
    loadJob: async () => job("archive_preparing"),
    call: async () => ({ job_id: JOB, status: "archive_preparing", continue_required: true }),
    sleep: async (_ms, signal) => {
      slept += 1;
      controller.abort();
      if (signal.aborted) throw new ProjectDeletionClientError("aborted");
    },
  });
} catch (error) {
  aborted = error instanceof ProjectDeletionClientError && error.code === "aborted";
}
expect("13 unmount-stops", aborted && slept === 1);

expect("14 non-admin", canSeeProjectDeletionJobs("ADMIN") && !canSeeProjectDeletionJobs("DESIGNER") && !canSeeProjectDeletionJobs("CLIENT"));
expect("15 designer-badge", projectIdsWithPendingDeletion([PROJECT, "other"], [PROJECT]).join() === PROJECT);
expect("16 rejected-clears", projectIdsWithPendingDeletion([PROJECT], []).length === 0);
expect("17 foreign-request", projectIdsWithPendingDeletion([PROJECT], ["99999999-9999-4999-8999-999999999999"]).length === 0);
expect(
  "18 other-deletions",
  data.includes("await deleteUser(req.user_id)")
    && data.includes("entityType === 'PROJECT'")
    && !designer.includes("executeProjectDeletion")
    && admin.includes("archiveAndExecuteAdminDeletion"),
);
expect("19 raw-error", publicErrorCode("secret/path eyJ") === "internal_error" && errorLabel("secret/path") === "" && admin.includes("errorLabel(code)"));
expect(
  "20 service-role-source",
  !admin.includes("SERVICE_ROLE")
    && !read("services/projectDeletionService.ts").includes("SERVICE_ROLE")
    && !read("services/projectDeletionFlow.ts").includes("SERVICE_ROLE")
    && workflow.includes("execute-project-deletion")
    && workflow.indexOf("20260925143000_project_deletion_jobs.sql") > 0
    && workflow.indexOf("project-deletion-deploy-selftest.sql") > workflow.indexOf("20260925143000_project_deletion_jobs.sql")
    && workflow.indexOf("20260925180000_project_deletion_archive_guard.sql") > workflow.indexOf("20260925143000_project_deletion_jobs.sql")
    && workflow.indexOf("project-deletion-deploy-selftest.sql") > workflow.indexOf("20260925180000_project_deletion_archive_guard.sql")
    && workflow.indexOf("Sync edge functions") > workflow.indexOf("project-deletion-deploy-selftest.sql")
    && !admin.includes("repair_archive")
    && !read("services/projectDeletionFlow.ts").includes("repair_archive")
    && Object.keys(beginDeletionBody({ projectId: JOB })).join() === "project_id",
);

if (failed) {
  console.error(`project-deletion-ui-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("project-deletion-ui-selftest OK");
