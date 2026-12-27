import { deflateSync, inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = join(__dirname, '..', 'public');
const sourceFile = join(__dirname, '..', 'assets', 'label.PNG');

// Пороги подобраны под исходный лейбл: чёрно-серая графика на почти белом фоне.
const BG_OPAQUE_BELOW = 210;
const BG_CLEAR_ABOVE = 244;
// По краю файла идёт еле заметная светлая рамка — она не должна попадать в границы обрезки.
const TRIM_ALPHA = 200;

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(tag, data) {
  const t = Buffer.from(tag);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function decodePng(buf) {
  if (buf[0] !== 0x89 || buf.slice(1, 4).toString() !== 'PNG') throw new Error('not a PNG');
  let off = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const tag = buf.slice(off + 4, off + 8).toString();
    const data = buf.slice(off + 8, off + 8 + len);
    if (tag === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8) throw new Error('only 8-bit PNG supported');
      const colorType = data[9];
      if (colorType === 2) channels = 3;
      else if (colorType === 6) channels = 4;
      else throw new Error(`unsupported color type ${colorType}`);
    } else if (tag === 'IDAT') {
      idat.push(data);
    }
    off += 12 + len;
  }

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const line = raw.slice(pos, pos + stride);
    pos += stride;
    const cur = out.slice(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.slice((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 0xff;
    }
  }
  return { width, height, channels, pixels: out };
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + stride)] = 0;
    rgba.copy(raw, y * (1 + stride) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function keyOutBackground({ width, height, channels, pixels }) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    const r = pixels[j];
    const g = pixels[j + 1];
    const b = pixels[j + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    let alpha;
    if (luma >= BG_CLEAR_ABOVE) alpha = 0;
    else if (luma <= BG_OPAQUE_BELOW) alpha = 255;
    else alpha = Math.round(((BG_CLEAR_ABOVE - luma) / (BG_CLEAR_ABOVE - BG_OPAQUE_BELOW)) * 255);
    const o = i * 4;
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = alpha;
  }
  return rgba;
}

function trim(width, height, rgba, margin = 8) {
  let top = height;
  let left = width;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] >= TRIM_ALPHA) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }
  if (right < 0) return { width, height, rgba };
  top = Math.max(0, top - margin);
  left = Math.max(0, left - margin);
  bottom = Math.min(height - 1, bottom + margin);
  right = Math.min(width - 1, right + margin);
  const w = right - left + 1;
  const h = bottom - top + 1;
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    pixelsRow(rgba, width, left, top + y, w).copy(out, y * w * 4);
  }
  return { width: w, height: h, rgba: out };
}

function pixelsRow(rgba, width, left, y, w) {
  const start = (y * width + left) * 4;
  return rgba.slice(start, start + w * 4);
}

// Усреднение по площади с дробными весами: без него тонкие линии дуги
// и разрядка в надписях рвутся при уменьшении.
function resize(width, height, rgba, targetWidth) {
  if (targetWidth >= width) return { width, height, rgba };
  const scale = width / targetWidth;
  const targetHeight = Math.max(1, Math.round(height / scale));
  const scaleY = height / targetHeight;
  const out = Buffer.alloc(targetWidth * targetHeight * 4);

  for (let y = 0; y < targetHeight; y++) {
    const srcTop = y * scaleY;
    const srcBottom = Math.min(height, srcTop + scaleY);
    for (let x = 0; x < targetWidth; x++) {
      const srcLeft = x * scale;
      const srcRight = Math.min(width, srcLeft + scale);

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let areaSum = 0;

      for (let sy = Math.floor(srcTop); sy < srcBottom; sy++) {
        const hCover = Math.min(sy + 1, srcBottom) - Math.max(sy, srcTop);
        if (hCover <= 0) continue;
        for (let sx = Math.floor(srcLeft); sx < srcRight; sx++) {
          const wCover = Math.min(sx + 1, srcRight) - Math.max(sx, srcLeft);
          if (wCover <= 0) continue;
          const area = hCover * wCover;
          const o = (sy * width + sx) * 4;
          const alpha = rgba[o + 3];
          rSum += rgba[o] * alpha * area;
          gSum += rgba[o + 1] * alpha * area;
          bSum += rgba[o + 2] * alpha * area;
          aSum += alpha * area;
          areaSum += area;
        }
      }

      const o = (y * targetWidth + x) * 4;
      if (aSum > 0) {
        out[o] = Math.round(rSum / aSum);
        out[o + 1] = Math.round(gSum / aSum);
        out[o + 2] = Math.round(bSum / aSum);
      }
      out[o + 3] = Math.round(aSum / areaSum);
    }
  }
  return { width: targetWidth, height: targetHeight, rgba: out };
}

function flatten(width, height, rgba, bg = [255, 255, 255]) {
  const out = Buffer.from(rgba);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const a = out[o + 3] / 255;
    out[o] = Math.round(out[o] * a + bg[0] * (1 - a));
    out[o + 1] = Math.round(out[o + 1] * a + bg[1] * (1 - a));
    out[o + 2] = Math.round(out[o + 2] * a + bg[2] * (1 - a));
    out[o + 3] = 255;
  }
  return out;
}

const source = decodePng(readFileSync(sourceFile));
const keyed = keyOutBackground(source);
const trimmed = trim(source.width, source.height, keyed, 6);

// Ширина с двойным запасом под экраны Retina: на сайте лейбл не шире ~450 точек,
// в письме показывается на 360.
const site = resize(trimmed.width, trimmed.height, trimmed.rgba, 900);
writeFileSync(join(publicDir, 'brand-label.png'), encodePng(site.width, site.height, site.rgba));

// Почтовые клиенты плохо предсказуемы с прозрачностью: кладём логотип на белый фон карточки письма.
const mail = resize(trimmed.width, trimmed.height, trimmed.rgba, 760);
const mailOnWhite = flatten(mail.width, mail.height, mail.rgba);
writeFileSync(join(publicDir, 'email-logo.png'), encodePng(mail.width, mail.height, mailOnWhite));

console.log(`source ${source.width}x${source.height} -> trimmed ${trimmed.width}x${trimmed.height}`);
console.log(`brand-label.png ${site.width}x${site.height}`);
console.log(`email-logo.png ${mail.width}x${mail.height}`);
