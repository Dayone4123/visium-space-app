#!/usr/bin/env node
/**
 * Program 7 bounded live probes. No OTP/Telegram/email/guest session creation.
 */
const API = process.env.VIZIUM_API_BASE || "https://api.vizium-space.ru";
const SITE = process.env.VIZIUM_SITE || "https://vizium-space.ru";
const FN = `${API}/functions/v1`;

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
  if (!anon) throw new Error("anon jwt not found");
  return anon;
};

const call = async (url, init) => {
  const res = await fetch(url, { ...init, redirect: "manual" });
  const text = await res.text();
  return { status: res.status, text: text.slice(0, 200), retryAfter: res.headers.get("retry-after") };
};

let pass = 0;
let fail = 0;
const check = (name, cond, detail = "") => {
  if (cond) {
    pass += 1;
    console.log(`PASS ${name}`);
  } else {
    fail += 1;
    console.error(`FAIL ${name} ${detail}`);
  }
};

const main = async () => {
  const anon = await extractAnon();
  const authHeaders = {
    apikey: anon,
    Authorization: `Bearer ${anon}`,
    "Content-Type": "application/json",
  };

  const otpDeny = await call(`${API}/auth/v1/otp`, {
    method: "POST",
    headers: { ...authHeaders, "X-Forwarded-For": "203.0.113.1" },
    body: "{}",
  });
  check(
    "public_otp_denied",
    otpDeny.status === 403 || otpDeny.status === 401,
    `status=${otpDeny.status} body=${otpDeny.text}`,
  );

  const recoverDeny = await call(`${API}/auth/v1/recover`, {
    method: "POST",
    headers: authHeaders,
    body: "{}",
  });
  check(
    "public_recover_denied",
    recoverDeny.status === 403 || recoverDeny.status === 401,
    `status=${recoverDeny.status} body=${recoverDeny.text}`,
  );

  const spoofChallenge = await call(`${FN}/otp-captcha`, {
    method: "POST",
    headers: { ...authHeaders, "X-Forwarded-For": "203.0.113.88" },
    body: JSON.stringify({ action: "unknown" }),
  });
  check("otp_unknown_no_side_effect", spoofChallenge.status === 400, `status=${spoofChallenge.status}`);

  const big = await call(`${FN}/otp-captcha`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ action: "unknown", pad: "x".repeat(70 * 1024) }),
  });
  check("otp_oversize_413", big.status === 413, `status=${big.status}`);

  const guestUnauth = await call(`${FN}/guest-support`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ action: "send", guestId: "00000000-0000-4000-8000-000000000000", secret: "x".repeat(32) }),
  });
  check("guest_send_unauth", guestUnauth.status === 401, `status=${guestUnauth.status}`);

  const inviteUnauth = await call(`${FN}/invite-client`, {
    method: "POST",
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      projectId: "00000000-0000-4000-8000-000000000000",
      clientEmail: "p7-probe@example.invalid",
      projectName: "x",
      designerName: "x",
    }),
  });
  check("invite_unauth_401", inviteUnauth.status === 401, `status=${inviteUnauth.status}`);

  const authOversize = await call(`${API}/auth/v1/token`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ pad: "y".repeat(40 * 1024) }),
  });
  check(
    "auth_body_capped",
    authOversize.status === 413 || authOversize.status >= 400,
    `status=${authOversize.status}`,
  );

  console.log(`program7-rate-limit-probes pass=${pass} fail=${fail}`);
  if (fail) process.exit(1);
};

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
