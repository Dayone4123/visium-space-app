#!/usr/bin/env node
/**
 * Program 8 live Storage HTTP probes. Uses the published SPA anon JWT.
 * Never prints tokens or object names. Does not upload to real user prefixes.
 */
const API = process.env.VIZIUM_STORAGE_BASE || "https://api.vizium-space.ru/storage/v1";
const SITE = process.env.VIZIUM_SITE || "https://vizium-space.ru";
const FN = process.env.VIZIUM_FUNCTIONS_BASE || "https://api.vizium-space.ru/functions/v1";

const extractAnon = async () => {
  if (process.env.VIZIUM_ANON_KEY) return process.env.VIZIUM_ANON_KEY;
  const index = await fetch(`${SITE}/`);
  if (!index.ok) throw new Error(`site ${index.status}`);
  const html = await index.text();
  const asset = html.match(/assets\/index-[^"']+\.js/);
  if (!asset) throw new Error("bundle not found");
  const js = await (await fetch(`${SITE}/${asset[0]}`)).text();
  const match = js.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || [];
  const anon = match.find((token) => {
    try {
      const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
      return payload.role === "anon";
    } catch {
      return false;
    }
  });
  if (!anon) throw new Error("anon jwt not found in bundle");
  return anon;
};

const headers = (anon) => ({
  apikey: anon,
  Authorization: `Bearer ${anon}`,
});

const statusOf = async (url, init = {}) => {
  const res = await fetch(url, { redirect: "manual", ...init });
  await res.arrayBuffer().catch(() => undefined);
  return res.status;
};

const denyGet = (status) => status !== 200 && status !== 206;

let failed = 0;
const check = (label, ok) => {
  if (ok) {
    console.log(`PASS ${label}`);
    return;
  }
  failed += 1;
  console.log(`FAIL ${label}`);
};

const main = async () => {
  const anon = await extractAnon();
  const h = headers(anon);

  const buckets = await fetch(`${API}/bucket`, { headers: h });
  const bucketBody = await buckets.text();
  check("anon_list_buckets_empty", buckets.status === 200 && bucketBody.replace(/\s/g, "") === "[]");

  for (const bucket of [
    "project-files",
    "chat-attachments",
    "consent-logs",
    "deletion-archive",
    "legacy-yandex-archive",
    "projects",
  ]) {
    const status = await statusOf(`${API}/object/public/${bucket}/does-not-exist-p8`, { headers: h });
    check(`anon_public_${bucket}_denied`, denyGet(status));
  }

  const avatarMissing = await statusOf(`${API}/object/public/avatars/does-not-exist-p8`, { headers: h });
  // A missing path cannot prove the bucket is private. The canary probe checks a real object.
  check("anon_public_avatars_missing_not_dir_listing", denyGet(avatarMissing) || avatarMissing === 400);

  const render = await statusOf(
    `${API}/render/image/public/project-files/does-not-exist-p8?width=10`,
    { headers: h },
  );
  check("anon_render_private_denied", denyGet(render));

  const list = await fetch(`${API}/object/list/project-files`, {
    method: "POST",
    headers: { ...h, "Content-Type": "application/json" },
    body: JSON.stringify({ prefix: "", limit: 1 }),
  });
  const listText = await list.text();
  const listEmpty = listText.replace(/\s/g, "") === "[]" || listText.replace(/\s/g, "") === "{\"data\":[]}";
  check(
    "anon_list_project_files_denied",
    list.status !== 200 || listEmpty,
  );

  const upload = await fetch(`${API}/object/project-files/audit-program8/anon.txt`, {
    method: "POST",
    headers: { ...h, "Content-Type": "text/plain", "x-upsert": "false" },
    body: "p8",
  });
  await upload.arrayBuffer().catch(() => undefined);
  check("anon_upload_project_files_denied", upload.status !== 200 && upload.status !== 201);

  const guestSign = await fetch(`${FN}/guest-support`, {
    method: "POST",
    headers: { ...h, "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "sign-download",
      guestId: "00000000-0000-4000-8000-000000000000",
      secret: "x".repeat(32),
      storageRef: "chat-attachments/guests/00000000-0000-4000-8000-000000000000/support/x.txt",
    }),
  });
  await guestSign.arrayBuffer().catch(() => undefined);
  check("guest_sign_download_unauth", guestSign.status === 401 || guestSign.status === 403);

  const guestUpload = await fetch(`${FN}/guest-support`, {
    method: "POST",
    headers: { ...h, "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "sign-upload",
      guestId: "00000000-0000-4000-8000-000000000000",
      secret: "x".repeat(32),
      fileName: "x.txt",
      size: 12,
      contentType: "text/plain",
    }),
  });
  await guestUpload.arrayBuffer().catch(() => undefined);
  check("guest_sign_upload_unauth", guestUpload.status === 401 || guestUpload.status === 403);

  if (failed) {
    console.error(`program8-storage-probes FAILED ${failed}`);
    process.exit(1);
  }
  console.log("program8-storage-probes OK");
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "probe_failed");
  process.exit(1);
});
