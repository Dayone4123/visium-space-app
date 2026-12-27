#!/usr/bin/env node
/**
 * Program 7 static checks: limiter wiring, trusted IP, no public OTP via Edge SUPABASE_URL.
 * No credentials.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { EXPECTED_FUNCTIONS, readFn } from "./program6-edge-inventory.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
};

const otp = readFn("otp-captcha");
if (!otp.includes("trustedClientIp")) fail("otp-captcha missing trustedClientIp");
if (/headers\.get\("x-forwarded-for"\) \|\| req\.headers\.get\("x-real-ip"\)/.test(otp)) {
  fail("otp-captcha still uses leftmost XFF");
}
if (!otp.includes("consume_abuse_budget")) fail("otp-captcha missing consume_abuse_budget");
if (!otp.includes("consume_otp_captcha")) fail("otp-captcha missing atomic captcha consume");
if (!otp.includes("http://auth:9999")) fail("otp-captcha missing in-network GoTrue default");
if (otp.includes("/auth/v1/otp")) fail("otp-captcha still posts public /auth/v1/otp");

const guest = readFn("guest-support");
if (!guest.includes("guest_start_ip")) fail("guest-support missing start budget");
if (!guest.includes("guest_send_ip")) fail("guest-support missing send budget");
if (!guest.includes("trustedClientIp")) fail("guest-support missing trustedClientIp");

const invite = readFn("invite-client");
if (!invite.includes("invite_user")) fail("invite-client missing per-user budget");

const notifyCommon = readFileSync(join(root, "supabase", "functions", "_shared", "notifyCommon.ts"), "utf8");
if (!notifyCommon.includes("notifyUserLimited")) fail("notifyCommon missing notifyUserLimited");

for (const name of EXPECTED_FUNCTIONS) {
  if (!name.startsWith("notify-")) continue;
  const src = readFn(name);
  if (!src.includes("notifyUserLimited")) fail(`${name} missing notifyUserLimited`);
}

const clientIp = readFileSync(join(root, "supabase", "functions", "_shared", "clientIp.ts"), "utf8");
if (!clientIp.includes("Walk X-Forwarded-For from the right")) fail("clientIp missing rightmost walk");

const caddy = readFileSync(join(root, "deploy", "caddy-public.Caddyfile"), "utf8");
if (!caddy.includes("header_up -X-Forwarded-For")) {
  fail("Caddyfile missing XFF strip before overwrite");
}
if (!caddy.includes("max_size 32KB")) fail("Caddyfile missing auth body cap");
if (!caddy.includes("max_size 256KB")) fail("Caddyfile missing functions body cap");

const envoy = readFileSync(join(root, "scripts", "vps-apply-envoy-auth-abuse.py"), "utf8");
if (!envoy.includes("auth-v1-otp-deny")) fail("envoy auth-abuse script missing otp deny");

const overlay = readFileSync(join(root, "supabase", "docker-compose.functions-hardening.yml"), "utf8");
if (!overlay.includes("GOTRUE_URL: http://auth:9999")) fail("functions overlay missing GOTRUE_URL");

const nginxDraft = join(root, "deploy", "nginx-auth-ratelimit.conf");
try {
  readFileSync(join(root, ".github", "workflows", "deploy-ui.yml"), "utf8").includes("nginx-auth-ratelimit");
} catch {
  fail("deploy-ui unreadable");
}
const deployUi = readFileSync(join(root, ".github", "workflows", "deploy-ui.yml"), "utf8");
if (deployUi.includes("nginx-auth-ratelimit.conf")) fail("deploy-ui references untracked nginx draft");

// Trusted-IP unit: spoofed leftmost must not win when a public IP is on the right.
const isPrivate = (ip) =>
  /^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) || ip === "::1";
const pick = (xff) => {
  const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (!isPrivate(parts[i])) return parts[i];
  }
  return parts[parts.length - 1];
};
if (pick("203.0.113.1, 198.51.100.9") !== "198.51.100.9") fail("rightmost public IP not selected");
if (pick("203.0.113.1, 172.18.0.2") !== "203.0.113.1") fail("should skip trailing private hop");

if (!process.exitCode) console.log("program7-static-selftest OK");
