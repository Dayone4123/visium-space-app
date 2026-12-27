import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ProjectFile } from '../types';
import { filePreviewPaths } from '../services/imageThumbnail';
import { reportStorageMediaFailure } from '../services/storageMediaFailure';
import { useStorageUrl } from './useSignedUrl';

interface ImageLightboxProps {
  file: ProjectFile | null;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ file, onClose }) => {
  const preview = filePreviewPaths(file || {});
  const media = useStorageUrl(file ? preview.url : null, file ? preview.storagePath : null);
  const [broken, setBroken] = useState(false);
  const refreshed = useRef(false);

  useEffect(() => {
    setBroken(false);
    refreshed.current = false;
  }, [preview.storagePath, preview.url]);

  useEffect(() => {
    if (file && media.failed) reportStorageMediaFailure(preview.storagePath || 'lightbox');
  }, [file, media.failed, preview.storagePath]);

  if (!file) return null;

  const unavailable = media.failed || broken || (!media.loading && !media.src);
  const onMediaError = () => {
    if (!refreshed.current) {
      refreshed.current = true;
      media.refresh();
      return;
    }
    setBroken(true);
    reportStorageMediaFailure(preview.storagePath || 'lightbox');
  };

  return (
    <div 
      className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center animate-fade-in"
      onClick={onClose}
    >
      <button 
        onClick={onClose}
        className="absolute top-6 right-6 text-white/70 hover:text-white transition-colors p-2 bg-white/10 rounded-full hover:bg-white/20"
      >
        <X size={24} />
      </button>

      <div 
        className="max-w-[90vw] max-h-[90vh] relative flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {unavailable ? (
          <p className="text-white/80 text-sm tracking-wide px-6 py-4 bg-white/10 rounded-md">
            {file.type === 'video' ? 'Видео недоступно' : 'Изображение недоступно'}
          </p>
        ) : file.type === 'video' ? (
          <video
            src={media.src}
            controls
            playsInline
            preload="metadata"
            onError={onMediaError}
            className="max-w-full max-h-[90vh] rounded-sm shadow-2xl bg-black"
          >
            Браузер не может показать это видео — скачайте файл.
          </video>
        ) : media.src ? (
          <img
            src={media.src}
            alt={file.name}
            onError={onMediaError}
            className="max-w-full max-h-[90vh] object-contain rounded-sm shadow-2xl"
          />
        ) : (
          <p className="text-white/70 text-sm">Загружаем изображение</p>
        )}
        <div className="absolute -bottom-12 left-0 right-0 text-center pointer-events-none">
           <span className="text-white text-sm font-medium tracking-wide bg-black/50 px-4 py-2 rounded-full inline-block">
             {file.name}
           </span>
        </div>
      </div>
    </div>
  );
};
