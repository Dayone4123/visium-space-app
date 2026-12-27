import React from 'react';
import { X } from 'lucide-react';
import { ProjectFile } from '../types';
import { useSignedUrl } from './useSignedUrl';

interface LightboxProps {
  file: ProjectFile | null;
  onClose: () => void;
}

export const Lightbox: React.FC<LightboxProps> = ({ file, onClose }) => {
  const src = useSignedUrl(file?.url, file?.storagePath);
  if (!file) return null;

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
        className="max-w-[90vw] max-h-[90vh] relative"
        onClick={(e) => e.stopPropagation()} // Prevent close when clicking image
      >
        <img 
          src={src} 
          alt={file.name} 
          className="max-w-full max-h-[90vh] object-contain rounded-sm shadow-2xl"
        />
        <div className="absolute bottom-[-3rem] left-0 right-0 text-center">
           <span className="text-white text-sm font-medium tracking-wide bg-black/50 px-4 py-2 rounded-full">
             {file.name}
           </span>
        </div>
      </div>
    </div>
  );
};
