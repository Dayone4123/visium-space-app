import React, { useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { FileLifecycleStatus, ProjectFile, TabId } from '../types';
import { claimPendingFileAction, fileDeletionUserMessage, finishPendingFileAction } from '../services/fileDeletionFlow';
import { filePreviewPaths } from '../services/imageThumbnail';
import { fetchRequesterNames, handleApproveDeletion, handleRejectDeletion } from '../services/fileDeletionService';
import { StorageImage } from './StorageImage';

interface DeletionApprovalQueueProps {
  projectId: string;
  files: ProjectFile[];
  onApproved: (fileId: string) => void;
  onRejected: (fileId: string) => void;
}

export const DeletionApprovalQueue: React.FC<DeletionApprovalQueueProps> = ({
  projectId,
  files,
  onApproved,
  onRejected,
}) => {
  const pending = files.filter((f) => f.lifecycleStatus === FileLifecycleStatus.PENDING_DELETION);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const ids = pending.map((f) => f.deletionRequestedBy || '').filter(Boolean);
    if (ids.length === 0) {
      setNames({});
      return;
    }
    fetchRequesterNames(ids).then(setNames).catch(() => setNames({}));
  }, [pending.map((f) => f.id).join(',')]);

  if (pending.length === 0) return null;

  const run = async (file: ProjectFile, action: 'approve' | 'reject') => {
    if (!claimPendingFileAction(file.id, file.lifecycleStatus, action)) return;
    setBusyId(file.id);
    let succeeded = false;
    try {
      if (action === 'approve') {
        await handleApproveDeletion(file.id, file.storagePath, projectId, file.lifecycleStatus || '');
        succeeded = true;
        onApproved(file.id);
        toast.success('Файл удалён');
      } else {
        await handleRejectDeletion(file.id, projectId);
        succeeded = true;
        onRejected(file.id);
        toast.success('Запрос отклонён, файл снова в проекте');
      }
    } catch (error) {
      toast.error(await fileDeletionUserMessage(error, action));
    } finally {
      finishPendingFileAction(file.id, action, succeeded);
      setBusyId(null);
    }
  };

  return (
    <section className="mb-8 rounded-xl border border-red-200 bg-red-50/70 p-4 md:p-5">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h3 className="text-sm font-bold uppercase tracking-widest text-red-800">Ожидают удаления</h3>
        <span className="text-[10px] font-bold uppercase tracking-widest text-red-600">{pending.length}</span>
      </div>
      <ul className="space-y-3">
        {pending.map((file) => {
          const busy = busyId === file.id;
          const requester = names[file.deletionRequestedBy || ''] || 'Сотрудник';
          const preview = filePreviewPaths(file);
          return (
            <li
              key={file.id}
              className="flex flex-col sm:flex-row sm:items-center gap-3 bg-white border border-red-100 rounded-xl p-3"
            >
              <div className="w-16 h-16 rounded-md overflow-hidden bg-brand-50 shrink-0 border border-brand-100">
                {file.type === 'image' ? (
                  <StorageImage
                    url={preview.url}
                    storagePath={preview.storagePath}
                    fallbackStoragePath={preview.fallbackStoragePath}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[9px] font-bold uppercase tracking-widest text-brand-400">
                    {file.type}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-brand-900 truncate">{file.name}</p>
                <p className="text-xs text-brand-500 mt-0.5">Запросил: {requester}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(file, 'reject')}
                  className="px-3 py-2 rounded-md text-[10px] font-bold uppercase tracking-widest border border-brand-200 text-brand-600 hover:bg-brand-50 disabled:opacity-50 flex items-center gap-1.5 transition-transform active:scale-[0.97]"
                >
                  {busy ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />}
                  Отклонить
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(file, 'approve')}
                  className="px-3 py-2 rounded-md text-[10px] font-bold uppercase tracking-widest bg-red-700 text-white hover:bg-red-800 disabled:opacity-50 flex items-center gap-1.5 transition-transform active:scale-[0.97]"
                >
                  {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                  {file.tabId === TabId.FINAL_PROJECT || file.tabId === TabId.OTHER ? 'Удалить файл' : 'Одобрить'}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
