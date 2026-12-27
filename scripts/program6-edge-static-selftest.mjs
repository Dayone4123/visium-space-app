#!/usr/bin/env node
/**
 * Program 6 static Edge inventory and forbidden-pattern checks.
 * No network. No credentials.
 */
import {
  CLASSIFICATION,
  DISABLED_EARLY,
  EXPECTED_FUNCTIONS,
  deployUiFunctionList,
  readFn,
  sourceFunctions,
  unexpectedFunctionDirs,
} from "./program6-edge-inventory.mjs";

const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
};

const source = sourceFunctions();
const deployList = deployUiFunctionList();
// The static site release never syncs Edge. Retain the full inventory gate
// for deploy-ui, and still scan all functions in the recovered source tree.
const checkedSeparately = process.argv.includes('--static-ui') ? [
  "account-password", "password-login", "procurement-link-identities", "procurement-product-photo",
] : [];
const expected = [...EXPECTED_FUNCTIONS, ...checkedSeparately].sort();
for (const name of checkedSeparately) {
  const src = readFn(name);
  if (!src.includes("rejectUnwantedRequest(req,")) fail(`${name} missing request guard`);
  if (name !== 'password-login' && !src.includes("auth.getUser(")) fail(`${name} missing authenticated user`);
}

const extraDirs = unexpectedFunctionDirs().filter(name => !checkedSeparately.includes(name));
if (extraDirs.length) fail(`unexpected function dirs: ${extraDirs.join(",")}`);
if (deployList.length !== EXPECTED_FUNCTIONS.length) {
  fail(`deploy-ui count ${deployList.length} !== ${EXPECTED_FUNCTIONS.length}`);
}
if (expected.join(" ") !== [...source].sort().join(" ")) {
  fail(`source dirs !== expected inventory`);
}
if (deployList.slice().sort().join(" ") !== [...EXPECTED_FUNCTIONS].sort().join(" ")) {
  fail(`deploy-ui list !== expected inventory`);
}
for (const name of expected) {
  if (!CLASSIFICATION[name] && !checkedSeparately.includes(name)) fail(`unclassified ${name}`);
}

const telegramBot = readFn("telegram-bot");
if (telegramBot.includes("consume_telegram_link_token")) {
  fail("telegram-bot still consumes link tokens");
}
if (/sendTelegramMessage|api\.telegram\.org/.test(telegramBot)) {
  fail("telegram-bot still calls Telegram");
}
if (!telegramBot.includes('error: "unsupported"') && !telegramBot.includes("error: 'unsupported'")) {
  fail("telegram-bot missing unsupported 404");
}

const otp = readFn("otp-captcha");
if (/payload\.data\s*=\s*body\.data/.test(otp)) fail("otp-captcha forwards body.data");
if (!otp.includes("Access-Control-Allow-Origin\": \"*\"")) fail("otp-captcha public CORS missing");

const webhook = readFn("telegram-webhook");
if (!webhook.includes("rejectUnwantedRequest")) fail("telegram-webhook missing method/size guard");
if (!webhook.includes("webhook_failed")) fail("telegram-webhook missing opaque 500");
if (/TELEGRAM_ADMIN_ID'\) \|\| '6/.test(webhook)) fail("telegram-webhook hardcoded admin chat fallback");

const maxWebhook = readFn("max-webhook");
if (!maxWebhook.includes("X-Max-Bot-Api-Secret") || !maxWebhook.includes("secretsEqual")) {
  fail("max-webhook missing secret verification");
}
if (!maxWebhook.includes("consume_max_link_token")) fail("max-webhook missing one-time link token");

const maxLink = readFn("max-link");
if (!maxLink.includes("auth.getUser") || !maxLink.includes("max_link_tokens")) {
  fail("max-link missing authenticated one-time token flow");
}

for (const name of ["invite-client", "generate-legal-docs", "consent-certificate", "approve-file-deletion", "file-hash-tip", "validate-storage-object", "file-approval-certificate", "guest-support"]) {
  const src = readFn(name);
  if (!src.includes("rejectUnwantedRequest") && !src.includes("method_not_allowed")) {
    fail(`${name} missing method restriction`);
  }
}

const invite = readFn("invite-client");
if (invite.includes("error.message") && invite.includes("Invite failed")) {
  fail("invite-client still returns raw error.message");
}

const legal = readFn("generate-legal-docs");
if (legal.includes("Role Forgery")) fail("generate-legal-docs still leaks forgery string");

const guest = readFn("guest-support");
if (guest.includes("select('*')") || guest.includes('select("*")')) {
  fail("guest-support list/send still select *");
}
if (!guest.includes("FORBIDDEN_SEND_KEYS")) fail("guest-support missing privileged key reject");

const tip = readFn("file-hash-tip");
if (tip.includes("response: payload")) fail("file-hash-tip echoes provider body");
if (!tip.includes("isSafeTipUrl")) fail("file-hash-tip missing URL allow-list");

for (const name of expected) {
  const src = readFn(name);
  if (/\.insert\(\s*body\s*\)/.test(src) || /\.update\(\s*body\s*\)/.test(src)) {
    fail(`${name} mass-assigns request body`);
  }
  if (src.includes("https://esm.sh/")) {
    fail(`${name} floating esm.sh import`);
  }
  if (/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(src)) {
    fail(`${name} looks like a hardcoded JWT`);
  }
  if (/sk_live|service_role":\s*"eyJ|SUPABASE_SERVICE_ROLE_KEY\s*=\s*"eyJ/.test(src)) {
    fail(`${name} hardcoded service credential`);
  }
}

if (!DISABLED_EARLY.has("telegram-bot")) {
  fail("disabled set incomplete");
}

if (process.exitCode) {
  console.error("program6-edge-static-selftest FAILED");
  process.exit(1);
}
console.log("program6-edge-static-selftest OK");
console.log(`source=${source.length} deploy_ui=${deployList.length}`);
console.log(`public=${[...PUBLIC_OR_GUEST_SAFE()].join(",")}`);

function PUBLIC_OR_GUEST_SAFE() {
  return ["otp-captcha", "guest-support", ...checkedSeparately.filter(name => name === "password-login")];
}
