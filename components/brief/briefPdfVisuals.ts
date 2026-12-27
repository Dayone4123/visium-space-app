import { jsPDF } from 'jspdf';
import {
  COLOR_MOODBOARDS,
  CUSTOM_STYLE_SLOTS,
  INTERIOR_STYLES,
  customStyleAnswerKey,
  type StyleCustomAnswer,
} from '../../data/briefAesthetics';
import { resolveReadableUrl } from '../../services/s3Service';

const PDF_IMAGE_MAX_EDGE = 1000;

export const hexToRgb = (hex: string): [number, number, number] => {
  const raw = hex.replace('#', '').trim();
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [200, 196, 188];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const canvasToJpeg = (source: CanvasImageSource, width: number, height: number): string | null => {
  const scale = Math.min(1, PDF_IMAGE_MAX_EDGE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#f4f1ec';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.82);
};

const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });

const loadHtmlImage = (src: string, crossOrigin?: boolean) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    if (crossOrigin) el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('image'));
    el.src = src;
  });

const toReadableStyleSrc = async (src: string): Promise<string> => {
  try {
    return await resolveReadableUrl(src);
  } catch {
    return src;
  }
};

export const rasterToJpegDataUrl = async (src: string): Promise<string | null> => {
  if (!src) return null;
  try {
    return await withTimeout((async () => {
      if (src.startsWith('data:')) {
        const img = await loadHtmlImage(src);
        return canvasToJpeg(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
      }

      try {
        const controller = new AbortController();
        const abortTimer = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(src, { mode: 'cors', signal: controller.signal, referrerPolicy: 'no-referrer' });
        clearTimeout(abortTimer);
        if (res.ok) {
          const blob = await res.blob();
          if (typeof createImageBitmap === 'function') {
            const bitmap = await createImageBitmap(blob);
            try {
              return canvasToJpeg(bitmap, bitmap.width, bitmap.height);
            } finally {
              bitmap.close();
            }
          }
          const objectUrl = URL.createObjectURL(blob);
          try {
            const img = await loadHtmlImage(objectUrl);
            return canvasToJpeg(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        }
      } catch {
        // fallback below
      }

      const img = await loadHtmlImage(src, true);
      return canvasToJpeg(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
    })(), 9000);
  } catch {
    return null;
  }
};

export interface PdfStyleImage {
  data: string | null;
  caption: string;
}

export const collectStyleImagesForPdf = async (
  answers: Record<string, any>,
  selected: string[]
): Promise<PdfStyleImage[]> => {
  const items: { src?: string; caption: string }[] = [];
  const ids = Array.isArray(selected) ? selected : [];

  INTERIOR_STYLES.forEach((style) => {
    if (!ids.includes(style.id) || !style.image) return;
    items.push({ src: style.image, caption: style.label });
  });

  CUSTOM_STYLE_SLOTS.forEach((slot) => {
    const data = (answers[customStyleAnswerKey(slot.id)] || {}) as StyleCustomAnswer;
    const name = (data.name || '').trim();
    const caption = name || 'Своё направление';
    if (data.url) {
      items.push({ src: data.url, caption });
    }
  });

  return Promise.all(
    items.map(async (item) => ({
      caption: item.caption,
      data: item.src ? await rasterToJpegDataUrl(await toReadableStyleSrc(item.src)) : null,
    }))
  );
};

export const drawPdfImageGrid = (
  doc: jsPDF,
  images: PdfStyleImage[],
  margin: number,
  pw: number,
  yRef: { y: number },
  checkPage: (needed: number) => void
) => {
  if (!images.length) return;
  const gap = 4;
  const colW = (pw - margin * 2 - 10 - gap) / 2;
  const imgH = colW * 0.75;
  let col = 0;

  images.forEach((item) => {
    if (col === 0) checkPage(imgH + 10);
    const x = margin + 10 + col * (colW + gap);
    const y = yRef.y;
    if (item.data) {
      try {
        doc.addImage(item.data, 'JPEG', x, y, colW, imgH);
      } catch {
        doc.setFillColor(240, 238, 234);
        doc.rect(x, y, colW, imgH, 'F');
      }
    } else {
      doc.setFillColor(240, 238, 234);
      doc.rect(x, y, colW, imgH, 'F');
    }
    doc.setFontSize(7);
    doc.setFont(doc.getFont().fontName, 'normal');
    const caption = doc.splitTextToSize(item.caption, colW);
    doc.text(caption, x, y + imgH + 3.5);
    col += 1;
    if (col === 2) {
      col = 0;
      yRef.y += imgH + 8;
    }
  });

  if (col === 1) yRef.y += imgH + 8;
};

export const drawPdfColorChoices = (
  doc: jsPDF,
  ratings: Record<string, string>,
  notes: Record<string, string>,
  margin: number,
  pw: number,
  yRef: { y: number },
  checkPage: (needed: number) => void,
  fontName: string
) => {
  const ordered = COLOR_MOODBOARDS.filter((board) => ratings[board.id] || (notes[board.id] || '').trim());
  if (!ordered.length) return;

  const stripH = 10;
  const stripW = pw - margin * 2 - 10;

  ordered.forEach((board) => {
    const rating = ratings[board.id];
    const mark = rating === 'liked' ? 'нравится' : rating === 'disliked' ? 'не подходит' : '';
    const note = (notes[board.id] || '').trim();
    const caption = [board.title, mark, note].filter(Boolean).join(' — ');
    checkPage(stripH + 10 + (note ? 6 : 0));
    doc.setFont(fontName, 'normal');
    doc.setFontSize(8);
    const captionLines = doc.splitTextToSize(caption, pw - margin * 2 - 10);
    doc.text(captionLines, margin + 10, yRef.y);
    yRef.y += captionLines.length * 3.5;

    const colW = stripW / Math.max(board.palette.length, 1);
    board.palette.forEach((hex, i) => {
      const [r, g, b] = hexToRgb(hex);
      doc.setFillColor(r, g, b);
      doc.rect(margin + 10 + i * colW, yRef.y, colW, stripH, 'F');
    });
    doc.setDrawColor(210, 205, 198);
    doc.rect(margin + 10, yRef.y, stripW, stripH);
    yRef.y += stripH + 5;
  });
};
