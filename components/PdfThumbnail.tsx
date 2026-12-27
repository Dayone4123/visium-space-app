
import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useState, useRef } from 'react';
import { FileText, AlertCircle } from 'lucide-react';

interface PdfThumbnailProps {
  url: string;
  pdfData?: Uint8Array; // Binary PDF data fetched via proxy
  className?: string;
}

export const PdfThumbnail: React.FC<PdfThumbnailProps> = ({ url, pdfData, className = "" }) => {
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;

    const generateThumbnail = async () => {
      if (!pdfData && (!url || url === "#" || url.startsWith('#'))) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        setError(false);

        const pdfjsLib = await import('pdfjs-dist');
        const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

        const docSource = pdfData
          ? { data: pdfData }
          : { url: url, withCredentials: false };

        const loadingTask = pdfjsLib.getDocument(docSource);

        const pdf = await loadingTask.promise;
        const page = await pdf.getPage(1);
        const viewport = page.getViewport({ scale: 0.5 });

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');

        if (!context) throw new Error("Canvas context is null");

        canvas.height = viewport.height;
        canvas.width = viewport.width;

        await (page as any).render({
          canvasContext: context,
          viewport: viewport,
          canvas: canvas
        }).promise;

        if (isMounted.current) {
          setThumbnail(canvas.toDataURL());
          setLoading(false);
        }
      } catch (err: any) {
        console.warn("Failed to generate PDF thumbnail:", err.message || err);
        if (isMounted.current) {
          setError(true);
          setLoading(false);
        }
      }
    };

    void generateThumbnail();

    return () => {
      isMounted.current = false;
    };
  }, [url, pdfData]);

  if (loading) {
    return (
      <MediaSkeleton label="Загрузка превью PDF" className={className || 'w-full h-full'}/>
    );
  }

  if (error || !thumbnail) {
    return (
      <div className={`flex flex-col items-center justify-center bg-brand-50 text-brand-300 ${className}`}>
        <FileText strokeWidth={1} size={48} />
        <div className="flex items-center gap-1 mt-2 opacity-60">
          <AlertCircle size={10} className="text-red-400" />
          <span className="text-[9px] font-serif uppercase tracking-widest">PDF Документ</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <img
        src={thumbnail}
        alt="Превью PDF"
        className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
      />
      <div className="absolute top-2 left-2 bg-red-500 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-sm shadow-sm uppercase">
        PDF
      </div>
    </div>
  );
};
