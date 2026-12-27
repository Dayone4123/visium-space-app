/**
 * Server pause for outbound Telegram. No network, no database, no secrets.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const outboundSrc = read("supabase/functions/_shared/telegramOutbound.ts");
const enabledSource = outboundSrc.match(
  /export const telegramOutboundEnabled[\s\S]*?raw === "on";/,
)?.[0];
const attemptSource = outboundSrc.match(
  /export const recordTelegramAttempt[\s\S]*?\n};/,
)?.[0];
if (!enabledSource || !attemptSource) {
  throw new Error("Unable to load Telegram pause helpers from source");
}

// Node 20 cannot import TypeScript directly. Execute the two small pure helpers
// from their actual source after removing only their TypeScript annotations.
const executableHelpers = `${enabledSource}\n${attemptSource}`
  .replaceAll("export const ", "const ")
  .replaceAll(": string | null | undefined", "")
  .replaceAll(": number", "")
  .replaceAll(": boolean", "");
const { recordTelegramAttempt, telegramOutboundEnabled } = Function(
  `"use strict"; ${executableHelpers}; return { recordTelegramAttempt, telegramOutboundEnabled };`,
)();
const TELEGRAM_OUTBOUND_PAUSE_LOG = outboundSrc.match(
  /TELEGRAM_OUTBOUND_PAUSE_LOG\s*=\s*"([^"]+)"/,
)?.[1];
let failed = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  failed += 1;
};

for (const raw of [undefined, null, "", "off", "0", "1", "yes", "true", "enabled", "ON", "On", " on", "on ", " on ", "\ton", "on\n"]) {
  if (telegramOutboundEnabled(raw)) fail(`value ${JSON.stringify(raw)} must stay paused`);
}
if (telegramOutboundEnabled("on") !== true) {
  fail("exact on must allow sending");
}
if (TELEGRAM_OUTBOUND_PAUSE_LOG !== "telegram outbound paused") fail("pause log changed");
if (/@|chat|email|username|ФИО|Удаление выполнено/i.test(TELEGRAM_OUTBOUND_PAUSE_LOG)) {
  fail("pause log contains personal or message content");
}

const paused = recordTelegramAttempt(undefined, 0);
if (paused.queued !== 0 || paused.botCalls !== 0 || !paused.completed || !paused.paused) {
  fail("paused recipient was queued or sent");
}
const repeated = recordTelegramAttempt("", paused.queued);
if (repeated.queued !== 0 || repeated.botCalls !== 0 || !repeated.completed) {
  fail("repeat while paused created a notification");
}
const allowed = recordTelegramAttempt("on", 0);
if (allowed.queued !== 1 || allowed.botCalls !== 1 || !allowed.completed || allowed.paused) {
  fail("enabled synthetic attempt did not send once");
}
for (const raw of ["ON", " on ", "off", "true", "1", ""]) {
  const existing = recordTelegramAttempt(raw, 3);
  if (existing.queued !== 3 || existing.botCalls !== 0 || !existing.completed || !existing.paused) {
    fail("paused retry of an existing queue row called Bot API");
  }
}

const deletion = read("services/dataService.ts");
const deleteUser = deletion.slice(deletion.indexOf("export const deleteUser"), deletion.indexOf("export const blockUser") > deletion.indexOf("export const deleteUser")
  ? deletion.indexOf("export const ", deletion.indexOf("export const deleteUser") + 10)
  : deletion.indexOf("export const deleteUser") + 800);
if (/telegram|claim_telegram|SEND_NOTIFICATION/i.test(deleteUser)) {
  fail("user deletion itself sends Telegram");
}
const approve = read("components/dashboards/AdminDashboard.tsx");
const approveStart = approve.indexOf("const archived = await archiveAndExecuteDeletion");
const notifyAt = approve.indexOf("requestDeletionRequestResolvedTelegramNotify", approveStart);
if (!(approveStart > 0 && notifyAt > approveStart)) fail("approval notifies before the deletion finishes");
const notifyFn = deletion.slice(
  deletion.indexOf("export const requestDeletionRequestResolvedTelegramNotify"),
  deletion.indexOf("export const updateMessageText"),
);
if (!notifyFn.includes("deletion_request_id") || /TELEGRAM_OUTBOUND|forceTelegram|chat_id/.test(notifyFn)) {
  fail("browser can override the server pause or send a chat id");
}

const common = read("supabase/functions/_shared/notifyCommon.ts");
const claimFn = common.slice(common.indexOf("export const claimAndSendTelegram"), common.indexOf("export const ", common.indexOf("export const claimAndSendTelegram") + 10));
const claimGuard = claimFn.indexOf("readTelegramOutboundEnabled");
const claimRpc = claimFn.indexOf("claim_telegram_dispatch_enabled");
if (!(claimGuard >= 0 && claimRpc > claimGuard)) fail("shared claim writes the queue before the pause");
if (claimFn.includes('"claim_telegram_dispatch"')) fail("shared claim uses the legacy pause stub");
const sendFn = common.slice(common.indexOf("export const sendAppNotification"), common.indexOf("export const loadDirectorId"));
if (!(sendFn.indexOf("readTelegramOutboundEnabled") >= 0 && sendFn.indexOf("readTelegramOutboundEnabled") < sendFn.indexOf("fetch("))) {
  fail("shared sender calls Bot transport before the pause");
}

const directClaimFiles = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.name.endsWith(".ts")) directClaimFiles.push(path);
  }
};
walk(join(root, "supabase/functions"));
for (const path of directClaimFiles) {
  const source = readFileSync(path, "utf8");
  const claimAt = source.search(/claim_telegram_dispatch(?:_batch)?_enabled/);
  if (claimAt < 0) continue;
  const guardAt = source.indexOf("readTelegramOutboundEnabled");
  if (!(guardAt >= 0 && guardAt < claimAt)) fail(`${path} can queue before the pause`);
  if (source.includes('"claim_telegram_dispatch"') || source.includes('"claim_telegram_dispatch_batch"')) {
    fail(`${path} uses the legacy pause stub`);
  }
}

const webhook = read("supabase/functions/telegram-webhook/index.ts");
const secretAt = webhook.indexOf("inboundWebhookAuthorized");
const inboundPause = webhook.indexOf("if (!outboundEnabled())", secretAt);
const supportReplyAt = webhook.indexOf("sendTelegramSupportEntry", inboundPause);
const callbackAt = webhook.indexOf("update.callback_query");
if (!(secretAt >= 0 && inboundPause > secretAt && supportReplyAt > inboundPause && callbackAt > supportReplyAt)) {
  fail("inbound pause is not after the secret check and before message handling");
}
const supportFn = webhook.slice(
  webhook.indexOf("async function sendTelegramSupportEntry"),
  webhook.indexOf("Deno.serve"),
);
if (!supportFn.includes("Открыть поддержку") || !supportFn.includes("SUPPORT_EMAIL")) {
  fail("support-only Telegram reply is missing its fixed support destinations");
}
if (/\.from\(|\.rpc\(|telegram_chat_id|consume_telegram_link_token|message\.text|message\.caption/.test(supportFn)) {
  fail("support-only Telegram reply reads message content or persists a binding");
}
const sendType = webhook.indexOf("update?.type === 'SEND_NOTIFICATION'");
const sendAuth = webhook.indexOf("authenticateSendNotification", sendType);
const sendPause = webhook.indexOf("if (!outboundEnabled())", sendAuth);
const dispatchAt = webhook.indexOf("dispatchSendNotification", sendPause);
if (!(sendType >= 0 && sendAuth > sendType && sendPause > sendAuth && dispatchAt > sendPause)) {
  fail("SEND_NOTIFICATION can reach Bot API before the pause");
}
const apiFn = webhook.slice(webhook.indexOf("async function telegramApi"), webhook.indexOf("async function sendTelegramMessage"));
if (!(apiFn.indexOf("outboundEnabled") >= 0 && apiFn.indexOf("outboundEnabled") < apiFn.indexOf("fetchWithTimeout"))) {
  fail("telegramApi can call Bot API while paused");
}
if (webhook.includes("console.log(TELEGRAM_OUTBOUND_PAUSE_LOG)") !== true) fail("pause log is not the fixed line");
const pauseBranch = apiFn.slice(0, apiFn.indexOf("return;"));
if (!pauseBranch.includes("console.log(TELEGRAM_OUTBOUND_PAUSE_LOG)") || pauseBranch.includes("${")) {
  fail("paused telegramApi logs more than the fixed line");
}

const resolved = read("supabase/functions/notify-deletion-request-resolved/index.ts");
if (!resolved.includes("claimAndSendTelegram")) fail("deletion resolution does not use the shared pause");
if (!resolved.includes('["deletion_request_id"]') && !resolved.includes("RESOLVED_PAYLOAD_KEYS")) {
  fail("deletion resolution payload keys missing");
}
if (/TELEGRAM_OUTBOUND|force_send|bypass/.test(resolved)) fail("deletion resolution accepts a client bypass");

const bot = read("supabase/functions/telegram-bot/index.ts");
if (!bot.includes("unsupported")) fail("dormant telegram-bot no longer rejects SEND_NOTIFICATION");

if (!outboundSrc.includes("raw === \"on\"")) fail("outbound flag is not an exact match");
if (/trim\(\)|toLowerCase\(/.test(outboundSrc)) fail("outbound flag normalizes case or spaces");
if (/req\.|headers|body\[/.test(outboundSrc)) fail("outbound flag can be read from a request");

const pauseSql = read("supabase/migrations/20260927120000_telegram_outbound_pause.sql");
if (!pauseSql.includes("telegram_claim_stub") || !pauseSql.includes("RETURN 'paused'")) {
  fail("legacy claim functions can still queue");
}
if (!pauseSql.includes("enforce_telegram_outbound_pause")) fail("older claim SQL can replace the pause stub");
if (/TELEGRAM_OUTBOUND\s*=\s*on/.test(pauseSql)) fail("migration enables outbound Telegram");

const workflow = read(".github/workflows/deploy-ui.yml");
if (!workflow.includes("supabase/migrations/20260927120000_telegram_outbound_pause.sql")) {
  fail("pause migration is not in the deploy list");
}
if (/TELEGRAM_OUTBOUND\s*=\s*on/.test(workflow)) fail("deploy workflow enables outbound Telegram");
if (!workflow.includes("Keep TELEGRAM_OUTBOUND paused")) {
  fail("rollback note can restore an older Telegram handler while outbound is active");
}
const syncStart = workflow.indexOf("for name in otp-captcha");
const syncList = workflow.slice(syncStart, workflow.indexOf("; do", syncStart));
for (const name of [
  "telegram-webhook",
  "telegram-bot",
  "guest-support",
  "notify-chat-message",
  "notify-support-message",
  "notify-files-uploaded",
  "notify-file-comment",
  "notify-file-decision",
  "notify-questionnaire-ready",
  "notify-questionnaire-file",
  "notify-questionnaire-done",
  "notify-project-stage",
  "notify-project-assigned",
  "notify-registration",
  "notify-deletion-request-filed",
  "notify-deletion-request-resolved",
  "terminate-own-account",
  "notify-studio-created",
  "notify-studio-invite-sent",
  "notify-studio-invite-accepted",
  "notify-studio-deletion-requested",
  "notify-studio-deletion-cancelled",
  "notify-studio-deleted",
  "notify-chat-moderation",
]) {
  if (!syncList.includes(name)) fail(`${name} is missing from the Edge publish step`);
}

const stepAt = (label) => workflow.indexOf(`- name: ${label}`);
const preflightAt = stepAt("Telegram outbound preflight");
const postcheckAt = stepAt("Telegram outbound postcheck");
const buildAt = stepAt("Build frontend");
const sqlAt = stepAt("Apply SQL migrations");
const edgeAt = stepAt("Sync edge functions (CORS allow-list + shared)");
const uiAt = stepAt("Publish UI after backend is ready");
const runtimeAt = stepAt("Apply Edge Functions runtime configuration");
if (!(preflightAt >= 0 && preflightAt < buildAt && preflightAt < sqlAt && preflightAt < edgeAt && preflightAt < uiAt)) {
  fail("telegram preflight is not before SQL, Edge, and UI");
}
if (!(edgeAt < runtimeAt && runtimeAt < postcheckAt && postcheckAt < uiAt)) {
  fail("telegram postcheck is not after the Edge runtime apply and before UI");
}
for (const labelAt of [preflightAt, postcheckAt]) {
  const step = workflow.slice(labelAt, workflow.indexOf("\n      - name:", labelAt + 1));
  if (!step.includes("vps-telegram-outbound-gate.py") || step.includes("--allow-active")) {
    fail("deploy workflow does not enforce paused Telegram mode");
  }
}
if (workflow.includes("Register and verify Telegram webhook")) {
  fail("paused deployment still registers a Telegram webhook");
}
const gate = read("scripts/vps-telegram-outbound-gate.py");
if (!gate.includes('raw == "on"') || /strip\(\)|toLowerCase|lower\(\)/.test(gate.split("def classify")[1]?.split("def ")[0] || "")) {
  fail("deploy gate does not compare the exact Edge environment value");
}
const gateRuntime = gate.split("def assert_workflow_order")[0];
if (/urllib|api\.telegram\.org|import requests|urlopen/.test(gateRuntime)) fail("deploy gate can call Telegram");

const registrar = read("scripts/vps-register-telegram-webhook.py");
const pauseSkip = registrar.indexOf("outbound_enabled");
const registerCall = registrar.indexOf("register(api_base, token, secret)");
if (!(pauseSkip >= 0 && registerCall > pauseSkip)) fail("webhook registration can call Telegram while paused");
if (!registrar.includes('return raw == "on"')) fail("webhook registration does not require exact on");

const link = read("supabase/functions/telegram-link/index.ts");
if (!link.includes("readTelegramOutboundEnabled") || !link.includes("telegram_paused")) {
  fail("Telegram link endpoint remains active while delivery is paused");
}
const linkAuth = link.indexOf("db.auth.getUser");
const linkPause = link.indexOf("readTelegramOutboundEnabled", linkAuth);
const linkToken = link.indexOf("crypto.randomUUID", linkPause);
if (!(linkAuth >= 0 && linkPause > linkAuth && linkToken > linkPause)) {
  fail("Telegram link pause must follow authentication and precede token creation");
}

if (failed) {
  console.error(`telegram-outbound-pause-selftest FAILED ${failed}`);
  process.exit(1);
}
console.log("telegram-outbound-pause-selftest OK");
