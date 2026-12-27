import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { useStorageUrl } from './useSignedUrl';
import { useAnchoredZoom } from './useAnchoredZoom';

export const ZoomableImagePreview: React.FC<{ url: string; storagePath?: string; title: string }> = ({ url, storagePath, title }) => {
  const surface = useRef<HTMLDivElement>(null), image = useRef<HTMLImageElement>(null);
  const media = useStorageUrl(url, storagePath);
  const zoom = useAnchoredZoom(surface, image, storagePath || url, {}, true, true);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return <div className="flex h-full min-h-0 flex-col">
    <div className="flex shrink-0 items-center justify-center gap-2 bg-white p-1"><button aria-label="Уменьшить" disabled={zoom.zoom <= 1} onClick={() => zoom.setZoom(value => value - .25)} className="p-3 disabled:opacity-30"><ZoomOut size={18} /></button><button onClick={zoom.reset} className="min-h-11 text-xs px-2">{zoom.zoom === 1 ? 'Целиком' : `${Math.round(zoom.zoom * 100)}%`}</button><button aria-label="Увеличить" disabled={zoom.zoom >= 4} onClick={() => zoom.setZoom(value => value + .25)} className="p-3 disabled:opacity-30"><ZoomIn size={18} /></button></div>
    <div ref={surface} {...zoom.bind} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden touch-none">
      {media.src && !failed && <img key={storagePath || url} ref={image} src={media.src} alt={title} draggable={false} className="max-w-full max-h-full w-auto h-auto object-contain select-none" style={zoom.style} onLoad={() => {setLoaded(true);zoom.refresh();}} onError={() => setFailed(true)} />}
      {!media.failed&&!failed&&(media.loading||!!media.src&&!loaded)&&<MediaSkeleton className="absolute inset-0" page/>}
      {(media.failed || failed) && <p className="text-sm">Изображение недоступно. Попробуйте скачать оригинал.</p>}
    </div>
  </div>;
};
