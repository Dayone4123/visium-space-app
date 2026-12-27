import fs from 'node:fs';
import { Script } from 'node:vm';

const must = (value, message) => {
  if (!value) throw new Error(message);
};

const html = fs.readFileSync('index.html', 'utf8');
const script = fs.readFileSync('public/release-compat.js', 'utf8');
const state = JSON.parse(fs.readFileSync('public/release-state.json', 'utf8'));
const migration = fs.readFileSync('supabase/migrations/20261008115000_client_release_write_gate.sql', 'utf8');
const workflow = fs.readFileSync('.github/workflows/deploy-ui.yml', 'utf8');

new Script(script, { filename: 'public/release-compat.js' });

must(html.includes('<meta name="vizium-client-protocol" content="2">'), 'protocol 2 meta missing');
must(html.indexOf('/release-compat.js') < html.indexOf('/index.tsx'), 'compatibility script must load before app');
must(state.minimumProtocol === 2 && state.writeMode === 'OPEN', 'final release state mismatch');
for (const token of [
  "x-client-info",
  "vizium-protocol/",
  "VIZIUM_CLIENT_UPGRADE_REQUIRED",
  "sessionStorage.setItem(DRAFT_KEY",
  "active.forEach",
  "xhr.abort()",
  "location.reload()",
  "setInterval(pollReleaseState, 15000)",
]) must(script.includes(token), `release compatibility token missing: ${token}`);
for (const token of [
  "app_release_control",
  "vizium_request_client_protocol",
  "assert_vizium_client_write_allowed",
  "vizium_client_write_protocol_guard",
  "information_schema.role_table_grants",
  "request.headers",
  "x-client-info",
]) must(migration.includes(token), `write gate token missing: ${token}`);
for (const token of [
  "content-versions-preflight-ready",
  "protocol=1",
  "CLIENT_PROTOCOL_2_DRAINING",
  "CLIENT_PROTOCOL_GUARDS_REFRESHED",
  "CLIENT_PROTOCOL_2_OPEN",
  "20261008115000_client_release_write_gate.sql",
  "client-release-gate-deploy-selftest.sql",
]) must(workflow.includes(token), `workflow cutover token missing: ${token}`);

console.log('client-release-compat-selftest OK');
