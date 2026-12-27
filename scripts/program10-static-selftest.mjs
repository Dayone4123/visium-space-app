#!/usr/bin/env node
/**
 * Program 10 static checks. No network. No credentials.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXPECTED_FUNCTIONS, deployUiFunctionList, sourceFunctions } from "./program6-edge-inventory.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
};

if (existsSync(join(root, "supabase", "functions", "backup-to-gdrive"))) {
  fail("backup-to-gdrive directory must be removed");
}
if (EXPECTED_FUNCTIONS.includes("backup-to-gdrive")) {
  fail("inventory still lists backup-to-gdrive");
}
if (sourceFunctions().includes("backup-to-gdrive")) {
  fail("source still has backup-to-gdrive");
}
const deploy = deployUiFunctionList();
if (deploy.includes("backup-to-gdrive")) {
  fail("deploy-ui still syncs backup-to-gdrive");
}

const restore = readFileSync(join(root, ".github", "scripts", "program10-restore-isolated.sh"), "utf8");
if (!restore.includes("vizium_restore_p10")) fail("restore missing disposable database name");
if (!restore.includes("REFUSING restore")) fail("restore missing production-target guard");
if (restore.includes("RESTORE_DATABASE_URL is set") === false) {
  fail("restore must refuse RESTORE_DATABASE_URL");
}

const backup = readFileSync(join(root, "scripts", "backup.sh"), "utf8");
if (!backup.includes("purge_ops_retention")) fail("backup.sh missing ops retention purge");
if (!backup.includes("backup-last-status")) fail("backup.sh missing last-status file");

if (!existsSync(join(root, "docs", "ops", "DR.md"))) fail("docs/ops/DR.md missing");

const yml = readFileSync(join(root, ".github", "workflows", "deploy-ui.yml"), "utf8");
if (!yml.includes("20260922120000_program10_ops_retention.sql")) {
  fail("deploy-ui missing Program 10 retention migration");
}
if (!yml.includes("rm -rf /dest/backup-to-gdrive")) {
  fail("deploy-ui must delete leftover backup-to-gdrive on the functions volume");
}

if (process.exitCode) {
  console.error("program10-static-selftest FAILED");
  process.exit(1);
}
console.log("program10-static-selftest OK");
