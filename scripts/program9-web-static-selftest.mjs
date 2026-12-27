#!/usr/bin/env node
/**
 * Program 9 static frontend/browser-security checks.
 * No network. No credentials. Does not treat every grep hit as a finding.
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

const read = (rel) => readFileSync(join(root, rel), "utf8");

const walk = (dir, acc = []) => {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === "src" || name.startsWith(".")) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
};

const REQUIRED_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://api.vizium-space.ru",
  "font-src 'self'",
  "connect-src 'self' https://api.vizium-space.ru wss://api.vizium-space.ru",
  "media-src 'self' blob: https://api.vizium-space.ru",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: https://api.vizium-space.ru",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
];

const vite = read("vite.config.ts");
const caddy = read("deploy/caddy-public.Caddyfile");
const spaMatch = caddy.match(/\nvizium-space\.ru \{([\s\S]*?)\nwww\.vizium-space\.ru \{/);
const spaBlock = spaMatch ? spaMatch[1] : "";
const indexHtml = read("index.html");
const workflow = read(".github/workflows/deploy-ui.yml");
const kong = read("scripts/vps-apply-kong-security.py");
if (!kong.includes("default-src 'self'")) fail("kong-security CSP still frame-ancestors only");
if (kong.includes('Content-Security-Policy": ["frame-ancestors \'none\'"]')) {
  fail("kong-security still overwrites CSP to frame-ancestors only");
}
const anonKey = read("scripts/vps-frontend-anon-key.py");
const safeUrl = read("services/safeUrl.ts");

for (const directive of REQUIRED_CSP) {
  if (!vite.includes(directive)) fail(`vite CSP missing ${directive}`);
  if (!spaBlock.includes(directive)) fail(`Caddy SPA CSP missing ${directive}`);
}
if (/img-src 'self' data: blob: https:(?!\/\/)/.test(vite)) fail("vite img-src still uses https: wildcard");
if (/img-src 'self' data: blob: https:(?!\/\/)/.test(spaBlock)) fail("Caddy SPA img-src still uses https: wildcard");
if (vite.includes("unsafe-eval") || spaBlock.includes("unsafe-eval")) fail("CSP includes unsafe-eval");
if (!vite.includes("sourcemap: false")) fail("vite missing explicit sourcemap: false");
if (indexHtml.includes("maximum-scale") || indexHtml.includes("user-scalable=no")) {
  fail("viewport still disables zoom");
}
if (!safeUrl.includes("noopener,noreferrer")) fail("safeUrl missing noopener");
if (!anonKey.includes("inspect_fail") || !anonKey.includes("kong fallback")) {
  fail("anon-key helper missing per-container inspect fallback");
}
if (!workflow.includes("P9_STEP_p9") || !workflow.includes("program9-web-static-selftest.mjs")) {
  fail("deploy-ui missing Program 9 static step");
}
if (!workflow.includes("P9_CHOWN_DONE")) fail("deploy-ui missing always-chown after docker build");
if (!workflow.includes("program9-header-probes.mjs")) fail("deploy-ui missing Program 9 header probes");

const frontendFiles = walk(root).filter((file) => {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (!/\.(ts|tsx|html|css|mjs)$/.test(file)) return false;
  if (rel.startsWith("scripts/") || rel.startsWith("supabase/") || rel.startsWith("docs/")) return false;
  return true;
});

const innerHtmlFiles = [];
const windowOpenBare = [];
const targetBlankMissingRel = [];
const forbiddenSinks = [];
const envHits = [];

for (const file of frontendFiles) {
  const rel = relative(root, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  if (text.includes("dangerouslySetInnerHTML")) innerHtmlFiles.push(rel);
  if (/\beval\s*\(|new Function\s*\(|document\.write\s*\(|innerHTML\s*=|outerHTML\s*=|insertAdjacentHTML\s*\(/.test(text)) {
    forbiddenSinks.push(rel);
  }
  if (/javascript:/i.test(text) && !rel.endsWith("safeUrl.ts")) forbiddenSinks.push(`javascript:${rel}`);
  if (/data:text\/html/i.test(text)) forbiddenSinks.push(`datahtml:${rel}`);
  const envMatches = text.match(/import\.meta\.env\.[A-Z0-9_]+/g) || [];
  envHits.push(...envMatches.map((name) => `${rel}:${name}`));

  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    const openerIsCleared = lines.slice(index + 1, index + 4).some((next) => /\.opener\s*=\s*null/.test(next));
    if (/window\.open\s*\(/.test(line) && !line.includes("noopener") && !line.includes("openSafeExternal") && !openerIsCleared) {
      windowOpenBare.push(`${rel}:${index + 1}`);
    }
    if (line.includes('target="_blank"')) {
      const window = lines.slice(index, index + 4).join("\n");
      if (!/rel=/.test(window)) targetBlankMissingRel.push(`${rel}:${index + 1}`);
    }
  });
}

const allowedInner = new Set([
  "components/Modal.tsx",
  "components/DocumentationCenter.tsx",
  "components/ServiceFeatures.tsx",
  "components/dashboards/DesignerDashboard.tsx",
]);
for (const file of innerHtmlFiles) {
  if (!allowedInner.has(file)) fail(`unexpected dangerouslySetInnerHTML in ${file}`);
}
for (const file of allowedInner) {
  const text = read(file);
  if (!text.includes("dangerouslySetInnerHTML")) fail(`expected static style sink missing in ${file}`);
  if (/dangerouslySetInnerHTML=\{\{[^}]*\{/.test(text) && /\$\{|user\.|message\.|file\./.test(text.split("dangerouslySetInnerHTML")[1].slice(0, 400))) {
    fail(`dangerouslySetInnerHTML in ${file} looks user-controlled`);
  }
}
if (forbiddenSinks.length) fail(`forbidden DOM sink ${forbiddenSinks.join(",")}`);
if (windowOpenBare.length) fail(`window.open without noopener ${windowOpenBare.join(",")}`);
if (targetBlankMissingRel.length) fail(`target=_blank missing rel ${targetBlankMissingRel.join(",")}`);

const allowedEnv = new Set([
  "import.meta.env.VITE_SUPABASE_URL",
  "import.meta.env.VITE_SUPABASE_ANON_KEY",
  "import.meta.env.DEV",
  "import.meta.env.VITE_ALLOW_PRODUCTION_BACKEND",
]);
for (const hit of envHits) {
  const name = hit.split(":").pop();
  if (!allowedEnv.has(name)) fail(`unexpected frontend env ${hit}`);
}

const app = read("App.tsx");
if (!app.includes("lazy(") || !app.includes("Suspense")) fail("App.tsx missing dashboard lazy/Suspense");
const pdf = read("components/PdfThumbnail.tsx");
if (pdf.includes("from 'pdfjs-dist'") || pdf.includes('from "pdfjs-dist"')) {
  fail("PdfThumbnail still statically imports pdfjs-dist");
}
if (pdf.includes("import('pdfjs-dist')") === false && pdf.includes('import("pdfjs-dist")') === false) {
  fail("PdfThumbnail missing dynamic pdfjs import");
}
if (read("components/Modal.tsx").includes("closeOnEscape") === false) fail("Modal missing closeOnEscape");
if (read("components/legal/ReconsentModal.tsx").includes('role="dialog"') === false) {
  fail("ReconsentModal missing dialog role");
}

const activeExt = new Set([".ts", ".tsx", ".js", ".mjs", ".css", ".html"]);
let googleRuntime = 0;
for (const file of walk(root)) {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (!activeExt.has(extname(file))) continue;
  if (rel.startsWith("docs/") || rel.startsWith("scripts/") || rel.startsWith(".github/")) continue;
  const text = readFileSync(file, "utf8");
  if (/www\.google-analytics\.com|googletagmanager\.com|google-analytics\.com|firebase.*analytics/i.test(text)) {
    googleRuntime += 1;
    fail(`forbidden analytics runtime string in ${rel}`);
  }
}
if (read("components/StrictCookieConsent.tsx").includes("googletagmanager")) {
  fail("cookie consent loads a third-party tracker");
}

const sw = frontendFiles.some((file) => /navigator\.serviceWorker|serviceWorker\.register/.test(readFileSync(file, "utf8")));
if (sw) fail("service worker registration present");

if (failed) {
  console.error(`PROGRAM9_WEB_STATIC_FAIL count=${failed}`);
  process.exit(1);
}
console.log("PROGRAM9_WEB_STATIC_OK");
