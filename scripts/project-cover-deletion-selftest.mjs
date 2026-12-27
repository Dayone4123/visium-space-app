/**
 * Rejected project cover metadata is omitted.
 * A foreign Storage object is not deleted. The same job can resume once.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

const migration = read("supabase/migrations/20260928120000_project_cover_metadata_rejection.sql");
const commitAt = migration.indexOf("FUNCTION public.commit_project_deletion");
const commit = commitAt >= 0 ? migration.slice(commitAt) : "";
if (!commit || commit.includes("cover_url") || commit.toLowerCase().includes("telegram")) {
  fail("commit stores a cover path or sends a notification");
}
if (!commit.includes("'source', 'cover'") || !commit.includes("'verdict', 'rejected'")) {
  fail("snapshot does not record the omitted cover fact");
}
if (!migration.includes("OLD.status = 'failed_manual_review'") || !migration.includes("v_items = 0")) {
  fail("an existing manual review cannot resume on the same job");
}
if (!migration.includes("rec.source = 'cover'")) fail("the cover exception is not limited to cover metadata");
const snapAt = commit.indexOf("v_snapshot :=");
const insertAt = commit.indexOf("INSERT INTO public.deletion_archives");
const snap = snapAt >= 0 && insertAt > snapAt ? commit.slice(snapAt, insertAt) : "";
if (snap.includes("source_object_path") || snap.includes("cover_url")) fail("snapshot stores a source path");
if (!snap.includes("source_missing_count") || !snap.includes("'verdict', 'source_missing'")) {
  fail("snapshot does not record a missing source");
}
if (!migration.includes("project_deletion_mark_item_source_missing")) fail("missing source is not recorded");
if (!migration.includes("project_deletion_abort_archive_attempt")) fail("partial copy is not aborted");
if (!migration.includes("'source_missing'")) fail("source_missing status is missing");
if (!migration.includes("'copied', 'cleanup_failed', 'source_missing'")) {
  fail("cleanup skips a missing source");
}
if (migration.includes("NOT IN ('cleaned', 'source_missing')")) {
  fail("finish treats a missing source as done");
}
if (!migration.includes("source_absent")) fail("a cleaned missing source would require an archive object");

const dataDir = mkdtempSync(join(tmpdir(), "vizium-cover-pg-"));
const port = "54341";
const init = spawnSync("/usr/lib/postgresql/16/bin/initdb", ["-D", dataDir, "--auth=trust", "--username=postgres"], { encoding: "utf8" });
if (init.status !== 0) {
  console.error(init.stderr);
  process.exit(1);
}
const start = spawnSync("/usr/lib/postgresql/16/bin/pg_ctl", [
  "-D", dataDir,
  "-l", join(dataDir, "server.log"),
  "-o", `-p ${port} -k ${dataDir}`,
  "start",
], { encoding: "utf8" });
if (start.status !== 0) {
  console.error(start.stderr || start.stdout);
  process.exit(1);
}

const psql = (file) => spawnSync("/usr/bin/psql", [
  "-h", dataDir,
  "-p", port,
  "-U", "postgres",
  "-d", "postgres",
  "-v", "ON_ERROR_STOP=1",
  "-f", join(root, file),
], { encoding: "utf8" });

try {
  for (const file of [
    "scripts/project-deletion-isolated-schema.sql",
    "supabase/migrations/20260925143000_project_deletion_jobs.sql",
    "supabase/migrations/20260925180000_project_deletion_archive_guard.sql",
    "supabase/migrations/20260928120000_project_cover_metadata_rejection.sql",
    "scripts/project-deletion-archive-guard-selftest.sql",
    "scripts/project-cover-deletion-selftest.sql",
  ]) {
    const result = psql(file);
    if (result.status !== 0) {
      console.error(result.stdout);
      console.error(result.stderr);
      fail(file);
      break;
    }
  }
} finally {
  spawnSync("/usr/lib/postgresql/16/bin/pg_ctl", ["-D", dataDir, "stop", "-m", "immediate"], { encoding: "utf8" });
  rmSync(dataDir, { recursive: true, force: true });
}

if (failed) {
  console.error(`project-cover-deletion-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("project-cover-deletion-selftest OK");
