/**
 * Storage images use a signed URL. CSP stays limited to the official API host.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  reportStorageMediaFailure,
  resetStorageMediaFailuresForTests,
} from "../services/storageMediaFailure.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

const allowedHost = "https://api.vizium-space.ru";
const cspFiles = ["vite.config.ts", "deploy/caddy-public.Caddyfile"];
for (const path of cspFiles) {
  const text = read(path);
  const directives = text.match(/img-src[^"\\;]*/g) || [];
  if (directives.length === 0) fail(`${path} has no img-src`);
  for (const directive of directives) {
    if (!directive.includes(allowedHost)) fail(`${path} img-src omits the API host`);
    if (directive.includes("*")) fail(`${path} img-src is widened`);
    const hosts = directive.match(/https?:\/\/[^\s;`"']+/g) || [];
    if (hosts.length !== 1 || hosts[0] !== allowedHost) fail(`${path} img-src has an unexpected host`);
  }
}

const queue = read("components/DeletionApprovalQueue.tsx");
const lightbox = read("components/ImageLightbox.tsx");
const image = read("components/StorageImage.tsx");
if (queue.includes("src={file.url}") || lightbox.includes("src={file.url}")) {
  fail("a deletion image still uses files.url directly");
}
if (!queue.includes("filePreviewPaths") || !queue.includes("StorageImage")) {
  fail("the deletion queue does not use the signed preview path");
}
if (!lightbox.includes("useStorageUrl") || !lightbox.includes("media.src")) {
  fail("the lightbox does not use a resolved storage URL");
}
if (!image.includes("reportStorageMediaFailure") || !image.includes("Изображение недоступно")) {
  fail("a missing image has no single placeholder report");
}
if (image.includes("console.error")) fail("storage image logs an error object");

resetStorageMediaFailuresForTests();
const warnings = [];
const original = console.warn;
console.warn = (...args) => warnings.push(args);
for (let i = 0; i < 100000; i += 1) reportStorageMediaFailure("same-missing-image");
console.warn = original;
if (warnings.length !== 1 || warnings[0].some((part) => typeof part !== "string")) {
  fail("one missing image was logged more than once or with an object");
}

if (failed) {
  console.error(`storage-image-csp-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("storage-image-csp-selftest OK");
