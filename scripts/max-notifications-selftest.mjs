#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const fail = (message) => { throw new Error(`MAX self-test: ${message}`); };

const outbound = read('supabase/functions/_shared/maxOutbound.ts');
if (!outbound.includes('raw === "on"')) fail('outbound flag is not fail-safe exact-on');
if (!outbound.includes('https://platform-api2.max.ru')) fail('current MAX API domain missing');
if (!outbound.includes('claim_max_dispatch') || !outbound.includes('mark_max_dispatch')) fail('dispatch claim/mark missing');
if (/payload\.message/.test(outbound)) fail('chat/comment body can reach MAX formatter');
if (!outbound.includes('[контакт скрыт]')) fail('metadata contact masking missing');
if (!outbound.includes('fetchMaxApi')) fail('MAX outbound does not use the pinned-CA HTTP client');
if (!outbound.includes('isMaxNotificationEnabled') || !outbound.includes('max_notification_preferences')) {
  fail('MAX outbound category filters missing');
}
if (!outbound.includes('category === "SUPPORT"') || !outbound.includes('payload.supportBody') || !outbound.includes('payload.contactInfo')) {
  fail('full support details are not isolated to SUPPORT notifications');
}

const maxHttpClient = read('supabase/functions/_shared/maxHttpClient.ts');
const rootCertificate = read('supabase/certs/russian_trusted_root_ca_pem.crt').replace(/\r\n/g, '\n').trim();
const embeddedCertificate = maxHttpClient.match(/`(-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----)`/)?.[1]
  .replace(/\r\n/g, '\n').trim();
if (!maxHttpClient.includes('Deno.createHttpClient') || embeddedCertificate !== rootCertificate) {
  fail('MAX HTTP client is not pinned to the verified root certificate');
}

const webhook = read('supabase/functions/max-webhook/index.ts');
if (!webhook.includes('X-Max-Bot-Api-Secret') || !webhook.includes('secretsEqual')) fail('webhook secret check missing');
if (!webhook.includes('consume_max_link_token')) fail('one-time token consumption missing');
if (!webhook.includes('bot_stopped')) fail('remote disconnect handling missing');
if (!webhook.includes('fetchMaxApi')) fail('MAX webhook does not use the pinned-CA HTTP client');
for (const required of ['message_callback', '/answers?callback_id=', 'nf:set:', 'nf:all:', 'help:open', 'help:settings', 'instructionForRole', 'max_notification_preferences']) {
  if (!webhook.includes(required)) fail(`MAX notification menu missing ${required}`);
}

const filters = read('supabase/functions/_shared/maxNotificationFilters.ts');
for (const required of ['support', 'registration', 'deletion', 'moderation', 'studio', 'files', 'comments', 'decisions', 'chat', 'project']) {
  if (!filters.includes(`"${required}"`)) fail(`MAX filter category missing ${required}`);
}

const guestSupport = read('supabase/functions/guest-support/index.ts');
if (!guestSupport.includes('supportBody: data.payload') || !guestSupport.includes('contactInfo: data.contact_info')) {
  fail('guest support details are missing from admin MAX notification');
}

const supportNotify = read('supabase/functions/notify-support-message/index.ts');
if (!supportNotify.includes('supportBody: payload.supportBody') || !supportNotify.includes('contactInfo: senderType === "user"')) {
  fail('registered support details are missing from admin MAX notification');
}

const link = read('supabase/functions/max-link/index.ts');
if (!link.includes('crypto.randomUUID()') || !link.includes('sha256Hex(raw)')) fail('opaque link token missing');
if (/start=\$\{[^}]*user/i.test(link)) fail('user data appears in start payload');
if (!link.includes('MAX_BOT_TOKEN') || !link.includes('MAX_WEBHOOK_SECRET')) fail('link can be created before bot configuration');

const migration = read('supabase/migrations/20261002160000_max_notifications.sql');
for (const required of ['profiles_protect_max_fields', 'max_link_tokens', 'max_dispatch_log']) {
  if (!migration.includes(required)) fail(`migration missing ${required}`);
}
const filterMigration = read('supabase/migrations/20261003180000_max_notification_filters.sql');
if (!filterMigration.includes('max_notification_preferences') || !filterMigration.includes('revoke all')) {
  fail('MAX filter preferences are not server-only');
}
const deploySelftest = read('scripts/max-notifications-deploy-selftest.sql');
if (!deploySelftest.includes('MAX_NOTIFICATIONS_DEPLOY_SELFTEST_OK')) fail('database deploy self-test missing');

const workflow = read('.github/workflows/deploy-ui.yml');
for (const required of ['20261002160000_max_notifications.sql', '20261003180000_max_notification_filters.sql', 'max-link', 'max-webhook', 'vps-register-max-webhook.py']) {
  if (!workflow.includes(required)) fail(`deployment missing ${required}`);
}
const runtimeStep = workflow.indexOf('Apply Edge Functions runtime configuration');
const webhookStep = workflow.indexOf('Register MAX webhook when configured');
if (runtimeStep < 0 || webhookStep < 0 || runtimeStep > webhookStep) fail('MAX webhook runs before Edge runtime configuration');

const overlay = read('supabase/docker-compose.functions-hardening.yml');
for (const required of ['MAX_BOT_TOKEN', 'MAX_WEBHOOK_SECRET', 'MAX_BOT_USERNAME', 'MAX_OUTBOUND', 'DENO_CERT', 'max-ca-bundle.crt']) {
  if (!overlay.includes(required)) fail(`Edge runtime overlay missing ${required}`);
}

const runtimeApply = read('scripts/vps-apply-functions-gotrue.py');
if (!runtimeApply.includes('MAX_CA_FILES') || !runtimeApply.includes('hashlib.sha256')) fail('MAX CA fingerprint verification missing');

const configure = read('scripts/vps-configure-max.py');
if (!configure.includes('getpass.getpass') || !configure.includes('secrets.token_urlsafe')) fail('secure VPS credential installer missing');

console.log('max-notifications-selftest OK');
