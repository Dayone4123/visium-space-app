import { readFileSync } from "node:fs";

const text = readFileSync("scripts/vps-install-mail-templates.sh", "utf8");
const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exit(1);
};

if (!text.includes("https://vizium-space.ru/email-logo.png")) fail("site logo check missing");
if (text.includes("/storage/v1/object/public/avatars/")) fail("installer references the public avatars bucket");
if (text.includes("/storage/v1/object/avatars/")) fail("installer uploads into the avatars bucket");
if (!text.includes("/root/vizium-mail-template-backup")) fail("backup directory missing");
if (!text.includes("chmod 600")) fail("backup is not root-only");
if (!text.includes("Rollback:")) fail("rollback instruction missing");
if (!text.includes("wget -qO- http://templates-server/otp.html")) fail("template fetch check missing");
if (!text.includes('test "${count}" -ge 1')) fail("template check can pass empty");
if (/sendmail|mailx|\/auth\/v1\/(otp|recover|magiclink)/i.test(text)) fail("installer can send mail");
if (/GOTRUE_SMTP_(PASS|PASSWORD|USER|HOST|PORT|ADMIN_EMAIL)|service_role/i.test(text)) {
  fail("installer mentions mail credentials");
}
if (text.includes("supabase-db")) fail("installer names the database container");
if (/docker\s+compose[^\n]*\b(down|rm)\b/.test(text)) fail("installer removes compose services");
if (!text.includes("test -f docker-compose.auth-hardening.yml")) fail("auth hardening overlay is not required");
for (const expected of [
  'test "$GOTRUE_RATE_LIMIT_HEADER" = "X-Forwarded-For"',
  'test "$GOTRUE_RATE_LIMIT_EMAIL_SENT" = "15/1h"',
  'test "$GOTRUE_RATE_LIMIT_OTP" = "5"',
  'test "$GOTRUE_RATE_LIMIT_VERIFY" = "8"',
  'test "$GOTRUE_SMTP_MAX_FREQUENCY" = "60s"',
  'test "$GOTRUE_MAILER_OTP_EXP" = "300"',
  'test "$GOTRUE_JWT_EXP" = "900"',
  'test "$GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED" = "true"',
  'test "$GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL" = "10"',
]) {
  if (!text.includes(expected)) fail(`missing post-recreate assertion: ${expected}`);
}

const code = text.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("#"));
const ups = code.filter((line) => /docker\s+compose\b/.test(line) && /\bup\b/.test(line));
if (ups.length !== 2) fail(`expected two targeted compose up lines, found ${ups.length}`);
for (const line of ups) {
  if (!line.includes("-f docker-compose.auth-hardening.yml")) {
    fail("targeted recreate omits auth hardening");
  }
  if (!line.includes("--no-deps") || !line.includes("--force-recreate")) {
    fail("compose up can recreate dependencies");
  }
  if (!/--force-recreate\s+(templates-server|auth)\s*$/.test(line.trim())) {
    fail("compose up target is not auth or the template server");
  }
  if (/\b(db|storage|kong|rest|realtime|functions|edge|studio|imgproxy|supavisor)\b/.test(line)) {
    fail("compose up names another service");
  }
}
const printenv = code.filter((line) => line.includes("printenv"));
if (printenv.length !== 1 || !printenv[0].includes("printenv GOTRUE_MAILER_TEMPLATES_MAGIC_LINK")) {
  fail("printenv is not limited to the template URL");
}
if (code.some((line) => /docker\s+compose\b/.test(line) && /\bup\b/.test(line) && !line.includes("--no-deps"))) {
  fail("a compose up line omits --no-deps");
}

console.log("mail-template-install-selftest OK");
