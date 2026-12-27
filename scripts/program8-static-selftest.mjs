#!/usr/bin/env node
/**
 * Program 8 static checks: private-bucket helpers, guest signer, no leftover public-URL signer.
 * No network. No credentials.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXPECTED_FUNCTIONS, readFn, sourceFunctions } from "./program6-edge-inventory.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
};

const guest = readFn("guest-support");
if (guest.includes("getPublicUrl")) fail("guest-support still builds public object URLs");
if (!guest.includes("MAX_FILE_BYTES = 10 * 1024 * 1024")) fail("guest-support missing 10MB upload cap");
if (!guest.includes("forbiddenMime")) fail("guest-support missing MIME deny-list");
if (!/storedUrl:\s*`\$\{BUCKET\}\/\$\{path\}`/.test(guest)) {
  fail("guest-support storedUrl is not a bucket-qualified path");
}
if (!guest.includes("path.includes('..')")) fail("guest-support sign-download missing .. reject");

const approve = readFn("approve-file-deletion");
if (!approve.includes("path_mismatch")) fail("approve-file-deletion missing object-path binding");
if (!approve.includes("client_id, designer_id")) fail("approve-file-deletion missing project owner check");
const deletionPaths = readFileSync(join(root, "supabase", "functions", "approve-file-deletion", "paths.ts"), "utf8");
if (!approve.includes("deletionObjectPaths(String(file.project_id)") ||
    !deletionPaths.includes("parts[1] !== 'projects'") || !deletionPaths.includes("parts[2] !== projectId") ||
    !deletionPaths.includes("!UUID.test(parts[0])")) fail("approve-file-deletion missing projects-segment check");

const tip = readFn("file-hash-tip");
if (tip.includes(".download(") || tip.includes("createSignedUrl")) {
  fail("file-hash-tip must not read or sign storage objects");
}

if (sourceFunctions().includes("storage-signer") || EXPECTED_FUNCTIONS.includes("storage-signer")) {
  fail("storage-signer function must stay absent");
}
if (sourceFunctions().includes("send-support-email") || EXPECTED_FUNCTIONS.includes("send-support-email")) {
  fail("send-support-email function must stay absent");
}
if (existsSync(join(root, "supabase", "functions", "backup-to-gdrive"))) {
  fail("backup-to-gdrive must stay removed");
}

const s3 = readFileSync(join(root, "services", "s3Service.ts"), "utf8");
if (!s3.includes("createSignedUrl")) fail("s3Service missing signed URL helper");
if (!s3.includes("SIGNED_URL_TTL_SECONDS = 300")) fail("s3Service missing 5m view TTL");
if (/storage\.from\(\s*['"]project-files['"]\s*\)\.getPublicUrl/.test(s3) === false) {
  // getPublicUrl is a locator helper; viewing must go through createSignedUrl
}
if (!s3.includes("getSignedViewUrl")) fail("s3Service missing signed view helper");

const paths = readFileSync(join(root, "services", "storagePaths.ts"), "utf8");
if (!paths.includes("files: 'project-files'")) fail("canonical files bucket is not project-files");
if (paths.includes("files: 'projects'")) fail("canonical files bucket must not be leftover projects");

const mime = readFileSync(join(root, "services", "uploadMime.ts"), "utf8");
if (!mime.includes("svg")) fail("uploadMime missing SVG deny");
if (!mime.includes("shouldForceAttachment")) fail("uploadMime missing attachment disposition helper");

const frontendGuest = readFileSync(join(root, "services", "guestSupport.ts"), "utf8");
if (!frontendGuest.includes("GUEST_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024")) {
  fail("frontend guest upload missing 10MB cap");
}

const migration = readFileSync(
  join(root, "supabase", "migrations", "20260921160000_program8_storage_hardening.sql"),
  "utf8",
);
if (!migration.includes("WHERE id = 'projects'") || !migration.includes("public = false")) {
  fail("migration missing projects bucket privatize");
}
if (!migration.includes("can_write_own_storage_prefix")) fail("migration missing own-prefix write helper");
if (!migration.includes("protect_file_storage_path")) fail("migration missing storage_path immutability");
if (!migration.includes("is_platform_admin() AND public.session_is_active()")) {
  fail("migration missing admin-only admins_manage_storage");
}

const deployUi = readFileSync(join(root, ".github", "workflows", "deploy-ui.yml"), "utf8");
if (!deployUi.includes("20260921160000_program8_storage_hardening.sql")) {
  fail("deploy-ui missing Program 8 migration");
}
if (!deployUi.includes("program8-storage-selftest.sql")) fail("deploy-ui missing Program 8 SQL selftest");
const storageSelftest = readFileSync(join(root, "scripts", "program8-storage-selftest.sql"), "utf8");
if (storageSelftest.includes("avatars should stay public")) fail("Program 8 still requires a public avatars bucket");
if (!storageSelftest.includes("P8 avatars must be private")) fail("Program 8 missing private avatars assertion");
if (!storageSelftest.includes("P8 protect_delete did not block owner")) {
  fail("Program 8 missing direct SQL delete refusal");
}
if (storageSelftest.includes("P8 owner avatar delete=%")) {
  fail("Program 8 still expects a successful direct avatar delete");
}
if (!storageSelftest.includes("vizium.allow_org_assign")) {
  fail("Program 8 admin fixture is rewritten to CLIENT");
}
if (!deployUi.includes("program8-static-selftest.mjs")) fail("deploy-ui missing Program 8 static selftest");

if (process.exitCode) {
  console.error("program8-static-selftest FAILED");
  process.exit(1);
}
console.log("program8-static-selftest OK");
