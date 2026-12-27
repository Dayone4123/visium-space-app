#!/usr/bin/env node
/**
 * Program 6 live negative probes. No Telegram/email/account side effects.
 * Uses the public anon JWT from the published SPA. Never prints it.
 */
import { EXPECTED_FUNCTIONS, PUBLIC_OR_GUEST, DISABLED_EARLY } from "./program6-edge-inventory.mjs";

const API = process.env.VIZIUM_FUNCTIONS_BASE || "https://api.vizium-space.ru/functions/v1";
const SITE = process.env.VIZIUM_SITE || "https://vizium-space.ru";
const SYNTHETIC_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDAiLCJyb2xlIjoiYXV0aGVudGljYXRlZCIsImV4cCI6MTAwMH0.not-a-signature";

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

const UUID = "00000000-0000-4000-8000-000000000000";
const SHA = "a".repeat(64);

const probeBody = (name) => {
  if (name === "otp-captcha") return { action: "unknown" };
  if (name === "guest-support") {
    return { action: "send", guestId: UUID, secret: "x".repeat(32) };
  }
  if (name === "telegram-webhook") {
    return { type: "SEND_NOTIFICATION", title: "x", message: "probe" };
  }
  if (name === "telegram-bot") return {};
  if (name === "file-hash-tip") return { fileId: UUID, sha256: SHA, fileName: "x.bin" };
  if (name === "validate-storage-object") return { bucket: "project-files", path: `${UUID}/probe.bin` };
  if (name === "file-approval-certificate") return { fileId: UUID, approvalVersion: 1 };
  if (name === "generate-legal-docs") {
    return { userId: UUID, fullName: "x", consentDataTransfer: true, consentMarketing: false, source: "registration" };
  }
  if (name === "consent-certificate") return { logId: UUID };
  if (name === "approve-file-deletion") return { fileId: UUID };
  if (name === "execute-project-deletion") return { request_id: UUID };
  if (name === "invite-client") {
    return { projectId: UUID, clientEmail: "probe@example.invalid", projectName: "x", designerName: "x" };
  }
  if (name === "telegram-link") return {};
  if (name === "notify-chat-message" || name === "notify-support-message" || name === "notify-chat-moderation") {
    return { message_id: UUID };
  }
  if (name === "notify-files-uploaded") return { file_ids: [UUID] };
  if (name === "notify-file-comment") return { comment_id: UUID };
  if (name === "notify-file-decision") return { file_id: UUID };
  if (name === "notify-questionnaire-file") return { questionnaire_id: UUID, slot: "designer" };
  if (name === "notify-questionnaire-ready" || name === "notify-questionnaire-done") {
    return { questionnaire_id: UUID };
  }
  if (name === "notify-project-stage") return { project_id: UUID, stage_id: "MEASUREMENTS" };
  if (name === "notify-project-assigned") return { project_id: UUID };
  if (name === "notify-registration" || name === "notify-studio-invite-accepted") return {};
  if (name === "notify-deletion-request-filed" || name === "notify-deletion-request-resolved") {
    return { deletion_request_id: UUID };
  }
  if (name === "terminate-own-account") return { confirmation: "УДАЛИТЬ" };
  if (name === "notify-studio-created") return { organization_id: UUID };
  if (
    name === "notify-studio-invite-sent" ||
    name === "notify-studio-deletion-requested" ||
    name === "notify-studio-deletion-cancelled" ||
    name === "notify-studio-deleted"
  ) {
    return { event_id: UUID };
  }
  return {};
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const call = async (name, { method, headers = {}, body, apikey }) => {
  const init = { method, headers: { ...headers } };
  if (apikey) {
    init.headers.apikey = apikey;
    if (!init.headers.Authorization) init.headers.Authorization = `Bearer ${apikey}`;
  }
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(`${API}/${name}`, init);
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      const blob = text.slice(0, 400);
      if (/service_role|eyJhbGciOi|SMTP_PASS|TELEGRAM_BOT_TOKEN|BEGIN PRIVATE/i.test(text)) {
        throw new Error(`${name} ${method} leaked secret material`);
      }
      return { status: res.status, json, blob, acao: res.headers.get("access-control-allow-origin") };
    } catch (error) {
      lastErr = error;
      await sleep(800 * attempt);
    }
  }
  throw lastErr || new Error(`fetch failed ${method} ${name}`);
};

const expect = (row, ok, detail) => {
  row.result = ok ? "PASS" : "FAIL";
  row.detail = detail;
  if (!ok) {
    console.error(`FAIL ${row.function} ${row.method} ${row.auth} ${detail}`);
    process.exitCode = 1;
  }
};

const main = async () => {
  const anon = await extractAnon();
  const rows = [];
  const record = (row) => {
    rows.push(row);
    return row;
  };

  for (const name of EXPECTED_FUNCTIONS) {
    const options = record({
      function: name,
      method: "OPTIONS",
      auth: "none",
      input: "preflight",
      expected: "200",
      actual: "",
      side_effects: "0",
      result: "",
    });
    const opt = await call(name, { method: "OPTIONS", headers: { Origin: "https://vizium-space.ru", "Access-Control-Request-Method": "POST" } });
    options.actual = String(opt.status);
    expect(options, opt.status === 200 || opt.status === 204, `OPTIONS ${opt.status}`);

    const get = record({
      function: name,
      method: "GET",
      auth: "anon",
      input: "unsupported",
      expected: DISABLED_EARLY.has(name) ? "403/405" : "405",
      actual: "",
      side_effects: "0",
      result: "",
    });
    const got = await call(name, { method: "GET", apikey: anon });
    get.actual = String(got.status);
    const getOk = DISABLED_EARLY.has(name)
      ? [403, 405].includes(got.status)
      : got.status === 405;
    expect(get, getOk, `GET ${got.status} ${got.blob}`);

    const noAuth = record({
      function: name,
      method: "POST",
      auth: "anon-only",
      input: "{}",
      expected: PUBLIC_OR_GUEST.has(name) ? "4xx-no-mutation" : name === "telegram-bot" ? "404" : name === "max-webhook" ? "401/503" : "401",
      actual: "",
      side_effects: "0",
      result: "",
    });
    const body = probeBody(name);
    noAuth.input = Object.keys(body).join(",") || "{}";
    const posted = await call(name, { method: "POST", apikey: anon, body });
    noAuth.actual = String(posted.status);

    if (name === "otp-captcha") {
      expect(noAuth, posted.status === 400, `otp unknown ${posted.status}`);
    } else if (name === "guest-support") {
      expect(noAuth, posted.status === 401, `guest fake session ${posted.status}`);
    } else if (name === "telegram-bot") {
      expect(noAuth, posted.status === 404 && posted.json?.error === "unsupported", `bot ${posted.status} ${posted.blob}`);
    } else if (name === "telegram-webhook") {
      expect(noAuth, posted.status === 401, `webhook send ${posted.status}`);
    } else if (name === "max-webhook") {
      expect(noAuth, posted.status === 401 || posted.status === 503, `MAX webhook ${posted.status}`);
    } else {
      expect(noAuth, posted.status === 401 || posted.status === 403, `missing auth ${posted.status} ${posted.blob}`);
    }
    await sleep(80);
  }

  const malformedTargets = [
    "invite-client",
    "generate-legal-docs",
    "terminate-own-account",
    "notify-chat-message",
    "consent-certificate",
    "approve-file-deletion",
    "telegram-webhook",
    "file-hash-tip",
  ];
  for (const name of malformedTargets) {
    const malformed = record({
      function: name,
      method: "POST",
      auth: "malformed-jwt",
      input: "synthetic",
      expected: name === "telegram-webhook" ? "401" : "401",
      actual: "",
      side_effects: "0",
      result: "",
    });
    const bad = await call(name, {
      method: "POST",
      apikey: anon,
      headers: { Authorization: `Bearer ${SYNTHETIC_JWT}` },
      body: probeBody(name),
    });
    malformed.actual = String(bad.status);
    expect(malformed, bad.status === 401 || bad.status === 403, `malformed ${bad.status} ${bad.blob}`);
    await sleep(80);
  }

  const webhookEmpty = record({
    function: "telegram-webhook",
    method: "POST",
    auth: "anon-only",
    input: "empty-update",
    expected: "401",
    actual: "",
    side_effects: "0",
    result: "",
  });
  const emptyWh = await call("telegram-webhook", { method: "POST", apikey: anon, body: {} });
  webhookEmpty.actual = String(emptyWh.status);
  expect(webhookEmpty, emptyWh.status === 401, `empty webhook ${emptyWh.status}`);

  const huge = record({
    function: "otp-captcha",
    method: "POST",
    auth: "anon-only",
    input: "70k-json",
    expected: "413",
    actual: "",
    side_effects: "0",
    result: "",
  });
  const fat = await call("otp-captcha", {
    method: "POST",
    apikey: anon,
    body: { action: "unknown", pad: "x".repeat(70000) },
  });
  huge.actual = String(fat.status);
  expect(huge, fat.status === 413, `size ${fat.status}`);

  const removed = record({
    function: "backup-to-gdrive",
    method: "POST",
    auth: "none",
    input: "{}",
    expected: "404",
    actual: "",
    side_effects: "0",
    result: "",
  });
  const gone = await call("backup-to-gdrive", { method: "POST", apikey: anon, body: {} });
  removed.actual = String(gone.status);
  expect(removed, gone.status === 404 || gone.status === 500, `removed gdrive ${gone.status}`);

  const passed = rows.filter((row) => row.result === "PASS").length;
  const failed = rows.filter((row) => row.result === "FAIL").length;
  console.log(`program6-edge-negative-probes ${failed ? "FAILED" : "OK"} pass=${passed} fail=${failed}`);
  console.log(`functions=${EXPECTED_FUNCTIONS.length} side_effects_claimed=0`);
};

main().catch((error) => {
  console.error("program6-edge-negative-probes ERROR", error instanceof Error ? error.message : "unknown");
  if (error && typeof error === "object" && "cause" in error) {
    console.error("cause", error.cause instanceof Error ? error.cause.message : String(error.cause));
  }
  process.exit(1);
});
