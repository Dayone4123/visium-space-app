import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import { fetchPdfData } from '../services/s3Service';
import { useAnchoredZoom } from './useAnchoredZoom';

export const PdfDocumentPreview: React.FC<{ storagePath?: string; url: string; title: string; fill?: boolean; selectedPage?: number; onPageChange?: (page: number) => void; onExpand?: () => void; onPageRendered?: (page: number, total: number) => void }> = ({ storagePath, url, title, fill = false, selectedPage, onPageChange, onExpand, onPageRendered }) => {
  const renderedCallback = useRef(onPageRendered);
  renderedCallback.current = onPageRendered;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const activeRender = useRef<RenderTask>();
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [localPage, setPage] = useState(1);
  const page = selectedPage ?? localPage;
  const changePage = (next: number) => { setPage(next); onPageChange?.(next); };
  const [width, setWidth] = useState(600);
  const [height, setHeight] = useState(600);
  const mediaZoom = useAnchoredZoom(viewportRef, canvas, storagePath || url);
  const { zoom, setZoom } = mediaZoom;
  const [fitMode, setFitMode] = useState<'whole' | 'width'>('whole');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.max(1, entry.contentRect.width - (fill ? 0 : 24)));
      setHeight(Math.max(1, entry.contentRect.height - (fill ? 0 : 24)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [fill]);

  useEffect(() => {
    let live = true;
    let task: ReturnType<typeof import('pdfjs-dist')['getDocument']> | undefined;
    setDocument(null);
    setPage(1);
    setZoom(1);
    setLoading(true);
    setError('');
    void (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const bytes = storagePath ? await fetchPdfData(storagePath) : undefined;
      if (!live) return;
      task = pdfjs.getDocument({ ...(bytes ? { data: bytes } : { url, withCredentials: false }), isEvalSupported: false, enableXfa: false });
      const loaded = await task.promise;
      if (live) setDocument(loaded);
    })().catch(() => {
      if (live) { setError('Не удалось открыть PDF. Попробуйте скачать документ.'); setLoading(false); }
    });
    return () => { live = false; if (task) void task.destroy().catch(() => undefined); };
  }, [storagePath || url]);

  useEffect(() => {
    if (!document) return;
    let live = true;
    let render: RenderTask | undefined;
    setLoading(true);
    setError('');
    void (async () => {
      const previous = activeRender.current;
      previous?.cancel();
      if (previous) await previous.promise.catch(() => undefined);
      const pdfPage = await document.getPage(page);
      if (!live || !canvas.current) return;
      const natural = pdfPage.getViewport({ scale: 1 });
      const fit = fitMode === 'width' ? width / natural.width : Math.min(width / natural.width, height / natural.height);
      const viewport = pdfPage.getViewport({ scale: fit * zoom });
      const ratio = Math.min(window.devicePixelRatio || 1, 2, 4096 / viewport.height, 4096 / viewport.width);
      const context = canvas.current.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      canvas.current.width = Math.ceil(viewport.width * ratio);
      canvas.current.height = Math.ceil(viewport.height * ratio);
      canvas.current.style.width = `${viewport.width / zoom}px`;
      canvas.current.style.height = `${viewport.height / zoom}px`;
      render = pdfPage.render({ canvasContext: context, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] });
      activeRender.current = render;
      await render.promise;
      if (live) { setLoading(false); if (window.document.visibilityState === 'visible') renderedCallback.current?.(page, document.numPages); }
    })().catch(() => {
      if (live) { setError('Не удалось отобразить страницу PDF.'); setLoading(false); }
    });
    return () => { live = false; render?.cancel(); };
  }, [document, page, width, height, zoom, fitMode]);

  useEffect(() => {
    mediaZoom.reset();
  }, [page, fitMode]);

  return (
    <div ref={host} className={`flex w-full flex-col bg-brand-50 ${fill ? 'h-full min-h-0' : 'h-[70vh] lg:h-full lg:min-h-0'}`} aria-label={title}>
      <div className="flex shrink-0 items-center justify-center flex-wrap gap-2 border-b border-brand-100 bg-white p-2">
        <button type="button" aria-label="Предыдущая страница" disabled={!document || page <= 1 || loading} onClick={() => changePage(page - 1)} className="rounded p-2 disabled:opacity-30"><ChevronLeft size={20} /></button>
        <span className="text-sm">{document ? `Страница ${page} из ${document.numPages}` : 'Загрузка PDF'}</span>
        <button type="button" aria-label="Следующая страница" disabled={!document || page >= document.numPages || loading} onClick={() => changePage(page + 1)} className="rounded p-2 disabled:opacity-30"><ChevronRight size={20} /></button>
        <span className="mx-1 h-5 border-l border-brand-100" aria-hidden="true" />
        <button type="button" aria-label="Уменьшить PDF" disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - 0.25))} className="rounded p-2 disabled:opacity-30"><ZoomOut size={18} /></button>
        <button type="button" onClick={() => { setZoom(1); setFitMode('whole'); }} aria-pressed={fitMode === 'whole' && zoom === 1} className="rounded px-2 min-h-10 text-xs text-brand-600">Целиком</button>
        {fill && <button type="button" onClick={() => { setZoom(1); setFitMode('width'); }} aria-pressed={fitMode === 'width' && zoom === 1} className="rounded px-2 min-h-10 text-xs text-brand-600">По ширине</button>}
        <button type="button" aria-label="Увеличить PDF" disabled={zoom >= 4} onClick={() => setZoom(value => Math.min(4, value + 0.25))} className="rounded p-2 disabled:opacity-30"><ZoomIn size={18} /></button>
        {onExpand && <button type="button" onClick={onExpand} disabled={!document || loading} aria-label="На весь экран" title="На весь экран" className="min-h-11 min-w-11 rounded p-2 disabled:opacity-30"><Maximize2 size={18} className="mx-auto" /></button>}
      </div>
      <div ref={viewportRef} {...mediaZoom.bind} className={`relative min-h-0 flex-1 ${fill ? '' : 'p-3'} overflow-hidden touch-none`}>
        {loading && !error && <MediaSkeleton label="Загрузка страницы PDF" className="absolute inset-0 z-10" page/>}
        {error && <p role="alert" className="p-6 text-center text-sm">{error}</p>}
        <canvas ref={canvas} className={`bg-white absolute left-1/2 top-1/2 ${error || !document ? 'hidden' : ''}`} style={{ ...mediaZoom.style, transform: `translate(-50%, -50%) ${mediaZoom.style.transform}` }} aria-label={`${title}, страница ${page}`} />
      </div>
    </div>
  );
};
