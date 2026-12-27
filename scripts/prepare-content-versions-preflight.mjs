import fs from 'node:fs';
import path from 'node:path';

const target = process.argv[2] ? path.resolve(process.argv[2]) : '';
if (!target) {
  console.error('Usage: node scripts/prepare-content-versions-preflight.mjs <clean-production-checkout>');
  process.exit(2);
}
const sourceRoot = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1)));
const indexPath = path.join(target, 'index.html');
const publicDir = path.join(target, 'public');
const index = fs.readFileSync(indexPath, 'utf8');
if (index.includes('vizium-client-protocol') || index.includes('/release-compat.js')) {
  throw new Error('Target checkout already contains a client protocol gate');
}
if (!index.includes('<meta name="theme-color" content="#ffffff">')) {
  throw new Error('Target index.html marker is missing');
}
if (fs.existsSync(path.join(target, 'supabase', 'migrations', '20261008120000_content_versions_remarks_actions.sql'))) {
  throw new Error('Use a clean checkout of the current production release, not the MVP branch');
}
const nextIndex = index.replace(
  '<meta name="theme-color" content="#ffffff">',
  '<meta name="theme-color" content="#ffffff">\n  <meta name="vizium-client-protocol" content="1">\n  <script src="/release-compat.js"></script>',
);
fs.mkdirSync(publicDir, { recursive: true });
fs.writeFileSync(indexPath, nextIndex);
fs.copyFileSync(path.join(sourceRoot, 'public', 'release-compat.js'), path.join(publicDir, 'release-compat.js'));
fs.writeFileSync(
  path.join(publicDir, 'release-state.json'),
  JSON.stringify({ minimumProtocol: 1, writeMode: 'OPEN', message: '' }) + '\n',
);
console.log('Prepared protocol-1 release in', target);
console.log('Review and commit exactly: index.html, public/release-compat.js, public/release-state.json');
