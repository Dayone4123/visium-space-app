const THUMB_MAX_LONG_EDGE = 700;

const thumbnailScale = (width, height, maxLongEdge = THUMB_MAX_LONG_EDGE) => {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const scale = Math.min(1, maxLongEdge / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  };
};

const isRasterThumbSource = (file) => {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (type === 'image/svg+xml' || /\.svgz?$/.test(name)) return false;
  if (type === 'image/jpeg' || type === 'image/jpg' || type === 'image/png' || type === 'image/webp' || type === 'image/avif') {
    return true;
  }
  return /\.(jpe?g|png|webp|avif)$/i.test(name);
};

const projectTabThumbObjectPath = (originalPath, ext = 'webp') => {
  const trimmed = originalPath.replace(/^\/+/, '');
  const slash = trimmed.lastIndexOf('/');
  const dir = slash >= 0 ? trimmed.slice(0, slash) : '';
  const fileName = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
  const base = fileName.replace(/\.[^.]+$/, '') || 'image';
  return dir ? `${dir}/thumbs/${base}.${ext}` : `thumbs/${base}.${ext}`;
};

const filePreviewPaths = (file) => {
  const original = file.storagePath || null;
  const thumb = file.thumbnailStoragePath || null;
  return {
    url: file.url,
    storagePath: thumb || original,
    fallbackStoragePath: thumb && original && thumb !== original ? original : null,
  };
};

const fail = (message) => {
  console.error(`FAIL ${message}`);
  process.exitCode = 1;
};

const pass = (name) => console.log(`PASS ${name}`);

const a = thumbnailScale(4000, 3000, 700);
if (a.width !== 700 || a.height !== 525 || a.scale >= 1) fail('A 4000x3000 should fit 700 long edge');
else pass('A 4000x3000 → 700x525');

const b = thumbnailScale(500, 400, 700);
if (b.width !== 500 || b.height !== 400 || b.scale !== 1) fail('B 500x400 must not upscale');
else pass('B 500x400 no upscale');

if (isRasterThumbSource({ type: 'application/pdf', name: 'a.pdf' })) fail('PDF must not thumbnail');
else pass('PDF skipped');
if (isRasterThumbSource({ type: 'image/svg+xml', name: 'a.svg' })) fail('SVG must not thumbnail');
else pass('SVG skipped');
if (!isRasterThumbSource({ type: 'image/png', name: 'a.png' })) fail('PNG should thumbnail');
else pass('PNG allowed');

const original = 'owner/projects/proj/VISUALIZATIONS/stamp_room.jpg';
const thumb = projectTabThumbObjectPath(original, 'webp');
if (thumb !== 'owner/projects/proj/VISUALIZATIONS/thumbs/stamp_room.webp') fail(`path ${thumb}`);
else pass('stable thumb path beside original');

const historical = filePreviewPaths({ url: 'https://example/x', storagePath: original, thumbnailStoragePath: null });
if (historical.storagePath !== original || historical.fallbackStoragePath) fail('historical null thumb should use original');
else pass('I historical null → original');

const withThumb = filePreviewPaths({ url: 'https://example/x', storagePath: original, thumbnailStoragePath: thumb });
if (withThumb.storagePath !== thumb || withThumb.fallbackStoragePath !== original) fail('preview should prefer thumb');
else pass('F preview prefers thumbnail, fallback original');

if (process.exitCode) {
  console.error('thumb-selftest failed');
  process.exit(1);
}
console.log('THUMB_SELFTEST_OK');
