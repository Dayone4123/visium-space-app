/**
 * Two real PostgreSQL sessions for project-deletion locks.
 * Prints only stable result codes. Requires psql and a migrated database.
 */
import { spawn } from "node:child_process";

const psql = process.env.PSQL ?? "psql";
const env = {
  ...process.env,
  PGHOST: process.env.PGHOST ?? "127.0.0.1",
  PGPORT: process.env.PGPORT ?? "54329",
  PGUSER: process.env.PGUSER ?? "postgres",
  PGDATABASE: process.env.PGDATABASE ?? "vizium_deletion",
};
const admin = "c1111111-1111-4111-8111-111111111111";
const otherAdmin = "c1111111-1111-4111-8111-111111111112";
const request = "c6666666-6666-4666-8666-666666666666";
const project = "c5555555-5555-4555-8555-555555555555";

function session() {
  const child = spawn(psql, ["-v", "ON_ERROR_STOP=1", "-q", "-X", "-A", "-t"], {
    env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (chunk) => {
    out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    out += chunk;
  });
  const send = (sql, timeoutMs = 8000) => new Promise((resolve, reject) => {
    const mark = `MARK_${Math.random().toString(16).slice(2)}`;
    const start = out.length;
    const timer = setTimeout(() => reject(new Error("session_timeout")), timeoutMs);
    const watch = () => {
      const slice = out.slice(start);
      if (slice.includes(mark) || /ERROR:/i.test(slice) || child.exitCode !== null) {
        clearTimeout(timer);
        resolve(slice.replace(mark, "").trim());
        return;
      }
      setTimeout(watch, 20);
    };
    child.stdin.write(`${sql}\n\\echo ${mark}\n`);
    watch();
  });
  return { child, send };
}

function fail(message) {
  console.error(`CONCURRENCY_FAIL ${message}`);
  process.exit(1);
}

const root = session();
const setup = await root.send(`
BEGIN;
INSERT INTO public.profiles (id, role) VALUES
  ('${admin}', 'ADMIN'),
  ('${otherAdmin}', 'ADMIN'),
  ('c2222222-2222-4222-8222-222222222222', 'DESIGNER'),
  ('c3333333-3333-4333-8333-333333333333', 'CLIENT');
INSERT INTO public.projects (id, client_id, designer_id) VALUES (
  '${project}',
  'c3333333-3333-4333-8333-333333333333',
  'c2222222-2222-4222-8222-222222222222'
);
INSERT INTO public.files (id, project_id, storage_path, uploader_id) VALUES (
  'c7777777-7777-4777-8777-777777777777',
  '${project}',
  'c3333333-3333-4333-8333-333333333333/projects/${project}/COVER/keep',
  'c2222222-2222-4222-8222-222222222222'
);
INSERT INTO public.deletion_requests (
  id, user_id, requester_id, request_kind, target_project_id, status, reason
) VALUES (
  '${request}',
  'c3333333-3333-4333-8333-333333333333',
  'c2222222-2222-4222-8222-222222222222',
  'designer_project',
  '${project}',
  'pending',
  'fixture-reason'
);
COMMIT;
`);
if (/ERROR/i.test(setup)) fail("setup");

const holder = session();
await holder.send("BEGIN;");
await holder.send(`SELECT set_config('request.jwt.claim.sub', '${admin}', true);`);
const first = await holder.send(
  `SELECT job_id::text FROM public.begin_project_deletion('${request}'::uuid, NULL);`,
);
const job = first.match(/[0-9a-f-]{36}/i)?.[0];
if (!job) fail("begin_job");

const waiter = session();
await waiter.send("BEGIN;");
await waiter.send("SET lock_timeout = '1s';");
await waiter.send(`SELECT set_config('request.jwt.claim.sub', '${otherAdmin}', true);`);
const waited = await waiter.send(
  `SELECT job_id::text FROM public.begin_project_deletion(NULL, '${project}'::uuid);`,
);
if (!/lock timeout/i.test(waited)) fail("lock_wait");
console.log("WAIT_TIMEOUT");
await holder.send("COMMIT;");

const leak = session();
const leaked = await leak.send(`
BEGIN;
SELECT set_config('request.jwt.claim.sub', '${admin}', true);
COMMIT;
SELECT job_id::text FROM public.begin_project_deletion(NULL, '${project}'::uuid);
`);
if (!/project_deletion_forbidden/i.test(leaked)) fail("jwt_reused");
console.log("JWT_NOT_REUSED");
const replay = session();
const second = await replay.send(`
SELECT set_config('request.jwt.claim.sub', '${otherAdmin}', false);
SELECT job_id::text FROM public.begin_project_deletion(NULL, '${project}'::uuid);
`);
if (!second.includes(job)) fail("replay_job");
const shape = await replay.send(`
SELECT count(*)::text || ':' || count(DISTINCT operation_key)::text
FROM public.project_deletion_jobs WHERE project_id = '${project}'::uuid;
`);
const archiveBefore = await replay.send(
  `SELECT count(*)::text FROM public.deletion_archives WHERE target_project_id = '${project}'::uuid;`,
);
if (!shape.includes("1:1") || !archiveBefore.includes("0")) fail("single_job");
console.log("SAME_JOB");

const claimA = session();
await claimA.send("BEGIN;");
const claimed = await claimA.send(
  `SELECT count(*)::text FROM public.project_deletion_copy_batch('${job}'::uuid, 10);`,
);
if (!claimed.includes("1")) fail("claim_count");
const claimB = session();
const skipped = await claimB.send(
  `SELECT count(*)::text FROM public.project_deletion_copy_batch('${job}'::uuid, 10);`,
);
if (!skipped.includes("0")) fail("skip_locked");
console.log("SKIP_LOCKED");
await claimA.send("ROLLBACK;");
const released = await claimB.send(
  `SELECT count(*)::text FROM public.project_deletion_copy_batch('${job}'::uuid, 10);`,
);
if (!released.includes("1")) fail("lock_release");
const leased = await replay.send(
  `SELECT count(*)::text FROM public.project_deletion_copy_batch('${job}'::uuid, 10);`,
);
if (!leased.includes("0")) fail("lease_held");
await replay.send(
  `UPDATE public.project_deletion_job_items SET claimed_until = clock_timestamp() - interval '1 minute' WHERE job_id = '${job}'::uuid;`,
);
const expired = await replay.send(
  `SELECT count(*)::text FROM public.project_deletion_copy_batch('${job}'::uuid, 10);`,
);
if (!expired.includes("1")) fail("lease_expired");
await replay.send(
  `UPDATE public.project_deletion_job_items SET claimed_until = NULL WHERE job_id = '${job}'::uuid;`,
);
console.log("LOCK_RELEASED");

const dropper = session();
await dropper.send("BEGIN;");
await dropper.send(`SELECT count(*) FROM public.project_deletion_copy_batch('${job}'::uuid, 10);`);
const pidText = await dropper.send("SELECT pg_backend_pid()::text;");
const backend = pidText.match(/\d+/)?.[0];
const killer = session();
await killer.send(`SELECT pg_terminate_backend(${backend});`);
const reclaimed = await replay.send(
  `SELECT count(*)::text FROM public.project_deletion_copy_batch('${job}'::uuid, 10);`,
);
if (!reclaimed.includes("1")) fail("drop_reclaim");
console.log("CONNECTION_DROP_RELEASED");

const wrong = session();
const wrongMark = await wrong.send(`
SELECT public.project_deletion_mark_item_copied(
  (SELECT id FROM public.project_deletion_job_items WHERE job_id = '${job}'::uuid),
  '00000000-0000-4000-8000-000000000099'::uuid
);
`);
if (!/project_deletion_claim_lost/.test(wrongMark)) fail("claim_token");
console.log("CLAIM_TOKEN");

await replay.send(`
SELECT public.project_deletion_mark_item_copied(id, claim_token)
FROM public.project_deletion_job_items WHERE job_id = '${job}'::uuid;
`);
await replay.send(`
INSERT INTO storage.objects (bucket_id, name)
SELECT 'deletion-archive', archive_object_path
FROM public.project_deletion_job_items
WHERE job_id = '${job}'::uuid;
`);
const ready = await replay.send(`SELECT public.project_deletion_finish_archive('${job}'::uuid);`);
if (!ready.includes("ready_for_database_delete")) fail("archive_ready");

const commitA = session();
await commitA.send("BEGIN;");
await commitA.send(`SELECT set_config('request.jwt.claim.sub', '${admin}', true);`);
await commitA.send(`SELECT public.commit_project_deletion('${job}'::uuid);`);
const commitB = session();
await commitB.send("BEGIN;");
await commitB.send("SET lock_timeout = '1s';");
await commitB.send(`SELECT set_config('request.jwt.claim.sub', '${admin}', true);`);
const commitWait = await commitB.send(`SELECT public.commit_project_deletion('${job}'::uuid);`);
if (!/lock timeout/i.test(commitWait)) fail("commit_wait");
await commitA.send("COMMIT;");
const commitReplay = await replay.send(`
SELECT set_config('request.jwt.claim.sub', '${otherAdmin}', false);
SELECT public.commit_project_deletion('${job}'::uuid);
`);
const finals = await replay.send(`
SELECT
  (SELECT count(*) FROM public.deletion_archives WHERE target_project_id = '${project}'::uuid)::text
  || ':' ||
  (SELECT count(*) FROM public.projects WHERE id = '${project}'::uuid)::text
  || ':' ||
  (SELECT status FROM public.deletion_requests WHERE id = '${request}'::uuid);
`);
if (!commitReplay.includes("storage_cleanup_pending") || !finals.includes("1:0:approved")) fail("commit_once");
console.log("ONE_ARCHIVE");
console.log("CONCURRENCY_OK");
for (const open of [root, holder, waiter, leak, replay, claimA, claimB, dropper, killer, commitA, commitB]) {
  open.child.kill();
}
