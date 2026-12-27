#!/usr/bin/env node
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const fail = (message) => { throw new Error(`Public site analytics self-test: ${message}`); };

const migration = read('supabase/migrations/20261003230000_public_site_analytics.sql');
for (const required of [
  'public_site_daily_stats',
  "p_event NOT IN ('landing_view', 'start_click')",
  "AT TIME ZONE 'Europe/Moscow'",
  'ENABLE ROW LEVEL SECURITY',
  'REVOKE ALL ON TABLE public.public_site_daily_stats FROM PUBLIC, anon, authenticated',
]) {
  if (!migration.includes(required)) fail(`migration missing ${required}`);
}
for (const forbidden of ['ip_address', 'user_agent', 'visitor_id', 'session_id']) {
  if (migration.includes(forbidden)) fail(`visitor identifier field present: ${forbidden}`);
}

const client = read('services/publicSiteAnalytics.ts');
if (!client.includes("'landing_view'") || !client.includes("'start_click'")) fail('client events missing');
if (/localStorage|sessionStorage|document\.cookie/.test(client)) fail('browser identifier storage is used');

const welcome = read('components/WelcomeScreen.tsx');
if (!welcome.includes('recordLandingView') || !welcome.includes('recordStartClick')) fail('welcome tracking hooks missing');

const webhook = read('supabase/functions/max-webhook/index.ts');
for (const required of ['stats:open', '/stats', 'Статистика сайта', 'public_site_daily_stats']) {
  if (!webhook.includes(required)) fail(`MAX site statistics missing ${required}`);
}
if (!webhook.includes('normalizedRole === "ADMIN"')) fail('MAX statistics are not admin-gated');

const workflow = read('.github/workflows/deploy-ui.yml');
for (const required of [
  '20261003230000_public_site_analytics.sql',
  'public-site-analytics-selftest.mjs',
  'public-site-analytics-deploy-selftest.sql',
]) {
  if (!workflow.includes(required)) fail(`deployment missing ${required}`);
}

console.log('public-site-analytics-selftest OK');
