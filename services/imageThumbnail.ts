export const THUMB_MAX_LONG_EDGE = 700;
export const THUMB_WEBP_QUALITY = 0.8;
export const THUMB_JPEG_QUALITY = 0.82;

export const thumbnailScale = (width: number, height: number, maxLongEdge = THUMB_MAX_LONG_EDGE) => {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const scale = Math.min(1, maxLongEdge / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  };
};

export const isRasterThumbSource = (file: { type?: string; name?: string }) => {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (type === 'image/svg+xml' || /\.svgz?$/.test(name)) return false;
  if (type === 'image/jpeg' || type === 'image/jpg' || type === 'image/png' || type === 'image/webp' || type === 'image/avif') {
    return true;
  }
  return /\.(jpe?g|png|webp|avif)$/i.test(name);
};

export const projectTabThumbObjectPath = (originalPath: string, ext: 'webp' | 'jpg' = 'webp') => {
  const trimmed = originalPath.replace(/^\/+/, '');
  const slash = trimmed.lastIndexOf('/');
  const dir = slash >= 0 ? trimmed.slice(0, slash) : '';
  const fileName = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
  const base = fileName.replace(/\.[^.]+$/, '') || 'image';
  return dir ? `${dir}/thumbs/${base}.${ext}` : `thumbs/${base}.${ext}`;
};

export const filePreviewPaths = (file: {
  url?: string | null;
  storagePath?: string | null;
  thumbnailStoragePath?: string | null;
}) => {
  const original = file.storagePath || null;
  const thumb = file.thumbnailStoragePath || null;
  return {
    url: file.url,
    storagePath: thumb || original,
    fallbackStoragePath: thumb && original && thumb !== original ? original : null,
  };
};

const decodeBitmap = async (file: Blob) => {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    try {
      return await createImageBitmap(file);
    } catch {
      return null;
    }
  }
};

const decodeHtmlImage = async (file: Blob) => {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      img.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
};

const canvasToBlob = (canvas: HTMLCanvasElement, mime: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

export const createImageThumbnail = async (
  file: Blob & { type?: string; name?: string },
  options?: { maxLongEdge?: number; quality?: number },
): Promise<{ blob: Blob; width: number; height: number; mime: string; ext: 'webp' | 'jpg' } | null> => {
  if (!isRasterThumbSource(file)) return null;
  const maxLongEdge = options?.maxLongEdge ?? THUMB_MAX_LONG_EDGE;
  const quality = options?.quality ?? THUMB_WEBP_QUALITY;
  let source: CanvasImageSource | null = null;
  let width = 0;
  let height = 0;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await decodeBitmap(file);
    if (bitmap) {
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
    } else {
      const image = await decodeHtmlImage(file);
      source = image;
      width = image.naturalWidth || image.width;
      height = image.naturalHeight || image.height;
    }
    if (!source || width < 1 || height < 1) return null;
    const size = thumbnailScale(width, height, maxLongEdge);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, size.width, size.height);
    let mime: 'image/webp' | 'image/jpeg' = 'image/webp';
    let ext: 'webp' | 'jpg' = 'webp';
    let blob = await canvasToBlob(canvas, mime, quality);
    if (!blob || blob.type !== 'image/webp') {
      mime = 'image/jpeg';
      ext = 'jpg';
      blob = await canvasToBlob(canvas, mime, THUMB_JPEG_QUALITY);
    }
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) return null;
    return { blob, width: size.width, height: size.height, mime, ext };
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
};
