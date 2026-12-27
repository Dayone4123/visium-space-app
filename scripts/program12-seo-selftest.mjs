#!/usr/bin/env node
/** Program 12 SEO static checks. No network. No legal-text edits. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
const fail = (m) => {
  console.error(`FAIL ${m}`);
  failed += 1;
};

const robots = readFileSync(join(root, "public", "robots.txt"), "utf8");
if (!robots.includes("Sitemap: https://vizium-space.ru/sitemap.xml")) fail("robots missing sitemap URL");
if (!robots.includes("User-agent: *")) fail("robots missing user-agent");
if (/Disallow: \/$/.test(robots)) fail("robots disallows entire site");

const caddy = readFileSync(join(root, "deploy", "caddy-public.Caddyfile"), "utf8");
if (!caddy.includes("rewrite @spa /index.html")) fail("Caddy missing HashRouter-only / rewrite");
if (caddy.includes("try_files {path} /index.html")) fail("Caddy still SPA-fallbacks all missing paths");

const sitemap = readFileSync(join(root, "public", "sitemap.xml"), "utf8");
if (!sitemap.includes("https://vizium-space.ru/")) fail("sitemap missing apex");
if (!sitemap.includes("https://vizium-space.ru/#/terms")) fail("sitemap missing terms");
if (!sitemap.includes("https://vizium-space.ru/#/privacy")) fail("sitemap missing privacy");
if (sitemap.includes("/project/")) fail("sitemap must not list project routes");

const html = readFileSync(join(root, "index.html"), "utf8");
if (!html.includes('rel="canonical"')) fail("index.html missing canonical");
if (!html.includes("https://vizium-space.ru/")) fail("canonical/og origin missing");
if (/rel="canonical"[^>]+http:\/\//.test(html)) fail("http canonical");

const app = readFileSync(join(root, "App.tsx"), "utf8");
if (!app.includes("RouteRobotsMeta")) fail("App.tsx missing RouteRobotsMeta");

if (failed) {
  console.error("program12-seo-selftest FAILED");
  process.exit(1);
}
console.log("program12-seo-selftest OK");
