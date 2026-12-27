import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { fetchPdfData } from '../services/s3Service';
import { useAnchoredZoom } from './useAnchoredZoom';

const THUMB_STEP = 76;
const Thumb: React.FC<{ pdf: PDFDocumentProxy; page: number }> = ({ pdf, page }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    let task: RenderTask | undefined;
    void pdf.getPage(page).then(async source => {
      if (!live || !canvas.current) return;
      const natural = source.getViewport({ scale: 1 });
      const viewport = source.getViewport({ scale: Math.min(60 / natural.width, 48 / natural.height) });
      const context = canvas.current.getContext('2d');
      if (!context) return;
      canvas.current.width = Math.ceil(viewport.width * 2);
      canvas.current.height = Math.ceil(viewport.height * 2);
      canvas.current.style.width = `${viewport.width}px`;
      canvas.current.style.height = `${viewport.height}px`;
      task = source.render({ canvasContext: context, viewport, transform: [2, 0, 0, 2, 0, 0] });
      await task.promise;
    }).catch(() => undefined);
    return () => { live = false; task?.cancel(); };
  }, [pdf, page]);
  return <canvas ref={canvas} className="bg-white" aria-hidden="true" />;
};

export const PdfGallery: React.FC<{
  storagePath?: string; url: string; title: string;
  onPageChange: (page: number, total: number) => void;
  controlsVisible: boolean;
  onControlsVisibleChange: (visible: boolean) => void;
  initialPage?: number;
  onPageRendered?: (page: number, total: number) => void;
}> = ({ storagePath, url, title, onPageChange, controlsVisible, onControlsVisibleChange, initialPage = 1, onPageRendered }) => {
  const renderedCallback = useRef(onPageRendered);
  renderedCallback.current = onPageRendered;
  const initialPageRef = useRef(initialPage);
  initialPageRef.current = initialPage;
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const renderTask = useRef<RenderTask>();
  const pageChanged = useRef(onPageChange);
  pageChanged.current = onPageChange;
  const controlsChanged = useRef(onControlsVisibleChange);
  controlsChanged.current = onControlsVisibleChange;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);

  const [mode, setMode] = useState<'whole' | 'width'>('whole');
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [thumbs, setThumbs] = useState({ start: 0, count: 8 });
  const [loading, setLoading] = useState(true);
  const [renderedPage, setRenderedPage] = useState(0);
  const [error, setError] = useState('');
  const mediaZoom = useAnchoredZoom(viewport, canvas, storagePath || url, { onTap: () => controlsChanged.current(!controlsVisible), onSwipe: mode === 'whole' ? dir => selectPage(page + dir) : undefined });
  const { zoom, setZoom } = mediaZoom;

  useEffect(() => {
    const orientation = window.matchMedia('(orientation: landscape)');
    const changed = () => {
      if (!orientation.matches) return;
      const physical = window.screen.orientation?.type;
      const legacyAngle = (window as Window & { orientation?: number }).orientation;
      // An open keyboard can make a portrait viewport wider than it is tall.
      if (physical && !physical.startsWith('landscape')) return;
      if (!physical && typeof legacyAngle === 'number' && Math.abs(legacyAngle) !== 90) return;
      // Only an orientation transition enters clean mode; reopening starts with
      // controls available even if the device is already landscape.
      controlsChanged.current(false);
      setZoom(1); setMode('whole');
      mediaZoom.reset();
      viewport.current?.scrollTo({ left: 0, top: 0 });
    };
    orientation.addEventListener('change', changed);
    window.screen.orientation?.addEventListener('change', changed);
    window.addEventListener('orientationchange', changed);
    return () => {
      orientation.removeEventListener('change', changed);
      window.screen.orientation?.removeEventListener('change', changed);
      window.removeEventListener('orientationchange', changed);
    };
  }, []);

  useEffect(() => {
    let live = true;
    let task: ReturnType<typeof import('pdfjs-dist')['getDocument']> | undefined;
    setPdf(null); setPage(1); setRenderedPage(0); setZoom(1); setMode('whole'); setError(''); setLoading(true);
    void (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const bytes = storagePath ? await fetchPdfData(storagePath) : undefined;
      if (!live) return;
      task = pdfjs.getDocument({ ...(bytes ? { data: bytes } : { url, withCredentials: false }), isEvalSupported: false, enableXfa: false });
      const document = await task.promise;
      if (live) { setPage(Math.max(1, Math.min(document.numPages, initialPageRef.current))); setPdf(document); }
    })().catch(() => { if (live) { setLoading(false); setError('Не удалось открыть PDF. Попробуйте скачать оригинал.'); } });
    return () => { live = false; renderTask.current?.cancel(); if (task) void task.destroy().catch(() => undefined); };
  }, [storagePath || url]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.max(1, entry.contentRect.width), height: Math.max(1, entry.contentRect.height) }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const updateThumbWindow = () => {
    const element = strip.current;
    if (!element || !element.clientWidth) return;
    setThumbs({ start: Math.max(0, Math.floor(element.scrollLeft / THUMB_STEP) - 2), count: Math.ceil(element.clientWidth / THUMB_STEP) + 4 });
  };
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const observer = new ResizeObserver(updateThumbWindow);
    observer.observe(element); updateThumbWindow();
    return () => observer.disconnect();
  }, [pdf]);
  useEffect(() => {
    if (pdf) pageChanged.current(page, pdf.numPages);
    viewport.current?.scrollTo({ left: 0, top: 0 });
    if (strip.current) strip.current.scrollTo({ left: Math.max(0, (page - 1) * THUMB_STEP - (strip.current.clientWidth - THUMB_STEP) / 2) });
    updateThumbWindow();
  }, [page, pdf]);
  useEffect(() => {
    if (!controlsVisible || !strip.current) return;
    strip.current.scrollTo({ left: Math.max(0, (page - 1) * THUMB_STEP - (strip.current.clientWidth - THUMB_STEP) / 2) });
    updateThumbWindow();
  }, [controlsVisible]);

  useEffect(() => {
    if (!pdf || size.width <= 1 || size.height <= 1) return;
    let live = true;
    let task: RenderTask | undefined;
    setLoading(true); setError('');
    void (async () => {
      const previous = renderTask.current;
      previous?.cancel();
      if (previous) await previous.promise.catch(() => undefined);
      const source = await pdf.getPage(page);
      if (!live || !canvas.current) return;
      const natural = source.getViewport({ scale: 1 });
      const fit = mode === 'width' ? size.width / natural.width : Math.min(size.width / natural.width, size.height / natural.height);
      const scaled = source.getViewport({ scale: fit * zoom });
      const ratio = Math.min(window.devicePixelRatio || 1, 2, 8192 / scaled.width, 8192 / scaled.height, Math.sqrt(16_000_000 / (scaled.width * scaled.height)));
      const context = canvas.current.getContext('2d');
      if (!context) throw new Error('canvas_unavailable');
      canvas.current.width = Math.ceil(scaled.width * ratio); canvas.current.height = Math.ceil(scaled.height * ratio);
      canvas.current.style.width = `${scaled.width / zoom}px`; canvas.current.style.height = `${scaled.height / zoom}px`;
      task = source.render({ canvasContext: context, viewport: scaled, transform: [ratio, 0, 0, ratio, 0, 0] });
      renderTask.current = task;
      await task.promise;
      if (live) { setRenderedPage(page); setLoading(false); if (window.document.visibilityState === 'visible') renderedCallback.current?.(page, pdf.numPages); }
    })().catch(() => { if (live) { setLoading(false); setError('Не удалось отобразить страницу. Попробуйте скачать оригинал.'); } });
    return () => { live = false; task?.cancel(); };
  }, [pdf, page, size.width, size.height, zoom, mode]);

  const selectPage = (value: number) => {
    if (!pdf) return;
    setPage(Math.max(1, Math.min(pdf.numPages, value))); mediaZoom.reset(); setMode('whole');
  };
  const fit = (value: 'whole' | 'width') => { setMode(value); mediaZoom.reset(); viewport.current?.scrollTo({ left: 0, top: 0 }); };


  return <div className="relative h-full min-h-0 bg-black text-white" role="region" aria-label={`Страницы PDF: ${title}`}>
    <div className="absolute inset-0">
      <div ref={viewport} data-pdf-viewport tabIndex={0} aria-label="Документ PDF. Нажмите, чтобы показать или скрыть управление" className={`absolute inset-0 overflow-hidden touch-none ${zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`} {...mediaZoom.bind} onKeyDown={event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); selectPage(page + (event.key === 'ArrowRight' ? 1 : -1)); } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); controlsChanged.current(!controlsVisible); } }}>
        <canvas ref={canvas} className={`bg-white absolute left-1/2 top-1/2 ${!pdf || error ? 'hidden' : renderedPage !== page ? 'invisible' : ''}`} style={{ ...mediaZoom.style, transform: `translate(-50%, -50%) ${mediaZoom.style.transform}` }} aria-label={`${title}, страница ${page}`} />
      </div>
      {loading && renderedPage !== page && <MediaSkeleton label="Загрузка страницы" className="absolute inset-0" page dark/>}
      {error && <p role="alert" className="pointer-events-none absolute inset-0 flex items-center justify-center p-8 text-center text-sm">{error}</p>}
      {pdf && <>
        <button type="button" disabled={page <= 1} aria-label="Предыдущая страница PDF" onClick={() => selectPage(page - 1)} className="absolute left-[max(.5rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 min-h-11 min-w-11 rounded-full bg-black/50 text-white disabled:opacity-20 hover:bg-white/20"><ChevronLeft size={26} className="mx-auto" /></button>
        <button type="button" disabled={page >= pdf.numPages} aria-label="Следующая страница PDF" onClick={() => selectPage(page + 1)} className="absolute right-[max(.5rem,env(safe-area-inset-right))] top-1/2 -translate-y-1/2 min-h-11 min-w-11 rounded-full bg-black/50 text-white disabled:opacity-20 hover:bg-white/20"><ChevronRight size={26} className="mx-auto" /></button>
        {controlsVisible && <details className="absolute right-[max(.5rem,env(safe-area-inset-right))] top-[calc(4rem+env(safe-area-inset-top))] z-10 rounded-lg bg-black/70 text-white"><summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-xs"><ZoomIn size={17} />Масштаб</summary><div className="w-56 p-2 text-xs"><div className="flex items-center justify-between"><button aria-label="Уменьшить PDF" disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - .25))} className="p-3 disabled:opacity-30"><ZoomOut size={18} /></button><span>{Math.round(zoom * 100)}%</span><button aria-label="Увеличить PDF" disabled={zoom >= 4} onClick={() => setZoom(value => Math.min(4, value + .25))} className="p-3 disabled:opacity-30"><ZoomIn size={18} /></button></div><div className="grid grid-cols-2 gap-1"><button aria-pressed={mode === 'whole' && zoom === 1} onClick={() => fit('whole')} className="min-h-11 rounded hover:bg-white/10">Целиком</button><button aria-pressed={mode === 'width' && zoom === 1} onClick={() => fit('width')} className="min-h-11 rounded hover:bg-white/10">По ширине</button></div></div></details>}
      </>}
    </div>
    {pdf && <div ref={strip} onScroll={updateThumbWindow} className={`absolute bottom-0 inset-x-0 h-[calc(5rem+var(--vz-safe-bottom))] pb-[var(--vz-safe-bottom)] overflow-x-auto overflow-y-hidden bg-black/70 ${controlsVisible ? '' : 'hidden'}`} aria-hidden={!controlsVisible} aria-label="Миниатюры страниц PDF"><div className="relative h-full mx-auto" style={{ width: pdf.numPages * THUMB_STEP }}>
      {Array.from({ length: Math.max(0, Math.min(thumbs.count, pdf.numPages - thumbs.start)) }, (_, offset) => thumbs.start + offset + 1).map(number => <button key={number} type="button" aria-label={`Страница ${number}`} aria-current={number === page ? 'page' : undefined} onClick={() => selectPage(number)} className={`absolute top-1 flex h-[70px] w-[68px] flex-col items-center justify-center gap-1 rounded border ${number === page ? 'border-white bg-white/15' : 'border-white/25 hover:border-white/70'}`} style={{ left: (number - 1) * THUMB_STEP + 4 }}><Thumb pdf={pdf} page={number} /><span className="text-[10px]">{number}</span></button>)}
    </div></div>}
  </div>;
};
