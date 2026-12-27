/**
 * Static checks for the project-deletion phase-1 SQL.
 * No database and no secrets.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migration = readFileSync(
  join(root, "supabase/migrations/20260925143000_project_deletion_jobs.sql"),
  "utf8",
);
const workflow = readFileSync(join(root, ".github/workflows/deploy-ui.yml"), "utf8");
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

const migrationAt = workflow.indexOf("supabase/migrations/20260925143000_project_deletion_jobs.sql");
const guardAt = workflow.indexOf("supabase/migrations/20260925180000_project_deletion_archive_guard.sql");
const avatarsAt = workflow.indexOf("supabase/migrations/20260925120000_avatars_private.sql");
const selftestAt = workflow.indexOf("scripts/project-deletion-deploy-selftest.sql");
const edgeAt = workflow.indexOf("Sync edge functions");
const probesAt = workflow.indexOf("scripts/project-deletion-edge-probes.mjs");
const publishAt = workflow.indexOf("Publish UI after backend is ready");
if (!(avatarsAt >= 0 && migrationAt > avatarsAt && guardAt > migrationAt && selftestAt > guardAt && edgeAt > selftestAt && probesAt > edgeAt && publishAt > probesAt)) {
  fail("deploy order");
}
if (!workflow.includes("ON_ERROR_STOP=1 -f /tmp/project-deletion-deploy-selftest.sql")) {
  fail("selftest stop");
}
if (/DELETE\s+FROM\s+information_schema|FROM\s+pg_class[\s\S]{0,200}DELETE/i.test(migration)) {
  fail("dynamic catalog delete");
}
for (const name of [
  "begin_project_deletion",
  "commit_project_deletion",
  "project_deletion_copy_batch",
  "project_deletion_cleanup_batch",
]) {
  if (!migration.includes(`FUNCTION public.${name}`)) fail(`missing ${name}`);
}
if (!migration.includes("SET search_path = pg_catalog")) fail("search_path");
if (/search_path = pg_catalog, public/.test(migration)) fail("public search_path");
if (migration.includes("manifest_md5") || !migration.includes("manifest_sha256")) fail("sha256");
if (!migration.includes("extensions.digest")) fail("digest");
if (!migration.includes("FOR UPDATE SKIP LOCKED")) fail("skip locked");
if (!migration.includes("claim_token = gen_random_uuid()")) fail("claim token");
if (!migration.includes("project_deletion_claim_lost")) fail("claim lost");
if (!migration.includes("FUNCTION public.list_project_deletion_jobs")) fail("list rpc");
if (!migration.includes("GRANT EXECUTE ON FUNCTION public.list_project_deletion_jobs(integer, timestamptz) TO authenticated")) {
  fail("list grant");
}
if (migration.includes("GRANT EXECUTE ON FUNCTION public.list_project_deletion_jobs(integer, timestamptz) TO service_role")) {
  fail("list granted to service_role");
}
if (migration.includes("project_deletion_mark_item_copied(uuid) TO service_role")) fail("mark without token");
if (/CREATE TEMP TABLE/i.test(migration)) fail("temp table");
if (!migration.includes("project_deletion_missing_pgcrypto")) fail("pgcrypto stop");
if (!migration.includes("REVOKE ALL ON TABLE public.project_deletion_job_items FROM PUBLIC, anon, authenticated")) {
  fail("item grants");
}
if (!migration.includes("FORCE ROW LEVEL SECURITY")) fail("force rls");
const batchGrant = migration.split("GRANT EXECUTE ON FUNCTION public.project_deletion_copy_batch")[1] || "";
if (!batchGrant.startsWith("(uuid, integer) TO service_role")) fail("copy batch grant");
if (migration.includes("GRANT EXECUTE ON FUNCTION public.begin_project_deletion(uuid, uuid) TO service_role")) {
  fail("begin granted to service_role");
}
if (migration.includes("GRANT EXECUTE ON FUNCTION public.project_deletion_copy_batch(uuid, integer) TO authenticated")) {
  fail("copy batch granted to authenticated");
}
if (migration.includes("GRANT EXECUTE ON FUNCTION public.begin_project_deletion(uuid, uuid) TO anon")) {
  fail("begin granted to anon");
}
for (const table of ["consent_logs", "legal_documents", "moderation_alerts", "telegram_dispatch_log"]) {
  if (new RegExp(`DELETE FROM public\\.${table}`, "i").test(migration)) fail(`deletes ${table}`);
}
if (!migration.includes("activity_logs_project_id_fkey")) fail("activity fk check");
if (!migration.includes("DELETE FROM public.files WHERE project_id")) fail("explicit files delete");
if (!migration.includes("DELETE FROM public.messages WHERE project_id")) fail("explicit messages delete");
if (migration.includes("'avatars'") && migration.includes("source_bucket IN ('project-files', 'chat-attachments', 'avatars'")) {
  fail("avatars allowed");
}
const guard = readFileSync(
  join(root, "supabase/migrations/20260925180000_project_deletion_archive_guard.sql"),
  "utf8",
);
if (!guard.includes("bucket_id = 'deletion-archive'")) fail("guard destination");
if (!guard.includes("project_deletion_archive_destination_ok")) fail("guard function");
if (/DELETE\s+FROM\s+public\.project_deletion_jobs/i.test(guard)) fail("guard deletes jobs");
if (/DELETE\s+FROM\s+public\.deletion_archives/i.test(guard)) fail("guard deletes archives");
if (/UPDATE\s+storage\.buckets/i.test(guard)) fail("guard rewrites buckets");
if (!guard.includes("IF v_job.status = 'completed' THEN")) fail("completed replay");

if (failed) {
  console.error(`project-deletion-static-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("project-deletion-static-selftest OK");
