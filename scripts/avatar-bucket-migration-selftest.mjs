import { readFileSync } from "node:fs";

const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exit(1);
};

const normalize = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const sql = normalize("supabase/migrations/20260925120000_avatars_private.sql");
const deploy = normalize(".github/workflows/deploy-ui.yml");
const program8 = normalize("scripts/program8-storage-selftest.sql");
const canary = normalize("scripts/avatar-public-canary.mjs");
const hardening = "20260921160000_program8_storage_hardening.sql";
const migration = "20260925120000_avatars_private.sql";
const jobs = "20260925143000_project_deletion_jobs.sql";
const guard = "20260925180000_project_deletion_archive_guard.sql";
const safeAvatarMime = new Set(["image/jpeg", "image/png", "image/webp"]);

// Text scan only. It does not execute SQL. An UPDATE/INSERT of storage.buckets is
// classified from its SET and WHERE clauses. A later migration that changes avatars
// only by calling a function, with no bucket UPDATE/INSERT in its own text, is not
// detected. An INSERT of an avatars row fails closed: VALUES are not treated as proof
// that the new row stays private.
const fileName = (item) => item.split("/").pop();

function orderProblems(listed) {
  const names = listed.map(fileName);
  const required = [hardening, migration, jobs, guard];
  const problems = [];
  for (const name of required) {
    const count = names.filter((item) => item === name).length;
    if (count !== 1) problems.push(`${name} appears ${count} times`);
  }
  const position = Object.fromEntries(required.map((name) => [name, names.indexOf(name)]));
  if (
    required.every((name) => position[name] >= 0)
    && !(position[hardening] < position[migration] && position[migration] < position[jobs] && position[jobs] < position[guard])
  ) {
    problems.push("order is not storage hardening, avatars private, project deletion jobs, then archive guard");
  }
  return problems;
}

function avatarConfigProblems(sql) {
  const executable = sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--.*$/gm, " ");
  const problems = [];
  for (const chunk of executable.split(";")) {
    const insert = chunk.match(/\bINSERT\s+INTO\s+storage\.buckets\b([\s\S]*)$/i);
    if (insert && /'avatars'/i.test(insert[0])) {
      problems.push("inserts an avatars bucket row");
      continue;
    }
    const update = chunk.match(/\bUPDATE\s+storage\.buckets\b([\s\S]*)$/i);
    if (!update) continue;
    const body = update[1];
    const where = body.match(/\bWHERE\b([\s\S]*)$/i)?.[1] ?? "";
    const ids = [
      ...[...where.matchAll(/\bid\s*=\s*'([^']+)'/gi)].map((match) => match[1]),
      ...[...(where.match(/\bid\s+IN\s*\(([^)]*)\)/i)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((match) => match[1]),
    ];
    const target = ids.length === 0
      ? "unknown"
      : ids.every((id) => id === "avatars")
        ? "avatars"
        : ids.every((id) => id !== "avatars")
          ? "other"
          : "mixed";
    if (target === "other") continue;
    const set = body.match(/\bSET\b([\s\S]*?)(?:\bWHERE\b|$)/i)?.[1] ?? "";
    if (/public\s*=\s*true/i.test(set)) problems.push("sets avatars public");
    else if (/public\s*=/i.test(set) && !/public\s*=\s*false\b/i.test(set)) {
      problems.push("avatars public assignment is not classifiable");
    }
    if (/allowed_mime_types/i.test(set)) {
      const types = [...set.matchAll(/'(image\/[^']+)'/gi)].map((match) => match[1].toLowerCase());
      if (types.length === 0) problems.push("avatars mime assignment is not classifiable");
      else if (types.some((type) => !safeAvatarMime.has(type))) problems.push("expands avatars mime");
    }
  }
  return problems;
}

function expectOrderFailure(label, listed) {
  if (orderProblems(listed).length === 0) fail(`negative order case passed: ${label}`);
}
function expectOrderSuccess(label, listed) {
  const problems = orderProblems(listed);
  if (problems.length) fail(`order case failed: ${label}: ${problems.join("; ")}`);
}
function expectConfigFailure(label, sql) {
  if (avatarConfigProblems(sql).length === 0) fail(`negative avatar config case passed: ${label}`);
}
function expectConfigSuccess(label, sql) {
  const problems = avatarConfigProblems(sql);
  if (problems.length) fail(`avatar config case failed: ${label}: ${problems.join("; ")}`);
}

const canonical = [
  `supabase/migrations/${hardening}`,
  "supabase/migrations/20260922120000_program10_ops_retention.sql",
  `supabase/migrations/${migration}`,
  `supabase/migrations/${jobs}`,
  `supabase/migrations/${guard}`,
];
expectOrderSuccess("relative order with a migration between hardening and avatars", canonical);
expectOrderFailure("avatars_private before storage hardening", [
  `supabase/migrations/${migration}`,
  `supabase/migrations/${hardening}`,
  `supabase/migrations/${jobs}`,
]);
expectOrderFailure("project_deletion_jobs before avatars_private", [
  `supabase/migrations/${hardening}`,
  `supabase/migrations/${jobs}`,
  `supabase/migrations/${migration}`,
]);
for (const name of [hardening, migration, jobs, guard]) {
  expectOrderFailure(`duplicate ${name}`, [...canonical, `supabase/migrations/${name}`]);
  expectOrderFailure(`missing ${name}`, canonical.filter((item) => !item.endsWith(`/${name}`)));
}
expectOrderSuccess("safe migration after the archive guard", [
  ...canonical,
  "supabase/migrations/20260926120000_unrelated_safe.sql",
]);
expectOrderFailure("archive guard before project deletion jobs", [
  `supabase/migrations/${hardening}`,
  `supabase/migrations/${migration}`,
  `supabase/migrations/${guard}`,
  `supabase/migrations/${jobs}`,
]);
expectConfigFailure(
  "avatars made public",
  "UPDATE storage.buckets SET public = true WHERE id = 'avatars';",
);
expectConfigFailure(
  "avatars mime expanded",
  "UPDATE storage.buckets SET allowed_mime_types = ARRAY['image/jpeg', 'image/gif']::text[] WHERE id = 'avatars';",
);
expectConfigSuccess(
  "another bucket made public",
  "UPDATE storage.buckets SET public = true WHERE id = 'projects';",
);
expectConfigSuccess(
  "avatars private mime restated",
  "UPDATE storage.buckets SET public = false, allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']::text[] WHERE id = 'avatars';",
);
expectConfigSuccess("migration without bucket config", "CREATE TABLE public.notes (id integer);");

if (!sql.trimStart().startsWith("--") || !/\nBEGIN;\n/.test(`\n${sql}`)) fail("migration does not open one transaction");
if (!sql.trimEnd().endsWith("COMMIT;")) fail("migration does not commit after the checks");
const beginAt = sql.indexOf("\nBEGIN;");
const commitAt = sql.lastIndexOf("\nCOMMIT;");
const updateAt = sql.indexOf("UPDATE storage.buckets");
if (beginAt < 0 || updateAt < beginAt || commitAt < updateAt) fail("UPDATE is outside the transaction");
if ((sql.match(/\bBEGIN;/g) || []).length !== 1 || (sql.match(/\bCOMMIT;/g) || []).length !== 1) {
  fail("migration has more than one transaction");
}
if (!sql.includes("GET DIAGNOSTICS updated_rows = ROW_COUNT;")) fail("row count is not captured");
if (!sql.includes("IF updated_rows <> 1 THEN")) fail("row count is not required to be one");
if (!/SET[\s\S]*public\s*=\s*false/i.test(sql)) fail("public flag is not false");
if (!sql.includes("5242880")) fail("5 MiB limit missing");
for (const mime of ["image/jpeg", "image/png", "image/webp"]) {
  if (!sql.includes(`'${mime}'`)) fail(`missing ${mime}`);
}
for (const mime of ["image/gif", "image/heic", "image/heif", "image/jpg", "image/svg+xml"]) {
  if (sql.includes(`'${mime}'`)) fail(`unexpected mime ${mime}`);
}
const updates = [...sql.matchAll(/UPDATE\s+storage\.buckets[\s\S]*?WHERE\s+([^;]+);/gi)];
if (updates.length !== 1) fail(`expected one bucket update, found ${updates.length}`);
if (updates[0][1].replace(/\s+/g, " ").trim() !== "id = 'avatars'") fail("update target is not only avatars");
const executable = sql.replace(/--.*$/gm, "");
if (/DELETE\s+FROM|TRUNCATE|DROP\s+TABLE|storage\.objects|\bprofiles\b|avatar_url/i.test(executable)) {
  fail("migration deletes objects or rewrites profiles");
}
for (const bucket of ["project-files", "chat-attachments", "consent-logs", "deletion-archive", "projects"]) {
  if (sql.includes(`'${bucket}'`)) fail(`migration mentions ${bucket}`);
}
if (/CREATE\s+POLICY|DROP\s+POLICY|ALTER\s+POLICY/i.test(sql)) fail("migration changes policies");
for (const policy of ["auth_read_vizium_objects", "users_own_storage_prefix", "admins_manage_storage"]) {
  if (!sql.includes(policy)) fail(`policy check missing: ${policy}`);
}
if (!sql.includes("public_read_vizium_buckets")) fail("legacy public policy check missing");
if (!sql.includes("'anon' = ANY (roles)") || !sql.includes("'public' = ANY (roles)")) {
  fail("public role check missing");
}
if (/service_role|CREATE\s+OR\s+REPLACE\s+FUNCTION/i.test(sql)) fail("migration changes roles or functions");
if (sql.includes("public = true")) fail("migration can reopen the bucket");

const loopStart = deploy.indexOf("for f in \\\n");
const loopEnd = deploy.indexOf("\n          do\n", loopStart);
const loop = deploy.slice(loopStart, loopEnd);
const listed = [...loop.matchAll(/supabase\/migrations\/[0-9]+_[a-z0-9_]+\.sql/g)].map((match) => match[0]);
const order = orderProblems(listed);
if (order.length) fail(order.join("; "));
const avatarsAt = listed.findIndex((item) => fileName(item) === migration);
for (const item of listed.slice(avatarsAt + 1)) {
  const later = avatarConfigProblems(normalize(item));
  if (later.length) fail(`${fileName(item)}: ${later.join("; ")}`);
}
if (!deploy.includes('psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -f "/tmp/$base"')) {
  fail("migration step does not stop on the first SQL error");
}
const canaryAt = deploy.indexOf("Anonymous avatar canary");
const publishAt = deploy.indexOf("Publish UI after backend is ready");
const program8At = deploy.indexOf("STOP_CHECK=program8_storage_selftest");
const jobsAt = deploy.indexOf(`supabase/migrations/${jobs}`);
const guardAt = deploy.indexOf(`supabase/migrations/${guard}`);
const selftestAt = deploy.indexOf("scripts/project-deletion-deploy-selftest.sql");
const edgeAt = deploy.indexOf("Sync edge functions");
const probesAt = deploy.indexOf("scripts/project-deletion-edge-probes.mjs");
if (program8At < 0 || canaryAt < program8At || publishAt < canaryAt) {
  fail("canary is not after Program 8 and before UI publish");
}
if (!(jobsAt > deploy.indexOf(`supabase/migrations/${migration}`) && guardAt > jobsAt && selftestAt > guardAt && edgeAt > selftestAt && probesAt > edgeAt && publishAt > probesAt)) {
  fail("archive guard is not applied after the jobs migration and before the SQL self-test, Edge sync, probes, and UI publish");
}
if (deploy.includes("vps-install-mail-templates.sh")) fail("mail installer is part of UI deploy");
if (deploy.includes("public = true")) fail("workflow can reopen a bucket");
if (!deploy.includes("was not switched back to public")) fail("stop report missing");

if (program8.includes("avatars should stay public")) fail("Program 8 still requires a public bucket");
if (!program8.includes("P8 avatars must be private")) fail("Program 8 missing private assertion");
if (!program8.includes("P8 owner cannot read own avatar")) fail("Program 8 missing owner read check");
if (!program8.includes("P8 admin avatar read")) fail("Program 8 missing admin read check");
if (!program8.includes("P8 stranger read avatar")) fail("Program 8 missing stranger read check");
if (!program8.includes("P8 anon avatar rows")) fail("Program 8 missing anonymous check");
if (!program8.includes("IF n <> 2 THEN RAISE EXCEPTION 'P8 project counterpart avatar list") ||
    !program8.includes("IF n <> 0 THEN RAISE EXCEPTION 'P8 owner can read unrelated avatar") ||
    !program8.includes("IF n <> 1 THEN RAISE EXCEPTION 'P8 client cannot read assigned designer avatar")) fail("Program 8 missing list check");
if (!program8.includes("P8 stranger avatar insert not denied")) fail("Program 8 missing stranger insert check");
if (!program8.includes("P8 protect_delete trigger missing")) fail("Program 8 missing protect_delete catalog check");
if (!program8.includes("P8 owner storage policy shape")) fail("Program 8 missing owner policy shape");
if (!program8.includes("P8 admin storage policy shape")) fail("Program 8 missing admin policy shape");
if (!program8.includes("P8 owner prefix predicate")) fail("Program 8 missing owner predicate");
if (!program8.includes("P8 stranger delete predicate")) fail("Program 8 missing stranger predicate");
if (!program8.includes("Direct deletion from storage tables is not allowed")) {
  fail("Program 8 missing direct-delete refusal");
}
if (!program8.includes("P8 protect_delete did not block owner")) fail("Program 8 missing owner delete refusal");
if (!program8.includes("P8 protect_delete did not block admin")) fail("Program 8 missing admin delete refusal");
if (!program8.includes("This does not prove an HTTP Storage API delete.")) {
  fail("Program 8 claims an HTTP Storage delete");
}
if (program8.includes("P8 owner avatar delete=%") || program8.includes("P8 admin avatar delete=%")) {
  fail("Program 8 still expects a successful direct avatar delete");
}
if (!program8.trimEnd().endsWith("ROLLBACK;")) fail("Program 8 self-test does not roll back");

if (!canary.includes('method: "HEAD"')) fail("canary downloads a body");
if (!canary.includes("headers: {}")) fail("canary sends a key");
if (canary.includes("does-not-exist")) fail("canary uses a missing path");
if (!canary.includes("email-logo.png")) fail("canary has no known service object");
if (!canary.includes("--self-test")) fail("canary has no safe test mode");
if (!canary.includes("classifyAvatarProbe")) fail("canary has no status gate");

console.log("avatar-bucket-migration-selftest OK");
