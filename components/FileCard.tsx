
import { recordClientMaterialEvent } from '../services/clientActivityService';
import React, { useState, useEffect } from 'react';
import { ProjectFile, UserRole, FileStatus, TabId, User } from '../types';
import { STATUS_LABELS } from '../constants';
import { Download, FileText, Film, Eye, Check, X, AlertTriangle, MessageSquare, Trash2, PenTool, Loader2 } from 'lucide-react';
import { PdfThumbnail } from './PdfThumbnail';
import { StorageImage, MediaLoading } from './StorageImage';
import { getSignedDownloadUrl, fetchPdfData, resolveReadableUrl } from '../services/s3Service';
import { openSafeExternal } from '../services/safeUrl';
import { isOfficeFileName } from '../services/uploadMime';
import { Modal } from './Modal';
import { FILE_DELETION_REQUEST_CONFIRM } from '../services/fileDeletionFlow';
import { getFileDeletionMode, isPendingDeletion } from '../services/orgPermissions';
import { filePreviewPaths } from '../services/imageThumbnail';
import { formatFileMetadata } from '../services/fileMetadata';

interface FileCardProps {
  file: ProjectFile;
  userRole: UserRole;
  currentUser?: User;
  onStatusChange: (fileId: string, status: FileStatus, comment?: string) => void;
  onView: (file: ProjectFile) => void;
  onDelete?: (fileId: string) => void | Promise<void>;
}


export const FileCard: React.FC<FileCardProps> = ({ file, userRole, currentUser, onStatusChange, onView, onDelete }) => {
  const [effectiveUrl, setEffectiveUrl] = useState<string>(file.url);
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isCommentModalOpen, setIsCommentModalOpen] = useState(false);
  const [pdfBinaryData, setPdfBinaryData] = useState<Uint8Array | undefined>(undefined);
  const preview = filePreviewPaths(file);

  useEffect(() => {
    let isMounted = true;
    setEffectiveUrl(file.url);
    const needsResolve = file.type !== 'image';
    setIsLoadingUrl(needsResolve);

    const resolve = async () => {
      if (!needsResolve) return;
      try {
        const signed = await resolveReadableUrl(file.url, file.storagePath);
        if (isMounted && signed) setEffectiveUrl(signed);
        if (file.type === 'pdf' && file.storagePath) {
          const data = await fetchPdfData(file.storagePath);
          if (isMounted) setPdfBinaryData(data);
        } else if (isMounted) {
          setPdfBinaryData(undefined);
        }
      } catch {
        if (file.type === 'pdf' && isMounted) {
          setPdfBinaryData(undefined);
        }
      } finally {
        if (isMounted) setIsLoadingUrl(false);
      }
    };

    void resolve();
    return () => { isMounted = false; };
  }, [file.id, file.url, file.storagePath, file.type]);

  const isApprovableTab = [TabId.LAYOUTS, TabId.VISUALIZATIONS, TabId.DRAWINGS].includes(file.tabId);
  const readingOnly = file.tabId === TabId.FINAL_PROJECT || file.tabId === TabId.OTHER || file.tabId === TabId.MEASUREMENTS;
  const isClient = userRole === UserRole.CLIENT;
  const isDesigner = userRole === UserRole.DESIGNER || userRole === UserRole.ADMIN;
  const pendingDeletion = isPendingDeletion(file);
  const deletionMode = getFileDeletionMode(currentUser);
  const showDelete = Boolean(onDelete && !pendingDeletion && deletionMode !== 'hidden');
  const canDecide = isClient && isApprovableTab && !pendingDeletion
    && file.displayedVersionId === file.reviewVersionId
    && file.versions?.some(v => v.id === file.displayedVersionId && v.reviewState === 'SUBMITTED');
  const isImage = file.type === 'image';
  const isPdf = file.type === 'pdf';
  const isVideo = file.type === 'video';
  const isOffice = file.type === 'doc' || isOfficeFileName(file.name);
  const status = file.status || FileStatus.PENDING;

  let statusColorClass = 'border-brand-200';
  let overlayColorClass = '';

  if (!readingOnly && status === FileStatus.APPROVED) {
    statusColorClass = 'border-green-400 ring-1 ring-green-100';
    overlayColorClass = 'bg-green-500/10';
  } else if (!readingOnly && status === FileStatus.REVISION) {
    statusColorClass = 'border-yellow-400 ring-1 ring-yellow-100';
    overlayColorClass = 'bg-yellow-500/10';
  } else if (!readingOnly && status === FileStatus.REJECTED) {
    statusColorClass = 'border-red-400 ring-1 ring-red-100';
    overlayColorClass = 'bg-red-500/10';
  }

  const handleApprove = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    onStatusChange(file.id, FileStatus.APPROVED);
  };

  const handleNeedsWork = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    onStatusChange(file.id, FileStatus.REVISION, 'OPEN_MODAL');
  };

  const handleReject = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    onStatusChange(file.id, FileStatus.REJECTED);
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!onDelete) return;
    const ok = confirm(FILE_DELETION_REQUEST_CONFIRM);
    if (ok) onDelete(file.id);
  };

  const handleDownload = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isDownloading) return;

    setIsDownloading(true);
    try {
      if (file.storagePath) {
        const downloadUrl = await getSignedDownloadUrl(file.storagePath, file.name);
        if (downloadUrl) {
          const link = document.createElement('a');
          link.href = downloadUrl;
          link.setAttribute('download', file.name);
          document.body.appendChild(link);
          link.click();
          void recordClientMaterialEvent(currentUser, file, 'FILE_DOWNLOAD_REQUESTED');
          document.body.removeChild(link);
          setIsDownloading(false);
          return;
        }
      }

      // Priority 2: Fallback to blob fetch (Legacy / Supabase Storage or if signed download failed)
      // Attempt fetch to avoid opening new tab if CORS allows
      try {
        const response = await fetch(effectiveUrl);
        if (!response.ok) throw new Error('Network response was not ok');
        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        void recordClientMaterialEvent(currentUser, file, 'FILE_DOWNLOAD_REQUESTED');

        setTimeout(() => {
          window.URL.revokeObjectURL(blobUrl);
          document.body.removeChild(link);
        }, 100);
      } catch (fetchErr) {
        // Priority 3: Direct Link Open (New Tab) - Last Resort if CORS fails
        console.warn("Direct download failed, opening in new tab", fetchErr);
        openSafeExternal(effectiveUrl);
        void recordClientMaterialEvent(currentUser, file, 'FILE_DOWNLOAD_REQUESTED');
      }

    } catch (err) {
      console.error("Download failed:", err);
      alert("Не удалось скачать файл.");
    } finally {
      setIsDownloading(false);
    }
  }

  const handleOpenComment = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsCommentModalOpen(true);
  }

  const handleView = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOffice && !readingOnly) {
      void handleDownload(e);
      return;
    }
    onView({ ...file, url: effectiveUrl });
  }

  return (
    <div
      className={`vz-document-card bg-white rounded-sm border ${pendingDeletion ? 'border-red-300 ring-1 ring-red-100 opacity-50' : statusColorClass} shadow-sm hover:shadow-md transition-all duration-300 flex flex-col group overflow-visible relative text-left w-full h-full cursor-pointer animate-fade-in`}
      data-review-state={pendingDeletion ? 'deleting' : readingOnly ? 'plain' : status}
      onClick={handleView}
    >
      {/* Modal for viewing the comment */}
      <Modal
        isOpen={isCommentModalOpen}
        onClose={() => setIsCommentModalOpen(false)}
        title="Нужны правки"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 pb-3 border-b border-brand-100">
            <div className="p-2 bg-yellow-50 text-yellow-600 rounded-full">
              <MessageSquare size={20} />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-brand-400">Файл</p>
              <p className="text-sm font-bold text-brand-800 line-clamp-1">{file.name}</p>
            </div>
          </div>
          <div className="bg-brand-50 p-6 rounded-sm border-l-4 border-yellow-400">
            <p className="text-brand-700 leading-relaxed italic">
              «{file.statusComment || 'Текст комментария отсутствует.'}»
            </p>
          </div>
          <div className="flex justify-end pt-2">
            <button
              onClick={() => setIsCommentModalOpen(false)}
              className="px-6 py-2 bg-brand-800 text-white rounded-sm text-[10px] font-bold uppercase tracking-widest hover:bg-brand-900 transition-colors"
            >
              Закрыть
            </button>
          </div>
        </div>
      </Modal>

      {pendingDeletion && (
        <div className="absolute top-2 left-2 z-30 px-2 py-1 rounded-sm text-[9px] font-bold uppercase tracking-widest shadow-sm bg-red-100 text-red-700 border border-red-200">
          Ожидает удаления
        </div>
      )}

      {showDelete && (
        <button
          type="button"
          onClick={handleDelete}
          className="absolute top-2 right-2 z-30 p-1.5 bg-white/70 backdrop-blur-sm text-brand-400 rounded-full border border-white/40 hover:bg-white/90 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 transition-colors shadow-sm before:absolute before:-inset-2 before:content-['']"
          title={readingOnly && file.tabId !== TabId.MEASUREMENTS ? 'Удалить файл' : 'Запросить удаление'}
          aria-label={readingOnly && file.tabId !== TabId.MEASUREMENTS ? 'Удалить файл' : 'Запросить удаление'}
        >
          <Trash2 size={16} className="shrink-0" />
        </button>
      )}

      {/* Status Badge */}
      {!readingOnly && status !== FileStatus.PENDING && !pendingDeletion && (
        <div className={`absolute top-2 left-2 z-20 px-2 py-1 rounded-sm text-[9px] font-bold uppercase tracking-widest shadow-sm flex items-center gap-1.5
            ${status === FileStatus.APPROVED ? 'bg-green-50 text-green-700 border border-green-200' : ''}
            ${status === FileStatus.REVISION ? 'bg-yellow-50 text-yellow-700 border border-yellow-200' : ''}
            ${status === FileStatus.REJECTED ? 'bg-red-50 text-red-700 border border-red-200' : ''}
          `}>
          {status === FileStatus.APPROVED && <Check size={10} />}
          {status === FileStatus.REVISION && <AlertTriangle size={10} />}
          {status === FileStatus.REJECTED && <X size={10} />}
          {status === FileStatus.REVISION ? 'Нужны правки' : STATUS_LABELS[status]}
        </div>
      )}

      {/* Preview Area */}
      <div className="vz-document-preview relative aspect-[4/3] bg-brand-50 overflow-hidden flex items-center justify-center rounded-t-sm">
        {isLoadingUrl ? (
          <MediaLoading />
        ) : isImage ? (
          <StorageImage
            url={preview.url}
            storagePath={preview.storagePath}
            fallbackStoragePath={preview.fallbackStoragePath}
            alt={file.name}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : isPdf ? (
          <PdfThumbnail url={effectiveUrl} pdfData={pdfBinaryData} className="w-full h-full" />
        ) : isVideo ? (
          <div className="relative w-full h-full bg-brand-900">
            <video
              src={effectiveUrl}
              muted
              playsInline
              preload="metadata"
              aria-label={file.name}
              className="w-full h-full object-cover"
            />
            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-black/60 text-white text-[9px] font-bold uppercase tracking-widest">
              <Film size={10} /> Видео
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-brand-400 transition-colors duration-300 group-hover:text-brand-600">
            <FileText strokeWidth={1} size={64} className="mb-2" />
            <span className="text-[10px] font-serif uppercase tracking-widest opacity-60">
              {file.type.toUpperCase()}
            </span>
          </div>
        )}

        <div className={`absolute inset-0 ${overlayColorClass} pointer-events-none transition-colors duration-300`} />

        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-black/10 z-10">
          <div className="bg-white text-brand-800 px-5 py-2.5 rounded-sm text-xs font-bold uppercase tracking-widest shadow-xl flex items-center border border-brand-100 hover:bg-brand-50 active:scale-95 transition-all">
            {(readingOnly || isImage || isPdf || isVideo) ? <Eye size={14} className="mr-2" /> : <Download size={14} className="mr-2" />}
            {(readingOnly || isImage || isPdf || isVideo) ? 'Просмотр' : 'Скачать'}
          </div>
        </div>
      </div>

      <div className="vz-document-copy p-4 flex flex-col flex-grow bg-white">
        <div className="flex justify-between items-start gap-2 mb-2">
          <h3 className="vz-document-name text-sm font-bold text-brand-800 line-clamp-2 leading-tight font-serif flex-1" title={file.name}>
            {file.name}
          </h3>
          <button
            onClick={handleDownload}
            className={`transition-colors flex-shrink-0 p-1 -mt-1 -mr-1 ${isDownloading ? 'text-brand-500' : 'text-brand-300 hover:text-brand-800'}`}
            title="Скачать на устройство"
            disabled={isLoadingUrl || isDownloading}
          >
            {isDownloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
          </button>
        </div>

        {isOffice && (
          <p className="text-[10px] text-brand-500 leading-snug mb-2">
            Файл проверен на соответствие формату. Открывайте макросы только от доверенных лиц
          </p>
        )}

        <p className="text-xs text-brand-500 mb-3">{formatFileMetadata(file.uploadDate, file.size)}</p>

        {/* Comment Action Button (Designer Only) */}
        {!readingOnly && isDesigner && file.statusComment && (
          <button
            onClick={handleOpenComment}
            className="mt-auto flex items-center gap-2 text-yellow-600 hover:text-yellow-700 transition-colors w-fit p-1 -ml-1 rounded hover:bg-yellow-50"
          >
            <MessageSquare size={14} />
            <span className="text-[10px] font-bold uppercase tracking-wide">Нужны правки</span>
          </button>
        )}

        {/* Client Approval Controls */}
        {canDecide && (
          <div
            className="mt-auto pt-3 border-t border-gray-50 flex justify-between gap-1"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
          >
            <button
              onClick={handleApprove}
              className={`flex-1 py-2 rounded-sm flex flex-col items-center justify-center transition-all
                 ${status === FileStatus.APPROVED
                  ? 'bg-green-600 text-white shadow-inner'
                  : 'text-brand-400 hover:bg-green-50 hover:text-green-600 border border-transparent hover:border-green-100'}
               `}
            >
              <Check size={16} className="mb-0.5" />
              <span className="text-[8px] font-bold uppercase tracking-widest">Утвердить</span>
            </button>

            <button
              onClick={handleNeedsWork}
              className={`flex-1 py-2 rounded-sm flex flex-col items-center justify-center transition-all
                 ${status === FileStatus.REVISION
                  ? 'bg-yellow-400 text-yellow-900 shadow-inner'
                  : 'text-brand-400 hover:bg-yellow-50 hover:text-yellow-600 border border-transparent hover:border-yellow-100'}
               `}
            >
              <PenTool size={16} className="mb-0.5" />
              <span className="text-[8px] font-bold uppercase tracking-widest">Нужны правки</span>
            </button>

            <button
              onClick={handleReject}
              className={`flex-1 py-2 rounded-sm flex flex-col items-center justify-center transition-all
                 ${status === FileStatus.REJECTED
                  ? 'bg-red-600 text-white shadow-inner'
                  : 'text-brand-400 hover:bg-red-50 hover:text-red-600 border border-transparent hover:border-red-100'}
               `}
            >
              <X size={16} className="mb-0.5" />
              <span className="text-[8px] font-bold uppercase tracking-widest">Отклонить</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
