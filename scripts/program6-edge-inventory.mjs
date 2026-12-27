/** Shared Program 6 Edge inventory. No secrets. */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FUNCTIONS_DIR = join(root, "supabase", "functions");
export const DEPLOY_UI = join(root, ".github", "workflows", "deploy-ui.yml");

export const EXPECTED_FUNCTIONS = [
  "otp-captcha",
  "file-hash-tip",
  "validate-storage-object",
  "file-approval-certificate",
  "generate-legal-docs",
  "consent-certificate",
  "guest-support",
  "telegram-link",
  "max-link",
  "approve-file-deletion",
  "execute-project-deletion",
  "invite-client",
  "telegram-webhook",
  "telegram-bot",
  "max-webhook",
  "notify-chat-message",
  "notify-support-message",
  "notify-files-uploaded",
  "notify-file-comment",
  "notify-file-decision",
  "notify-file-review",
  "notify-file-remark",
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
];

export const CLASSIFICATION = {
  "otp-captcha": "PUBLIC BY DESIGN",
  "guest-support": "GUEST LIMITED",
  "telegram-webhook": "WEBHOOK",
  "telegram-bot": "SERVICE_ROLE / INTERNAL",
  "invite-client": "AUTHENTICATED",
  "generate-legal-docs": "AUTHENTICATED",
  "consent-certificate": "PRIVILEGED USER",
  "approve-file-deletion": "PRIVILEGED USER",
  "execute-project-deletion": "PRIVILEGED USER",
  "file-hash-tip": "AUTHENTICATED",
  "validate-storage-object": "AUTHENTICATED",
  "file-approval-certificate": "AUTHENTICATED",
  "telegram-link": "AUTHENTICATED",
  "max-link": "AUTHENTICATED",
  "max-webhook": "WEBHOOK",
  "terminate-own-account": "AUTHENTICATED",
  "notify-chat-message": "AUTHENTICATED",
  "notify-support-message": "AUTHENTICATED",
  "notify-files-uploaded": "AUTHENTICATED",
  "notify-file-comment": "AUTHENTICATED",
  "notify-file-decision": "AUTHENTICATED",
  "notify-file-review": "AUTHENTICATED",
  "notify-file-remark": "AUTHENTICATED",
  "notify-questionnaire-ready": "AUTHENTICATED",
  "notify-questionnaire-file": "AUTHENTICATED",
  "notify-questionnaire-done": "AUTHENTICATED",
  "notify-project-stage": "AUTHENTICATED",
  "notify-project-assigned": "AUTHENTICATED",
  "notify-registration": "AUTHENTICATED",
  "notify-deletion-request-filed": "AUTHENTICATED",
  "notify-deletion-request-resolved": "PRIVILEGED USER",
  "notify-studio-created": "AUTHENTICATED",
  "notify-studio-invite-sent": "AUTHENTICATED",
  "notify-studio-invite-accepted": "AUTHENTICATED",
  "notify-studio-deletion-requested": "AUTHENTICATED",
  "notify-studio-deletion-cancelled": "AUTHENTICATED",
  "notify-studio-deleted": "AUTHENTICATED",
  "notify-chat-moderation": "AUTHENTICATED",
};

export const PUBLIC_OR_GUEST = new Set(["otp-captcha", "guest-support"]);
export const DISABLED_EARLY = new Set(["telegram-bot"]);

export const unexpectedFunctionDirs = () =>
  readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "_shared")
    .map((entry) => entry.name)
    .filter((name) => !EXPECTED_FUNCTIONS.includes(name));

export const sourceFunctions = () =>
  readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "_shared")
    .map((entry) => entry.name)
    .filter((name) => existsSync(join(FUNCTIONS_DIR, name, "index.ts")))
    .sort();

export const deployUiFunctionList = () => {
  const yml = readFileSync(DEPLOY_UI, "utf8");
  const match = yml.match(/for name in ([^\n]+); do/);
  if (!match) throw new Error("deploy-ui function list missing");
  return match[1].trim().split(/\s+/);
};

export const readFn = (name) => {
  const path = join(FUNCTIONS_DIR, name, "index.ts");
  if (!existsSync(path)) throw new Error(`missing ${name}/index.ts`);
  return readFileSync(path, "utf8");
};
