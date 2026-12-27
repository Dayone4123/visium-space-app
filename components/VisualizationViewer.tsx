import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useState, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { recordClientMaterialEvent } from '../services/clientActivityService';
import { MaterialAcknowledgement } from './MaterialAcknowledgement';
import {
  ChevronLeft,
  ChevronRight,
  X,
  Send,
  Loader2,
  MessageSquare,
  ZoomIn,
  ZoomOut,
  Check,
  AlertTriangle,
  Maximize2,
  Trash2,
  Image as ImageIcon,
  FileText,
  Download,
} from 'lucide-react';
import { ALBUM_COPY, AlbumKind } from '../constants';
import { FileComment, FileStatus, ProjectFile, User, UserRole, TabId } from '../types';
import { SharedFileViewer } from './SharedFileViewer';
import { useAnchoredZoom } from './useAnchoredZoom';
import { addFileComment, fetchFileComments } from '../services/dataService';
import { uploadLayoutExamples } from '../services/layoutExamples';
import { acquireSyncLock, releaseSyncLock } from '../services/syncSubmitLock';
import { getSignedDownloadUrl } from '../services/s3Service';
import { isSafeHref } from '../services/safeUrl';
import { PdfDocumentPreview } from './PdfDocumentPreview';
import { Avatar } from './Avatar';
import { FILE_DELETION_REQUEST_CONFIRM } from '../services/fileDeletionFlow';
import { getFileDeletionMode, isPendingDeletion, isAdminActorRole, isPlatformAdmin } from '../services/orgPermissions';
import { useStorageUrl } from './useSignedUrl';
import { filePreviewPaths } from '../services/imageThumbnail';
import toast from 'react-hot-toast';
import { supabase } from '../services/supabase';
import { FileVersionReviewPanel } from './FileVersionReviewPanel';
import { PhotoShareButton } from './PhotoShareButton';
import { materialReviewStatus } from '../services/materialReviewStatus';

export interface VisualizationViewerProps {
  files: ProjectFile[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  currentUser: User;
  onStatusChange?: (fileId: string, status: FileStatus, comment?: string, versionId?: string) => void | Promise<void | boolean>;
  onCommentSent?: (text: string, file: ProjectFile, commentId?: string) => void;
  onDelete?: (fileId: string) => void | Promise<void>;
  kind?: AlbumKind;
  onVersionsChanged?: (preferredVersionId?: string) => Promise<void>;
  onVersionSelect?: (fileId: string, versionId: string) => void;
  initialPdfPage?: number;
  onPdfPageChange?: (page: number) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

// Remount for each material/version/source so the browser cannot retain the
// previous bitmap while the selected image is still being fetched/decoded.
const ViewerPhoto: React.FC<{
  src: string;
  title: string;
  loading: boolean;
  failed: boolean;
  style: React.CSSProperties;
  imageRef?: React.RefObject<HTMLImageElement | null>;
  onReady: () => void;
}> = ({ src, title, loading, failed, style, imageRef, onReady }) => {
  const [loaded, setLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const unavailable = failed || imageFailed || (!loading && !src);
  return (
    <>
      {src && !unavailable && (
        <img
          ref={imageRef}
          src={src}
          alt={title}
          loading="eager"
          decoding="async"
          draggable={false}
          onLoad={() => { setLoaded(true); onReady(); }}
          onError={() => setImageFailed(true)}
          className="w-auto h-auto max-w-full max-h-full object-contain select-none"
          style={{ ...style, visibility: loaded ? 'visible' : 'hidden' }}
        />
      )}
      {unavailable ? <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-brand-500 pointer-events-none" role="status"><ImageIcon size={20}/><span>Изображение недоступно</span></div> : !loaded && <MediaSkeleton className="absolute inset-0" dark page/>}
    </>
  );
};

const roleLabel = (role?: UserRole | string) => {
  if (role === UserRole.DESIGNER) return 'Дизайнер';
  if (role === UserRole.ADMIN) return 'Администратор';
  return 'Клиент';
};

const formatTime = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const FilmstripThumb: React.FC<{
  file: ProjectFile;
  active: boolean;
  onSelect: () => void;
  variant: 'light' | 'dark';
}> = ({ file, active, onSelect, variant }) => {
  const preview = filePreviewPaths(file);
  const [useFallback, setUseFallback] = useState(false);
  useEffect(() => {
    setUseFallback(false);
  }, [file.id, preview.storagePath, preview.fallbackStoragePath]);
  const { src, loading, failed } = useStorageUrl(
    preview.url,
    useFallback && preview.fallbackStoragePath ? preview.fallbackStoragePath : preview.storagePath,
  );
  useEffect(() => {
    if (failed && preview.fallbackStoragePath && !useFallback) setUseFallback(true);
  }, [failed, preview.fallbackStoragePath, useFallback]);
  const border = active
    ? (variant === 'dark' ? 'border-white' : 'border-brand-800')
    : (variant === 'dark' ? 'border-white/30 opacity-60' : 'border-subtle opacity-60 hover:opacity-100');
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      aria-label={file.name || 'Кадр'}
      className={`relative flex-shrink-0 w-14 h-10 overflow-hidden rounded-sm border ${border}`}
    >
      {src && !failed && (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
          onError={() => {
            if (preview.fallbackStoragePath && !useFallback) setUseFallback(true);
          }}
        />
      )}
      {(loading || (!src && !failed)) && (
        <span className="absolute inset-0 bg-brand-100 animate-pulse" aria-hidden="true" />
      )}
      {failed && (
        <span className="absolute inset-0 flex items-center justify-center bg-brand-50 text-brand-300">
          <ImageIcon size={14} strokeWidth={1.5} aria-hidden="true" />
        </span>
      )}
    </button>
  );
};

const decisionOf = (file: ProjectFile) => file.status || FileStatus.PENDING;

export const VisualizationViewer: React.FC<VisualizationViewerProps> = (props) => {
  const tab = props.files[props.index]?.tabId;
  return tab === TabId.FINAL_PROJECT || tab === TabId.OTHER || tab === TabId.MEASUREMENTS
    ? <SharedFileViewer {...props} /> : <ReviewViewer {...props} />;
};

const ReviewViewer: React.FC<VisualizationViewerProps> = ({
  files,
  index,
  onIndexChange,
  onClose,
  currentUser,
  onStatusChange,
  onCommentSent,
  onDelete,
  kind = 'visualizations',
  onVersionsChanged,
  onVersionSelect,
}) => {
  const file = files[index];
  const media = useStorageUrl(file?.url, file?.storagePath);
  const mediaSrc = media.src;
  const copy = ALBUM_COPY[kind];
  const [comments, setComments] = useState<FileComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = JSON.stringify([file?.id, file?.displayedVersionId]);
  const draft = drafts[draftKey] || '';
  const setDraft = (value: string) => setDrafts(previous => ({ ...previous, [draftKey]: value }));
  const clearSentDraft = () => setDrafts(previous =>
    previous[draftKey] === draft ? { ...previous, [draftKey]: '' } : previous);
  const [sending, setSending] = useState(false);
  const [slideshow, setSlideshow] = useState(false);
  const [pdfExpanded, setPdfExpanded] = useState(false);
  const [pdfPage, setPdfPage] = useState(1);
  useEffect(() => { setPdfExpanded(false); setPdfPage(1); }, [file?.id, file?.displayedVersionId, file?.storagePath]);
  const [slideControlsVisible, setSlideControlsVisible] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [openRemarkCount, setOpenRemarkCount] = useState(0);
  const [remarkCount, setRemarkCount] = useState(0);
  const [feedbackMode, setFeedbackMode] = useState<'history' | 'revision'>('history');
  const [voicePending, setVoicePending] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDialogElement>(null);
  const wellRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const photoRef = useRef<HTMLImageElement>(null);
  const mutationLockRef = useRef(false);
  const insertedCommentRef = useRef<{ fileId: string; body: string; id?: string } | null>(null);

  const isPdf = file?.type === 'pdf';
  const isImage = file?.type === 'image';
  const isVideo = file?.type === 'video';
  const mediaZoom = useAnchoredZoom(slideshow ? slideRef : wellRef, photoRef, `${file?.id}:${file?.displayedVersionId}:${slideshow}`, { onSwipe: dir => go(dir), onTap: () => { if (slideshow) setSlideControlsVisible(value => !value); else openSlideshow(); } }, isImage, true);
  const { zoom, setZoom, pan, setPan } = mediaZoom;
  const canLeaf = files.length > 1;
  const isClient = currentUser.role === UserRole.CLIENT;
  const isAdmin = isPlatformAdmin(currentUser);
  const isDesigner = currentUser.role === UserRole.DESIGNER || isAdmin;
  const displayedVersion = file?.versions?.find((version) => version.id === file.displayedVersionId);
  const canDecide = isClient && !isPendingDeletion(file) && !!onStatusChange && file?.displayedVersionId === file?.reviewVersionId && displayedVersion?.reviewState === 'SUBMITTED';
  const canPostComment = !isAdmin && (currentUser.role === UserRole.DESIGNER || (isClient && canDecide));
  const visibleComments = isAdmin
    ? comments
    : comments.filter((c) => !isAdminActorRole(c.author?.role));
  const pendingDeletion = isPendingDeletion(file);
  const deletionMode = getFileDeletionMode(currentUser);
  const showDelete = Boolean(onDelete && isDesigner && deletionMode !== 'hidden' && !pendingDeletion);
  const decision = file ? decisionOf(file) : FileStatus.PENDING;

  const go = useCallback((dir: -1 | 1) => {
    if (files.length < 2) return;
    mediaZoom.reset();
    onIndexChange(Math.max(0, Math.min(files.length - 1, index + dir)));
  }, [files.length, index, onIndexChange]);

  const openSlideshow = useCallback(() => {
    if (isPdf) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSlideControlsVisible(true);
    setSlideshow(true);
  }, [isPdf]);

  const closeSlideshow = useCallback(() => {
    setSlideshow(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setDeleting(false);
    insertedCommentRef.current = null;
  }, [file?.id, file?.displayedVersionId]);

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    setComments([]);
    setLoadingComments(true);
    fetchFileComments(file.id, file.displayedVersionId)
      .then((rows) => {
        if (!cancelled) setComments(rows);
      })
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });
    return () => { cancelled = true; };
  }, [file?.id, file?.displayedVersionId]);

  useEffect(() => {
    if (!file?.id) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void fetchFileComments(file.id, file.displayedVersionId).then((rows) => {
          if (active) setComments(rows);
        });
      }, 120);
    };
    const channel = supabase
      .channel(`file-comments:${file.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'file_comments', filter: `file_id=eq.${file.id}` }, reload)
      .subscribe();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [file?.id, file?.displayedVersionId]);

  useEffect(() => {
    const overlay = overlayRef.current;
    const viewport = window.visualViewport;
    if (!overlay || !viewport) return;

    const syncViewport = () => {
      const focused = document.activeElement;
      const editing = focused instanceof HTMLElement && overlay.contains(focused)
        && focused.matches('textarea, input:not([type="file"]):not([type="button"]):not([type="checkbox"]), [contenteditable="true"]');
      const keyboardInset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      // A stale iOS visualViewport measurement without an active input must not
      // shrink the review dialog. Keep a single fixed inset rectangle by default.
      overlay.style.top = editing && keyboardInset > 40 ? `${Math.round(viewport.offsetTop)}px` : '';
      overlay.style.bottom = editing && keyboardInset > 40 ? `${Math.round(keyboardInset)}px` : '';
    };

    viewport.addEventListener('resize', syncViewport);
    viewport.addEventListener('scroll', syncViewport);
    overlay.addEventListener('focusin', syncViewport);
    overlay.addEventListener('focusout', syncViewport);
    syncViewport();
    return () => {
      viewport.removeEventListener('resize', syncViewport);
      viewport.removeEventListener('scroll', syncViewport);
      overlay.removeEventListener('focusin', syncViewport);
      overlay.removeEventListener('focusout', syncViewport);
      overlay.style.top = '';
      overlay.style.bottom = '';
    };
  }, [file?.id, file?.displayedVersionId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pdfExpanded || detailsRef.current?.open) return;
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') {
        if (slideshow) closeSlideshow();
        else onClose();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Math.min(MAX_ZOOM, +(z + ZOOM_STEP).toFixed(2)));
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoom((z) => {
          const next = Math.max(MIN_ZOOM, +(z - ZOOM_STEP).toFixed(2));
          if (next === MIN_ZOOM) setPan({ x: 0, y: 0 });
          return next;
        });
      }
      if (!canLeaf) return;
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canLeaf, go, onClose, slideshow, closeSlideshow, pdfExpanded]);


  if (!file) return null;

  const reviewStatus = materialReviewStatus(file);
  const needsRevision = reviewStatus.label === 'Нужны правки';
  const decisionComment = (displayedVersion && displayedVersion.origin !== 'MIGRATED_BASELINE'
    ? displayedVersion.decisionComment
    : displayedVersion?.decisionComment || file.clientComment || file.statusComment)?.trim();
  const feedbackCount = remarkCount + visibleComments.length;
  const openFeedback = (mode: 'history' | 'revision' = 'history') => {
    const details = detailsRef.current;
    if (!details) return;
    setFeedbackMode(mode);
    if (!details.open) details.showModal();
  };
  const closeFeedback = () => {
    if (sending || voicePending) {
      toast('Завершите отправку или удалите незавершённую голосовую запись.');
      return;
    }
    detailsRef.current?.close();
    setFeedbackMode('history');
  };

  const changeZoom = (dir: -1 | 1) => {
    setZoom((z) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +(z + dir * ZOOM_STEP).toFixed(2)));
      if (next === MIN_ZOOM) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const submitComment = async (text: string, images?: File[], requestId?: string): Promise<boolean> => {
    if (!text || !canPostComment) return false;
    if (!acquireSyncLock(mutationLockRef)) return false;
    setSending(true);
    try {
      const paths = images?.length && requestId ? await uploadLayoutExamples(images, currentUser.id, file.projectId, requestId) : undefined;
      const alreadyInserted = insertedCommentRef.current?.fileId === file.id
        && insertedCommentRef.current?.body === text;
      let commentId = insertedCommentRef.current?.id;
      if (!alreadyInserted) {
        const created = await addFileComment(file.id, currentUser.id, text, {
          name: currentUser.name,
          role: currentUser.role,
          avatarUrl: currentUser.avatarUrl,
        }, file.displayedVersionId || file.reviewVersionId || file.currentVersionId, paths && requestId ? { paths, requestId } : undefined);
        commentId = created.id;
        insertedCommentRef.current = { fileId: file.id, body: text, id: created.id };
        setComments((prev) => (prev.some((row) => row.id === created.id) ? prev : [...prev, created]));
      }
      insertedCommentRef.current = null;
      clearSentDraft();
      onCommentSent?.(text, file, commentId);
      toast.success('Комментарий отправлен');
      return true;
    } catch (err) {
      console.error(err);
      toast.error('Не удалось отправить комментарий. Текст и примеры сохранены в открытой форме — повторите отправку.');
      return false;
    } finally {
      releaseSyncLock(mutationLockRef);
      setSending(false);
    }
  };

  const decideStatus = async (status: FileStatus, comment?: string): Promise<boolean> => {
    if (!canDecide || !displayedVersion || voicePending) return false;
    if (!acquireSyncLock(mutationLockRef)) return false;
    setSending(true);
    try {
      const saved = await onStatusChange?.(file.id, status, comment, displayedVersion.id);
      if (saved === false) return false;
      if (comment) clearSentDraft();
      toast.success(status === FileStatus.APPROVED ? 'Материал утверждён' : status === FileStatus.REJECTED ? 'Материал отклонён' : 'Запрос на правки отправлен');
      return true;
    } catch {
      toast.error('Не удалось сохранить решение. Повторите попытку.');
      return false;
    } finally {
      setSending(false);
      releaseSyncLock(mutationLockRef);
    }
  };

  const submitRevision = async () => {
    if (await decideStatus(FileStatus.REVISION, draft.trim() || undefined)) {
      detailsRef.current?.close();
      setFeedbackMode('history');
    }
  };

  const chooseDecision = (status: FileStatus) => {
    if (draft.trim()) {
      toast.error('Сначала отправьте текст или очистите поле.');
      openFeedback('history');
      return;
    }
    if (status === FileStatus.REJECTED && !window.confirm('Отказаться от этого варианта?')) return;
    void decideStatus(status);
  };

  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const url = file.storagePath ? await getSignedDownloadUrl(file.storagePath, file.name) : mediaSrc;
      if (!url || !isSafeHref(url)) throw new Error('Download unavailable');
      const link = document.createElement('a');
      link.href = url; link.download = file.name;
      document.body.appendChild(link); link.click(); link.remove();
      void recordClientMaterialEvent(currentUser, file, 'FILE_DOWNLOAD_REQUESTED');
    } catch { toast.error('Не удалось скачать файл'); }
    finally { setDownloading(false); }
  };

  const handleDelete = async () => {
    if (!file || !onDelete || deleting) return;
    if (!confirm(FILE_DELETION_REQUEST_CONFIRM)) return;
    setDeleting(true);
    try {
      await onDelete(file.id);
    } finally {
      setDeleting(false);
    }
  };

  const roomTitle = file.room || copy.all;
  const card = 'bg-white overflow-hidden flex flex-col';

  const decisionClass = 'vz-decision-control min-h-[44px] min-w-0 px-1.5 py-2 rounded-xl text-[12px] sm:text-sm font-medium flex items-center justify-center gap-1 transition-colors border active:scale-[0.98] disabled:opacity-50';

  const bindPan = mediaZoom.bind;

  const photoImg = (fullScreen = false) => (
    <ViewerPhoto
      key={`${file.id}:${file.displayedVersionId || ''}:${file.storagePath || ''}:${mediaSrc}`}
      src={mediaSrc}
      title={file.name}
      imageRef={fullScreen === slideshow ? photoRef : undefined}
      onReady={mediaZoom.refresh}
      loading={media.loading}
      failed={media.failed}
      style={{
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: 'center center',

      }}
    />
  );

  return ReactDOM.createPortal(
    <div
      ref={overlayRef}
      className="vz-review-layer fixed inset-0 z-[9999] flex items-stretch lg:items-center justify-center lg:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
    >
      <div
        className="absolute inset-0 bg-black/60 lg:backdrop-blur-sm"
        onClick={onClose}
      />

      <div
        className="vz-review-panel relative z-10 flex flex-col lg:flex-row items-stretch gap-0 w-full max-w-[1440px] h-full min-h-0 max-h-full lg:rounded-2xl bg-white shadow-2xl overscroll-contain"
        onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <div
          className={`vz-review-media ${card} w-full min-w-0 min-h-0 lg:flex-1`}
          onClick={(e) => e.stopPropagation()}
        >
          <header className="flex-shrink-0 px-3 py-2 md:px-5 md:py-3 border-b border-brand-100 flex items-center justify-between gap-2 bg-brand-50">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[10px] uppercase tracking-[0.2em] text-brand-400 font-bold">
                {roomTitle}
                {canLeaf ? ` · ${index + 1} / ${files.length}` : ''}
              </p>
              <p className="text-sm font-medium text-brand-800 truncate" title={file.name}>{file.name}</p>
              {pendingDeletion && <p className="truncate text-[10px] font-medium text-red-700">Ожидает удаления</p>}
            </div>
            <div role="group" aria-label="Действия с файлом" className="flex shrink-0 items-center gap-0">
              {isImage && <PhotoShareButton key={file.id + ':' + (file.displayedVersionId || '') + ':' + (file.storagePath || file.url)} file={file} previewSrc={mediaSrc} onDownload={() => void download()} />}
              <button type="button" onClick={() => void download()} disabled={downloading} title="Скачать оригинал" aria-label="Скачать оригинал" className="relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-700 transition-colors hover:bg-brand-100 active:scale-[0.97] disabled:opacity-40">{downloading ? <Loader2 size={20} className="animate-spin" /> : <Download size={20} />}</button>
              {showDelete && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-700 transition-colors hover:bg-brand-100 active:scale-[0.97] disabled:opacity-40 hover:text-red-700 hover:bg-red-50"
                  aria-label="Запросить удаление"
                  title="Запросить удаление"
                >
                  {deleting ? <Loader2 size={20} className="animate-spin" /> : <Trash2 size={20} />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="relative inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-700 transition-colors hover:bg-brand-100 active:scale-[0.97] disabled:opacity-40"
                aria-label="Закрыть"
              >
                <X size={20} />
              </button>
            </div>
          </header>

          {canDecide && <div role="group" aria-label="Решение по материалу" aria-busy={sending}
            className="shrink-0 grid grid-cols-3 gap-1.5 border-b border-brand-100 bg-white px-3 py-2">
            <button type="button" disabled={sending || openRemarkCount > 0 || voicePending}
              title={openRemarkCount > 0 ? 'Есть открытые замечания' : 'Утвердить эту версию'}
              onClick={() => chooseDecision(FileStatus.APPROVED)}
              className={`${decisionClass} bg-green-50 text-green-700 border-green-200 hover:bg-green-100`}>
              <Check size={15} className="shrink-0" /> Утвердить
            </button>
            <button type="button" disabled={sending} onClick={() => openFeedback('revision')}
              className={`${decisionClass} bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100`}>
              <MessageSquare size={15} className="shrink-0" /> Нужны правки
            </button>
            <button type="button" disabled={sending || voicePending} onClick={() => chooseDecision(FileStatus.REJECTED)}
              className={`${decisionClass} bg-red-50 text-red-700 border-red-200 hover:bg-red-100`}>
              <X size={15} className="shrink-0" /> Отказаться
            </button>
          </div>}
          {canDecide && openRemarkCount > 0 && <p className="shrink-0 px-3 py-1 text-[11px] text-brand-600">Утверждение доступно после выполнения открытых замечаний.</p>}
          <button type="button" onClick={() => openFeedback('history')} aria-controls="vz-material-feedback" aria-haspopup="dialog"
            className="flex shrink-0 min-h-11 w-full items-center gap-2 border-b border-brand-100 bg-white px-3 py-2 text-left text-xs text-brand-700 hover:bg-brand-50">
            <MessageSquare size={17} className="shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="font-medium">Обратная связь</span>
              {(needsRevision || feedbackCount > 0 || decisionComment) && <span className="block truncate text-brand-600">{decisionComment || (feedbackCount > 0 ? `Замечания и сообщения: ${feedbackCount}` : 'Комментарий к решению не оставлен')}</span>}
            </span>
            <span className={`shrink-0 rounded px-2 py-1 font-medium ${reviewStatus.className}`}>{reviewStatus.label}</span>
            <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
          </button>

          {isImage && <div className="flex shrink-0 items-center justify-center gap-1 border-b border-brand-100 bg-white p-2">
            <button type="button" onClick={() => changeZoom(-1)} disabled={zoom <= MIN_ZOOM} aria-label="Уменьшить" className="rounded p-2 text-brand-600 disabled:opacity-30"><ZoomOut size={18} /></button>
            <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} title="Показать изображение целиком" className="rounded px-2 py-1 text-xs text-brand-600">{zoom === 1 ? 'Целиком' : `${Math.round(zoom * 100)}%`}</button>
            <button type="button" onClick={() => changeZoom(1)} disabled={zoom >= MAX_ZOOM} aria-label="Увеличить" className="rounded p-2 text-brand-600 disabled:opacity-30"><ZoomIn size={18} /></button>
            <button type="button" onClick={openSlideshow} aria-label="На весь экран" className="rounded p-2 text-brand-600"><Maximize2 size={18} /></button>

          </div>}

          <div
            ref={wellRef}
            className={`vz-review-well relative w-full min-h-0 flex-1 bg-brand-50 flex items-center justify-center overflow-hidden ${isImage ? 'touch-none' : ''} ${zoom > 1 ? 'cursor-grab' : ''}`}
            {...bindPan}

          >
            {isPdf ? (
              <PdfDocumentPreview fill onPageRendered={(page, total) => { if (!pdfExpanded) void recordClientMaterialEvent(currentUser, file, 'PDF_PAGE_SHOWN', page, total); }} storagePath={file.storagePath} url={mediaSrc} title={file.name} selectedPage={pdfPage} onPageChange={setPdfPage} onExpand={() => setPdfExpanded(true)} />
            ) : isVideo ? (
              <video src={mediaSrc} controls playsInline className="max-h-full max-w-full" />
            ) : isImage ? (
              photoImg()
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-white p-6 text-center">
                <FileText size={36} className="text-brand-300" />
                <p className="text-sm text-brand-600">Предпросмотр этого формата недоступен</p>
                <a href={mediaSrc} target="_blank" rel="noopener noreferrer" className="rounded-sm bg-brand-900 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white">Открыть файл</a>
              </div>
            )}

            {canLeaf && (
              <>
                <button
                  type="button"
                  disabled={index <= 0}
                  onClick={() => go(-1)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/90 text-brand-700 border border-subtle shadow-sm hover:bg-white active:scale-[0.97]"
                  aria-label="Предыдущий кадр"
                >
                  <ChevronLeft size={22} />
                </button>
                <button
                  type="button"
                  disabled={index >= files.length - 1}
                  onClick={() => go(1)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-white/90 text-brand-700 border border-subtle shadow-sm hover:bg-white active:scale-[0.97]"
                  aria-label="Следующий кадр"
                >
                  <ChevronRight size={22} />
                </button>
              </>
            )}
          </div>

          {canLeaf && (
            <div className="flex flex-shrink-0 bg-white border-t border-brand-100 px-4 pt-3 pb-5 overflow-x-auto gap-2">
              {files.map((f, i) => (
                <FilmstripThumb
                  key={f.id}
                  file={f}
                  active={i === index}
                  onSelect={() => onIndexChange(i)}
                  variant="light"
                />
              ))}
            </div>
          )}
        </div>

        <dialog ref={detailsRef} id="vz-material-feedback"
          aria-label="Обратная связь по материалу"
          onCancel={event => { event.preventDefault(); closeFeedback(); }}
          onClose={() => setFeedbackMode('history')}
          onKeyDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) closeFeedback(); }}
          className="vz-feedback-dialog bg-brand-50 text-brand-900 shadow-2xl">
          <div className="vz-feedback-inner bg-brand-50">
            <header className="vz-feedback-header flex items-center justify-between gap-3 border-b border-brand-100 bg-white px-4 py-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold">{feedbackMode === 'revision' && canDecide ? 'Нужны правки' : 'Замечания и история'}</h2>
                <p className="truncate text-xs text-brand-500" title={file.name}>{file.name}</p>
              </div>
              <button type="button" autoFocus aria-label="Закрыть обратную связь" onClick={closeFeedback}
                className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-brand-700 hover:bg-brand-100"><X size={20} /></button>
            </header>
            <div className="vz-feedback-body">
              {onVersionsChanged && onVersionSelect ? <FileVersionReviewPanel
                key={file.id + ":" + file.displayedVersionId}
                file={file}
                currentUser={currentUser}
                onRefresh={onVersionsChanged}
                onSelectVersion={versionId => onVersionSelect(file.id, versionId)}
                comments={visibleComments}
                loadingComments={loadingComments}
                draft={draft}
                onDraftChange={setDraft}
                onSendComment={(images, requestId) => submitComment(draft.trim(), images, requestId)}
                sendingComment={sending}
                canPostComment={canPostComment}
                composerRef={draftRef}
                onOpenRemarksChange={setOpenRemarkCount}
                onRemarkCountChange={setRemarkCount}
                decisionComment={decisionComment}
                revisionMode={feedbackMode === 'revision' && canDecide}
                onSubmitRevision={submitRevision}
                onVoicePendingChange={setVoicePending}
              /> : <>
                {decisionComment && <section aria-label="Комментарий к решению клиента" className="rounded-2xl border border-brand-100 bg-white p-4">
                  <h3 className="text-sm font-semibold">Комментарий к решению клиента</h3>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm">{decisionComment}</p>
                </section>}
                {feedbackMode === 'revision' && canDecide && <section className="space-y-3 rounded-2xl border border-brand-100 bg-white p-4">
                  <label className="block text-sm font-medium" htmlFor="vz-revision-text">Что изменить? (необязательно)</label>
                  <textarea id="vz-revision-text" value={draft} onChange={event => setDraft(event.target.value)} rows={3} maxLength={4000} className="w-full rounded-xl border border-brand-200 bg-white p-3 text-sm" />
                  <button type="button" disabled={sending} onClick={() => void submitRevision()} className="min-h-[44px] w-full rounded-xl bg-brand-900 px-4 text-sm text-white">Отправить на доработку</button>
                </section>}
                {!decisionComment && feedbackMode === 'history' && <p className="rounded-2xl border border-brand-100 bg-white p-4 text-sm text-brand-600">Комментариев не оставлено</p>}
              </>}
              {isClient && file.displayedVersionId && <details className="rounded-2xl border border-brand-100 bg-white p-4">
                <summary className="cursor-pointer text-sm font-medium text-brand-700">Дополнительно · ознакомление</summary>
                <div className="mt-3"><MaterialAcknowledgement key={`${file.displayedVersionId}:${currentUser.id}`} file={file} user={currentUser} /></div>
              </details>}
            </div>
          </div>
        </dialog>
      </div>

      {pdfExpanded && isPdf && <SharedFileViewer files={[file]} index={0} currentUser={currentUser} onIndexChange={() => undefined} onClose={() => setPdfExpanded(false)} initialPdfPage={pdfPage} onPdfPageChange={setPdfPage} />}
      {slideshow && isImage && (
        <div className="vz-review-slideshow fixed inset-0 z-[10000] bg-black" role="dialog" aria-label="Слайд-шоу">
          <div className={`absolute top-0 inset-x-0 z-20 items-center justify-between px-4 py-3 bg-gradient-to-b from-black/70 to-transparent ${slideControlsVisible ? 'flex' : 'hidden'}`}>
            <p className="text-[10px] uppercase tracking-widest text-white/80 font-bold">
              {roomTitle}
              {canLeaf ? ` · ${index + 1} / ${files.length}` : ''}
            </p>
            <button
              type="button"
              onClick={closeSlideshow}
              className="p-2 rounded-full text-white/80 hover:text-white hover:bg-white/10 active:scale-[0.97]"
              aria-label="Закрыть слайд-шоу"
            >
              <X size={22} />
            </button>
          </div>

          <div
            ref={slideRef}
            className={`absolute inset-0 flex items-center justify-center overflow-hidden touch-none ${zoom > 1 ? 'cursor-grab' : ''}`}
            {...bindPan}
          >
            {photoImg(true)}
            {canLeaf && (
              <>
                <button
                  type="button"
                  disabled={index <= 0}
                  onClick={() => go(-1)}
                  className="absolute left-[max(.5rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 min-h-11 min-w-11 p-2 rounded-full bg-black/45 border border-white/20 text-white disabled:opacity-25 hover:bg-black/60 active:scale-[0.97]"
                  aria-label="Предыдущий кадр"
                >
                  <ChevronLeft size={28} />
                </button>
                <button
                  type="button"
                  disabled={index >= files.length - 1}
                  onClick={() => go(1)}
                  className="absolute right-[max(.5rem,env(safe-area-inset-right))] top-1/2 -translate-y-1/2 min-h-11 min-w-11 p-2 rounded-full bg-black/45 border border-white/20 text-white disabled:opacity-25 hover:bg-black/60 active:scale-[0.97]"
                  aria-label="Следующий кадр"
                >
                  <ChevronRight size={28} />
                </button>
              </>
            )}
          </div>

          {canLeaf && slideControlsVisible && (
            <div className="absolute bottom-0 inset-x-0 z-20 px-4 pb-[max(24px,var(--vz-safe-bottom))] pt-8 bg-gradient-to-t from-black/70 to-transparent overflow-x-auto flex gap-2 justify-center">
              {files.map((f, i) => (
                <FilmstripThumb
                  key={f.id}
                  file={f}
                  active={i === index}
                  onSelect={() => onIndexChange(i)}
                  variant="dark"
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>,
    document.body
  );
};
