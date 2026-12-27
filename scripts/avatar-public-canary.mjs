#!/usr/bin/env node
/**
 * Anonymous canary for the known avatars service object.
 * HEAD only. No anon key, no JWT, no body, no printed URL.
 */
const CANARY = "email-logo.png";

export const classifyAvatarProbe = (status) => {
  if (status === 200 || status === 206) return false;
  if (status >= 300 && status < 400) return false;
  return status >= 400 && status <= 599;
};

const fail = (status) => {
  console.error(`FAIL avatar_public_canary status=${status}`);
  process.exit(1);
};

const selfTest = async () => {
  const source = await import("node:fs").then((fs) =>
    fs.readFileSync(new URL(import.meta.url), "utf8"),
  );
  const missingPath = ["does", "not", "exist"].join("-");
  if (source.includes(missingPath)) fail("random");
  if (/console\.(log|error)\([^)]*CANARY/.test(source)) fail("log");
  if (/console\.(log|error)\([^)]*https?:/.test(source)) fail("log");
  if (!source.includes("headers: {}")) fail("header");
  for (const [status, ok] of [
    [200, false],
    [206, false],
    [302, false],
    [400, true],
    [401, true],
    [403, true],
    [404, true],
    [0, false],
  ]) {
    if (classifyAvatarProbe(status) !== ok) fail(status);
  }
  console.log("avatar-public-canary self-test OK");
};

const live = async () => {
  const base = process.env.VIZIUM_STORAGE_BASE || "https://api.vizium-space.ru/storage/v1";
  const response = await fetch(`${base}/object/public/avatars/${CANARY}`, {
    method: "HEAD",
    redirect: "manual",
    headers: {},
  });
  await response.body?.cancel?.().catch(() => undefined);
  if (!classifyAvatarProbe(response.status)) fail(response.status);
  console.log(`PASS avatar_public_canary status=${response.status}`);
};

if (process.argv.includes("--self-test")) {
  await selfTest();
} else {
  live().catch(() => fail("network"));
}
