import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Download, Image as ImageIcon, Loader2, Share2, X } from 'lucide-react';
import type { ProjectFile } from '../types';
import { parseStorageRef, resolveReadableUrl } from '../services/s3Service';
import { supabase } from '../services/supabase';

const MAX_BYTES = 70 * 1024 * 1024;
type Stage = 'loading' | 'ready' | 'unsupported' | 'failed';
const extension: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif',
};

const imageMime = async (blob: Blob): Promise<string | null> => {
  const b = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
  const ascii = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => b[i] === v)) return 'image/png';
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (ascii(4, 4) === 'ftyp') {
    const brands = [ascii(8, 4)];
    for (let i = 16; i + 4 <= b.length; i += 4) brands.push(ascii(i, 4));
    if (brands.some(x => ['avif', 'avis'].includes(x))) return 'image/avif';
    if (brands.some(x => ['heic', 'heix', 'hevc', 'hevx'].includes(x))) return 'image/heic';
    if (brands.some(x => ['mif1', 'msf1'].includes(x)) && /^image\/hei[cf]$/i.test(blob.type)) return blob.type.toLowerCase();
  }
  return null;
};

const readableImageUrl = (value: string): string => {
  if (!value) return '';
  try {
    const url = new URL(value, window.location.origin);
    return ['https:', 'http:', 'blob:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
};

const canSharePhoto = (file: File) => {
  try {
    return typeof navigator.share === 'function'
      && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }));
  } catch { return false; }
};

// The file is fetched only on demand. A visible, independent second gesture
// opens the native menu; never share a temporary private signed URL itself.
export const PhotoShareButton: React.FC<{
  file: ProjectFile;
  previewSrc?: string;
  onDownload: () => void;
}> = ({ file, previewSrc, onDownload }) => {
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState<File | null>(null);
  const [stage, setStage] = useState<Stage>('loading');
  const [sharing, setSharing] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [objectUrl, setObjectUrl] = useState('');
  const [resolvedUrl, setResolvedUrl] = useState('');
  const request = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const modal = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!prepared) { setObjectUrl(''); return; }
    const url = URL.createObjectURL(prepared);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [prepared]);
  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);

  const close = () => {
    request.current?.abort();
    request.current = null;
    setOpen(false);
    setPrepared(null);
    setResolvedUrl('');
    setPreviewOpen(false);
    setPreviewFailed(false);
    setMessage('');
    setSharing(false);
    trigger.current?.focus({ preventScroll: true });
  };

  const prepare = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStage('loading');
    setPrepared(null);
    setPreviewFailed(false);
    setMessage('');
    try {
      if (file.size && file.size > MAX_BYTES) throw new Error('size');
      const href = readableImageUrl(await resolveReadableUrl(file.url, file.storagePath));
      if (controller.signal.aborted) return;
      setResolvedUrl(href);
      if (typeof navigator.share !== 'function') { setStage('unsupported'); return; }
      let blob: Blob;
      try {
        if (!href) throw new Error('url');
        const response = await fetch(href, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (!response.ok || Number(response.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('response');
        blob = await response.blob();
      } catch (error) {
        if (controller.signal.aborted || !file.storagePath) throw error;
        // An authenticated storage read can work when the signed GET is
        // blocked by the browser or a proxy. RLS stays in force.
        const { bucket, path } = parseStorageRef(file.storagePath);
        const { data, error: storageError } = await supabase.storage.from(bucket).download(path);
        if (storageError || !data) throw new Error('storage');
        blob = data;
      }
      if (controller.signal.aborted) return;
      if (!blob.size || blob.size > MAX_BYTES) throw new Error('size');
      const type = await imageMime(blob);
      if (controller.signal.aborted) return;
      if (!type) { setStage('unsupported'); setMessage('Формат оригинала не поддерживается системным меню.'); return; }
      // Normalize inaccurate Storage MIME/extension using the raster
      // signature, without re-encoding or changing the original bytes.
      const clean = file.name.replace(/[\\/\u0000-\u001f]/g, '_') || 'photo';
      const stem = clean.replace(/\.[^.]+$/, '') || 'photo';
      const ext = clean.split('.').pop()?.toLowerCase();
      const name = ext === extension[type] || (type === 'image/jpeg' && ext === 'jpeg')
        ? clean : stem + '.' + extension[type];
      const original = new File([blob], name, { type });
      setPrepared(original);
      setStage(canSharePhoto(original) ? 'ready' : 'unsupported');
    } catch {
      if (!controller.signal.aborted) setStage('failed');
    }
  };

  const start = () => {
    setOpen(true);
    setPreviewOpen(false);
    setPreviewFailed(false);
    void prepare();
  };

  const share = async () => {
    if (!prepared || sharing || !canSharePhoto(prepared)) {
      setStage('unsupported');
      return;
    }
    setSharing(true);
    setMessage('');
    try {
      // Called directly from the native-menu button, before any await.
      await navigator.share({ files: [prepared] });
      close();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError')) {
        setStage('unsupported');
        setMessage('Браузер не открыл системное меню. Воспользуйтесь одним из способов ниже.');
      }
    } finally { setSharing(false); }
  };

  const previewUrl = objectUrl || resolvedUrl || readableImageUrl(previewSrc || '');
  const actionClass = 'flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-brand-200 px-3 py-2.5 text-left text-sm font-medium text-brand-800 hover:bg-brand-50 disabled:opacity-40';
  return <>
    <button ref={trigger} type="button" onClick={start}
      aria-label="Сохранить фото или поделиться" title="Сохранить фото или поделиться"
      className="relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-700 transition-colors hover:bg-brand-100 active:scale-[0.97]">
      <Share2 size={20} />
    </button>
    {open && ReactDOM.createPortal(
      <div className="fixed inset-0 z-[11000] flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
        onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) close(); }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Escape') { event.preventDefault(); close(); }
          if (event.key === 'Tab') {
            const nodes: HTMLElement[] = [];
            const elements = (modal.current as HTMLDivElement | null)?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]');
            elements?.forEach(element => { if (element.getClientRects().length) nodes.push(element); });
            const first = nodes[0], last = nodes[nodes.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }
        }}>
        <div ref={modal} role="dialog" aria-modal="true" aria-label="Сохранение фотографии"
          className="w-full max-w-[420px] max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-white text-brand-900 shadow-2xl sm:rounded-2xl"
          style={{ paddingBottom: 'max(16px, var(--vz-safe-bottom))' }}>
          <div className="flex items-start justify-between gap-2 border-b border-brand-100 px-4 py-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">Сохранить или поделиться</h2>
              <p className="truncate text-xs text-brand-500" title={file.name}>{file.name}</p>
            </div>
            <button ref={closeRef} type="button" onClick={close} aria-label="Закрыть сохранение" className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-600 hover:bg-brand-100"><X size={20} /></button>
          </div>
          <div className="space-y-3 px-4 pt-4">
            <p role="status" aria-live="polite" className="flex items-start gap-2 text-sm leading-relaxed text-brand-600">
              {stage === 'loading' && <Loader2 size={18} className="mt-0.5 shrink-0 animate-spin" />}
              <span>{message || (stage === 'loading' ? 'Подготавливаем оригинал фотографии…'
                : stage === 'ready' ? 'Фото готово. Откройте системное меню, чтобы сохранить его в «Фото» или отправить.'
                : stage === 'unsupported' ? 'Системное меню для этого фото недоступно в текущем браузере.'
                : 'Не удалось подготовить оригинал. Можно повторить или воспользоваться другими способами.')}</span>
            </p>
            {stage === 'ready' && <button type="button" onClick={() => void share()} disabled={sharing}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-900 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
              {sharing ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />}
              Открыть меню сохранения
            </button>}
            {(stage === 'failed' || stage === 'unsupported') && <button type="button" onClick={() => void prepare()} className={actionClass}>Повторить подготовку</button>}
            {previewUrl && <button type="button" className={actionClass} onClick={() => { setPreviewOpen(value => !value); setPreviewFailed(false); }} aria-expanded={previewOpen}>
              <ImageIcon size={20} className="shrink-0" />
              Открыть фото для сохранения
            </button>}
            {previewOpen && previewUrl && <div className="space-y-2 rounded-xl bg-brand-50 p-2">
              <p className="px-1 text-xs leading-relaxed text-brand-600">Нажмите и удерживайте фотографию. Если браузер поддерживает это действие, выберите сохранение в «Фото» или «Поделиться».</p>
              {previewFailed ? <p role="alert" className="px-1 text-sm text-brand-600">Фото не открылось. Скачайте оригинал.</p>
                : <img src={previewUrl} alt={file.name} referrerPolicy="no-referrer" onError={() => setPreviewFailed(true)}
                  className="mx-auto max-h-[42dvh] max-w-full rounded-lg object-contain select-auto"
                  style={{ touchAction: 'auto', WebkitTouchCallout: 'default' }} />}
            </div>}
            <button type="button" onClick={onDownload} className={actionClass}>
              <Download size={20} className="shrink-0" />
              <span>Скачать оригинал<span className="block text-xs font-normal text-brand-500">Исходный файл без изменений</span></span>
            </button>
          </div>
        </div>
      </div>, document.body)}
  </>;
};
