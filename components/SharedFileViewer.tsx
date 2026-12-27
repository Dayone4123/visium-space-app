import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { recordClientMaterialEvent } from '../services/clientActivityService';
import { MaterialAcknowledgement } from './MaterialAcknowledgement';
import { Download, X, Upload, Trash2, Loader2, ZoomIn, ZoomOut, MessageSquare, Info } from 'lucide-react';
import toast from 'react-hot-toast';
import type { VisualizationViewerProps } from './VisualizationViewer';
import { FileComment, TabId } from '../types';
import { addFileComment, fetchFileComments, uploadProjectFileVersion } from '../services/dataService';
import { canEditProjectTab, getFileDeletionMode, isAdminActorRole, isPendingDeletion } from '../services/orgPermissions';
import { FILE_DELETION_REQUEST_CONFIRM } from '../services/fileDeletionFlow';
import { getSignedDownloadUrl, resolveReadableUrl } from '../services/s3Service';
import { isSafeHref } from '../services/safeUrl';
import { formatFileMetadata } from '../services/fileMetadata';
import { PdfGallery } from './PdfGallery';
import { TABS } from '../constants';
import { ZoomableImagePreview } from './ZoomableImagePreview';
import { useStorageUrl } from './useSignedUrl';
import { PhotoShareButton } from './PhotoShareButton';

// Shared documents and expanded review PDFs use the same private objects, but
// intentionally have no review panel, review actions or review notifications.
export const SharedFileViewer: React.FC<VisualizationViewerProps> = ({ files, index, currentUser, onClose, onDelete, onVersionsChanged, onVersionSelect, onCommentSent, initialPdfPage, onPdfPageChange }) => {
  const file = files[index];
  const isPdf = file.type === 'pdf';
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [pageInfo, setPageInfo] = useState({ page: 1, total: 0 });
  const [controlsVisible, setControlsVisible] = useState(true);
  const isOther = file.tabId === TabId.OTHER;
  const media = useStorageUrl(file.url, file.storagePath);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [comments, setComments] = useState<FileComment[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const identity = useRef(file.id);
  identity.current = file.id;
  const canEdit = canEditProjectTab(currentUser, file.tabId) && !isPendingDeletion(file);
  const canComment = isOther && !isAdminActorRole(currentUser.role) && Boolean(file.displayedVersionId);

  useEffect(() => {
    if (isPdf && !controlsVisible) {
      setDetailsOpen(false);
      dialog.current?.querySelector<HTMLElement>('[data-pdf-viewport]')?.focus({ preventScroll: true });
    }
  }, [isPdf, controlsVisible]);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const scroll = document.querySelector<HTMLElement>('[data-project-scroll-container]');
    const scrollTop = scroll?.scrollTop || 0;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    close.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = overflow; previouslyFocused?.focus({ preventScroll: true }); if (scroll) scroll.scrollTop = scrollTop; };
  }, []);
  useEffect(() => {
    let live = true;
    setComments([]); setDraft('');
    if (isOther) void fetchFileComments(file.id, undefined, true).then(rows => { if (live) setComments(rows); });
    return () => { live = false; };
  }, [file.id, isOther]);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const href = file.storagePath ? await getSignedDownloadUrl(file.storagePath, file.name) : await resolveReadableUrl(file.url);
      if (!href || !isSafeHref(href)) throw new Error('download_unavailable');
      const link = document.createElement('a');
      link.href = href; link.download = file.name; link.rel = 'noopener';
      document.body.appendChild(link); link.click(); link.remove();
      void recordClientMaterialEvent(currentUser, file, 'FILE_DOWNLOAD_REQUESTED');
    } catch { toast.error('Не удалось скачать файл. Попробуйте ещё раз.'); }
    finally { setBusy(false); }
  };
  const replace = async (selected?: File) => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const version = await uploadProjectFileVersion(file, selected, currentUser);
      await onVersionsChanged?.(version.id);
      toast.success('Новая версия сохранена');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Не удалось сохранить версию'); }
    finally { setBusy(false); if (upload.current) upload.current.value = ''; }
  };
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || sending || !canComment) return;
    const fileId = file.id;
    setSending(true);
    try {
      const comment = await addFileComment(fileId, currentUser.id, draft, { name: currentUser.name, role: currentUser.role, avatarUrl: currentUser.avatarUrl }, file.displayedVersionId);
      if (identity.current === fileId) { setComments(rows => [...rows, comment]); setDraft(''); }
      onCommentSent?.(comment.body, file, comment.id);
    } catch { toast.error('Не удалось сохранить комментарий'); }
    finally { setSending(false); }
  };

  const metadata = <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-xs text-brand-500">
    <span>{formatFileMetadata(file.uploadDate, file.size)}</span>
    {onVersionSelect && (file.versions?.length || 0) > 1 && <label className="flex items-center gap-2">Версия<select aria-label="Версия документа" value={file.displayedVersionId || ''} onChange={event => onVersionSelect?.(file.id, event.target.value)} className="max-w-40 min-h-11 bg-white rounded border border-brand-100 px-2">{file.versions?.map(version => <option key={version.id} value={version.id}>{version.sequenceNo}{version.id === file.versions?.[file.versions.length - 1]?.id ? ' · последняя' : ''}</option>)}</select></label>}
    {canEdit && onVersionsChanged && <><button type="button" disabled={busy} onClick={() => upload.current?.click()} className="inline-flex items-center gap-1 min-h-11 text-brand-600"><Upload size={15} />Новая версия</button><input ref={upload} type="file" className="hidden" accept={isOther ? undefined : '.pdf,application/pdf'} onChange={event => void replace(event.target.files?.[0])} /></>}
    {onDelete && !isPendingDeletion(file) && getFileDeletionMode(currentUser) !== 'hidden' && <button type="button" aria-label="Запросить удаление" onClick={() => { if (confirm(FILE_DELETION_REQUEST_CONFIRM)) void onDelete(file.id); }} className="inline-flex items-center gap-1 min-h-11 text-brand-500"><Trash2 size={16} />Запросить удаление</button>}
  </div>;
  const commentPanel = isOther && <details className="border-t border-brand-100 bg-white text-brand-800"><summary className="cursor-pointer px-4 py-3 text-sm text-brand-600"><MessageSquare size={16} className="inline mr-2" />Комментарии{comments.length ? ` · ${comments.length}` : ''}</summary><div className="max-h-[35dvh] overflow-auto px-4 pb-3 space-y-3">{comments.map(comment => <article key={comment.id} className="text-sm border-b border-brand-100 pb-2"><p className="text-xs text-brand-500">{comment.author?.name || 'Участник проекта'} · {new Date(comment.createdAt).toLocaleString('ru-RU')}</p><p className="whitespace-pre-wrap break-words mt-1">{comment.body}</p></article>)}{canComment && <form onSubmit={send} className="flex items-end gap-2"><textarea aria-label="Комментарий к файлу" value={draft} onChange={event => setDraft(event.target.value)} maxLength={4000} rows={2} placeholder="Написать комментарий…" className="min-w-0 flex-1 rounded border border-brand-200 p-2 text-base" /><button type="submit" disabled={sending || !draft.trim()} className="min-h-11 px-3 rounded border border-brand-200 text-sm disabled:opacity-40">Отправить</button></form>}</div></details>;

  return ReactDOM.createPortal(
    <div className={`vz-shared-viewer-layer fixed inset-0 z-[10000] ${isPdf ? 'bg-black' : 'bg-black/50 sm:p-4'}`} role="presentation">
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={file.name} className={`relative mx-auto flex h-full min-h-0 flex-col overflow-hidden ${isPdf ? 'bg-black text-white' : 'sm:h-full max-w-[1600px] bg-white sm:rounded-xl'}`} style={isPdf ? undefined : { paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'var(--vz-safe-bottom)', paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)' }} onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (detailsOpen) setDetailsOpen(false); else onClose(); return; }
        if (event.key === 'Tab') {
          const nodes = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select, textarea, input:not([type=hidden]), a[href], summary, [tabindex="0"]');
          const available: HTMLElement[] = [];
          nodes?.forEach(node => { if (node.getClientRects().length) available.push(node); });
          const first = available[0], last = available[available.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
        <header className={`items-center gap-1 px-2 sm:px-4 py-1 ${isPdf ? `absolute top-0 inset-x-0 z-20 bg-gradient-to-b from-black/85 to-black/40 text-white/90 ${controlsVisible ? 'flex' : 'hidden'}` : 'flex shrink-0 border-b border-brand-100'}`} style={isPdf ? { paddingTop: 'max(.25rem,env(safe-area-inset-top))', paddingLeft: 'max(.5rem,env(safe-area-inset-left))', paddingRight: 'max(.5rem,env(safe-area-inset-right))' } : undefined}>
          <div className="min-w-0 flex-1"><p className={`text-xs ${isPdf ? 'text-white/60' : 'text-brand-500'}`}>{TABS.find(tab => tab.id === file.tabId)?.label || 'Документ'}{isPdf && pageInfo.total > 0 ? ` · ${pageInfo.page} / ${pageInfo.total}` : ''}</p><h2 className="text-sm font-medium break-words line-clamp-2" title={file.name}>{file.name}</h2></div>
          {isPdf && <button type="button" aria-label="Подробности файла и версии" aria-expanded={detailsOpen} onClick={() => setDetailsOpen(value => !value)} className="min-h-11 min-w-11 rounded-full hover:bg-white/10"><Info size={19} className="mx-auto" /></button>}
          {file.type === 'image' && <PhotoShareButton key={file.id + ':' + (file.displayedVersionId || '') + ':' + (file.storagePath || file.url)} file={file} previewSrc={media.src} onDownload={() => void download()} />}
          <button type="button" disabled={busy} onClick={() => void download()} aria-label="Скачать оригинал" title="Скачать оригинал" className={isPdf ? 'min-h-11 min-w-11 rounded-full disabled:opacity-40' : 'relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-700 transition-colors hover:bg-brand-100 active:scale-[0.97] disabled:opacity-40'}>{busy ? <Loader2 size={20} className="animate-spin mx-auto" /> : <Download size={20} className="mx-auto" />}</button>
          <button ref={close} type="button" onClick={onClose} aria-label="Закрыть просмотр" className={isPdf ? "min-h-11 min-w-11 rounded-full" : "relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-700 transition-colors hover:bg-brand-100 active:scale-[0.97] disabled:opacity-40"}><X size={20} className="mx-auto" /></button>
        </header>
        {isPdf ? detailsOpen && controlsVisible && <aside aria-label="Подробности файла" className="absolute top-[calc(4rem+env(safe-area-inset-top))] right-2 z-30 max-h-[70dvh] w-[min(24rem,calc(100%-1rem))] overflow-auto rounded-lg bg-white text-brand-800 shadow-xl">{metadata}{currentUser.role === 'CLIENT' && file.tabId !== TabId.MEASUREMENTS && file.displayedVersionId && <div className="px-3 pb-3"><MaterialAcknowledgement key={`${file.displayedVersionId}:${currentUser.id}`} file={file} user={currentUser} /></div>}{commentPanel}</aside> : <div className="shrink-0 border-b border-brand-100">{metadata}{currentUser.role === 'CLIENT' && file.tabId !== TabId.MEASUREMENTS && file.displayedVersionId && <div className="px-3 pb-3"><MaterialAcknowledgement key={`${file.displayedVersionId}:${currentUser.id}`} file={file} user={currentUser} /></div>}</div>}
        <main className={isPdf ? 'absolute inset-0 bg-black' : 'relative min-h-0 flex-1 overflow-auto bg-brand-50'}>
          {isPdf ? <PdfGallery onPageRendered={(page, total) => { void recordClientMaterialEvent(currentUser, file, 'PDF_PAGE_SHOWN', page, total); }} storagePath={file.storagePath} url={media.src || file.url} title={file.name} initialPage={initialPdfPage} onPageChange={(page, total) => { setPageInfo({ page, total }); onPdfPageChange?.(page); }} controlsVisible={controlsVisible} onControlsVisibleChange={setControlsVisible} />
            : file.type === 'image' ? <ZoomableImagePreview key={file.storagePath || file.url} url={file.url} storagePath={file.storagePath} title={file.name} />
            : file.type === 'video' ? <div className="relative flex h-full items-center justify-center">{media.loading ? <MediaSkeleton label="Загрузка видео" className="absolute inset-0" page dark/> : media.failed ? <p>Не удалось открыть видео. Попробуйте скачать файл.</p> : <video key={file.storagePath || file.id} src={media.src} controls playsInline preload="metadata" className="max-w-full max-h-full" />}</div>
            : <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center"><p className="text-sm text-brand-600">Этот документ можно открыть после скачивания.</p><button onClick={() => void download()} disabled={busy} className="inline-flex gap-2 items-center rounded border border-brand-200 px-4 py-3"><Download size={18} />Скачать файл</button></div>}
        </main>
        {!isPdf && <div className="shrink-0">{commentPanel}</div>}
      </div>
    </div>, document.body,
  );
};
