/**
 * Reproduces the storage-js 2.5.5 same-bucket copy, then checks the replacement request.
 * No network and no object bytes.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sdk = readFileSync(
  join(root, "node_modules/@supabase/storage-js/src/packages/StorageFileApi.ts"),
  "utf8",
);
const adapter = readFileSync(
  join(root, "supabase/functions/execute-project-deletion/storage.ts"),
  "utf8",
);
let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`FAIL ${message}`);
};

const copyStart = sdk.indexOf("async copy(");
const copyEnd = sdk.indexOf("async createSignedUrl(");
const copy = sdk.slice(copyStart, copyEnd);
if (!copy.includes("bucketId: this.bucketId, sourceKey: fromPath, destinationKey: toPath")) {
  fail("sdk copy body changed");
}
if (copy.includes("destinationBucket")) fail("sdk copy gained a destination bucket");
const params = copy.slice(0, copy.indexOf(")")).replace(/\s+/g, " ").trim();
if (params !== "async copy( fromPath: string, toPath: string") fail("sdk signature");

const place = (bucketId, destinationKey) => {
  const buckets = { "project-files": [], "chat-attachments": [], "deletion-archive": [] };
  buckets[bucketId].push(destinationKey);
  return buckets;
};
for (const source of ["project-files", "chat-attachments"]) {
  const placed = place(source, "archive-key");
  if (placed["deletion-archive"].length !== 0 || placed[source].length !== 1) {
    fail(`old copy left ${source}`);
  }
}

if (!adapter.includes('"/storage/v1/object/copy"')) fail("adapter endpoint");
if (!adapter.includes("destinationBucket: args.destinationBucket")) fail("adapter destination field");
if (adapter.includes(".copy(") || adapter.includes("arrayBuffer(") || adapter.includes(".download(")) {
  fail("adapter still uses scoped copy or buffers the object");
}
if (!adapter.includes("83886080") && !adapter.includes("83_886_080")) fail("size limit");

if (failed) {
  console.error(`project-deletion-archive-copy-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("project-deletion-archive-copy-selftest OK");
