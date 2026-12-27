import { readFileSync, statSync } from 'node:fs';

const logoUrl = 'https://vizium-space.ru/email-logo.png';
const files = [
  'supabase/templates/otp.html',
  'supabase/templates/invite-client.html',
  'supabase/functions/invite-client/index.ts',
  'scripts/vps-install-mail-templates.sh',
];

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  if (!text.includes(logoUrl)) {
    console.error(`FAIL ${file} missing site logo URL`);
    process.exit(1);
  }
  if (text.includes('/storage/v1/object/public/avatars/')) {
    console.error(`FAIL ${file} still references the public avatars bucket`);
    process.exit(1);
  }
  if (text.includes('/storage/v1/object/avatars/')) {
    console.error(`FAIL ${file} still uploads into the avatars bucket`);
    process.exit(1);
  }
}

const logo = statSync('public/email-logo.png');
if (logo.size < 1000) {
  console.error('FAIL public/email-logo.png is empty');
  process.exit(1);
}

const csp = readFileSync('vite.config.ts', 'utf8');
if (!csp.includes("img-src 'self' data: blob: https://api.vizium-space.ru")) {
  console.error('FAIL CSP img-src changed');
  process.exit(1);
}

console.log('email-logo-selftest OK');
