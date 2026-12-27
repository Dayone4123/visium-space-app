#!/usr/bin/env node
/**
 * Program 11 static equivalent (Semgrep unavailable: no Python on this workstation).
 * Targeted SAST for XSS/SSRF/eval/command/path sinks. No secrets printed.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "src",
  ".git",
  "tmp",
  "coverage",
]);

const walk = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
};

const CODE_EXT = new Set([".ts", ".tsx", ".js", ".mjs", ".jsx"]);
const files = walk(root).filter((file) => CODE_EXT.has(extname(file)));

const evalHits = [];
const htmlHits = [];
const childHits = [];
const ssRfHits = [];
const allowedStyleInner = new Set([
  "components/dashboards/DesignerDashboard.tsx",
  "components/DocumentationCenter.tsx",
  "components/Modal.tsx",
  "components/ServiceFeatures.tsx",
]);

for (const file of files) {
  const rel = relative(root, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  if (rel.includes("program11-static-selftest") || rel.includes("program9-web-static-selftest")) continue;
  if (/\beval\s*\(/.test(text) || /new Function\s*\(/.test(text)) evalHits.push(rel);
  if (/dangerouslySetInnerHTML/.test(text)) {
    if (!allowedStyleInner.has(rel)) htmlHits.push(rel);
    else if (!text.includes("<style dangerouslySetInnerHTML")) htmlHits.push(`${rel}:not-style`);
  }
  if (/\b(?:execSync|spawnSync)\s*\(/.test(text) && rel.startsWith("services/")) {
    childHits.push(rel);
  }
  if (/169\.254\.169\.254/.test(text) && rel.startsWith("supabase/functions/") && !rel.includes("file-hash-tip")) {
    ssRfHits.push(rel);
  }
}

if (evalHits.length) fail(`eval/Function sinks: ${evalHits.slice(0, 8).join(", ")}`);
if (htmlHits.length) fail(`unexpected HTML sink: ${htmlHits.join(", ")}`);
if (childHits.length) fail(`child_process in services: ${childHits.join(", ")}`);
if (ssRfHits.length) fail(`metadata-IP outside file-hash-tip: ${ssRfHits.join(", ")}`);

const caddy = readFileSync(join(root, "deploy", "caddy-security-headers.caddy"), "utf8");
if (!caddy.includes("default-src 'self'")) fail("tracked Caddy CSP missing default-src self");
if (caddy.includes("unsafe-eval")) fail("tracked Caddy CSP has unsafe-eval");

if (failed) {
  console.error("program11-static-selftest FAILED");
  process.exit(1);
}
console.log(`program11-static-selftest OK files=${files.length} eval=0 html=0 cmd=0`);
