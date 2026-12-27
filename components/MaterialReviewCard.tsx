import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon, Trash2 } from 'lucide-react';
import { ProjectFile } from '../types';
import { StorageImage } from './StorageImage';
import { PdfThumbnail } from './PdfThumbnail';
import { fetchPdfData } from '../services/s3Service';
import { filePreviewPaths } from '../services/imageThumbnail';
import { materialReviewStatus } from '../services/materialReviewStatus';
import { isPendingDeletion } from '../services/orgPermissions';
import { FILE_DELETION_REQUEST_CONFIRM } from '../services/fileDeletionFlow';

export const MaterialReviewCard: React.FC<{ file: ProjectFile; onOpen: () => void; onDelete?: () => void }> = ({ file, onOpen, onDelete }) => {
  const [pdfData, setPdfData] = useState<Uint8Array>();
  const [pdfFailed, setPdfFailed] = useState(false);
  const preview = filePreviewPaths(file);
  const status = materialReviewStatus(file);
  const pending = isPendingDeletion(file);
  useEffect(() => {
    let live = true;
    setPdfData(undefined); setPdfFailed(false);
    if (file.type === 'pdf' && file.storagePath) {
      void fetchPdfData(file.storagePath).then(data => { if (live) setPdfData(data); }).catch(() => { if (live) setPdfFailed(true); });
    }
    return () => { live = false; };
  }, [file.type, file.storagePath]);
  return <article className={`vz-review-tile group relative overflow-hidden rounded-xl border border-brand-100 bg-white transition-shadow hover:shadow-md ${pending ? 'opacity-50' : ''}`}>
    <button type="button" onClick={onOpen} className="block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500" aria-label={`Открыть ${file.name}`}>
      <div className="vz-review-preview relative aspect-[4/3] overflow-hidden bg-brand-50">
        {file.type === 'image' ? <StorageImage url={preview.url} storagePath={preview.storagePath} fallbackStoragePath={preview.fallbackStoragePath} alt={file.name} className="h-full w-full object-cover" /> : pdfData ? <PdfThumbnail url="" pdfData={pdfData} className="h-full w-full [&_img]:object-cover [&>div]:hidden" /> : !pdfFailed && file.type === 'pdf' && file.storagePath ? <MediaSkeleton label="Загрузка превью PDF" className="absolute inset-0"/> : <div className="flex h-full items-center justify-center text-brand-300"><FileText size={40} />{pdfFailed && <span className="sr-only">Предпросмотр недоступен</span>}</div>}
        <span className={`vz-review-badge absolute left-2 top-2 rounded-md px-2 py-1 text-[11px] font-medium ${pending ? 'bg-red-50 text-red-700' : status.className}`}>{pending ? 'Ожидает удаления' : status.label}</span>
      </div>
      <div className="vz-review-copy border-t border-brand-100 px-3 py-3"><p className="vz-review-name line-clamp-2 text-sm font-medium text-brand-800 break-words" title={file.name}>{file.name}</p><div className="mt-1 flex items-center gap-1.5 text-xs text-brand-400">{file.type === 'pdf' ? <FileText size={12} /> : <ImageIcon size={12} />}<span>{file.type === 'pdf' ? 'PDF' : 'Изображение'}</span>{file.room && <><span>·</span><span className="truncate">{file.room}</span></>}</div></div>
    </button>
    {onDelete && !pending && <button type="button" onClick={() => { if (confirm(FILE_DELETION_REQUEST_CONFIRM)) onDelete(); }} aria-label={`Запросить удаление ${file.name}`} className="absolute right-2 top-2 rounded-md bg-white p-1.5 text-brand-400 hover:text-red-700"><Trash2 size={14} /></button>}
  </article>;
};
