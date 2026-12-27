import React, { useState, useCallback, useId, useRef } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { isDangerousUploadName } from '../services/uploadMime';

export const PROJECT_FILE_MAX_MB = 70;
const MAX_FILE_SIZE_BYTES = PROJECT_FILE_MAX_MB * 1024 * 1024;
const VIDEO_NAME_RE = /\.(mp4|mov|webm|m4v)$/i;

export const OTHER_FILES_ACCEPT =
  'image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.webm,.m4v';

const snapshotFiles = (list: FileList | File[]): File[] => Array.from(list);

const isVideoFile = (file: File) =>
  file.type.startsWith('video/') || VIDEO_NAME_RE.test(file.name);

const acceptAllowsVideo = (accept?: string) =>
  Boolean(accept && /video|\.mp4|\.mov|\.webm|\.m4v/i.test(accept));

const filterUploadable = (files: File[], accept?: string): File[] => {
  const valid: File[] = [];
  for (const file of files) {
    if (isDangerousUploadName(file.name, file.type)) {
      toast.error(`Файл «${file.name}» этого типа загружать нельзя`);
      continue;
    }
    if (isVideoFile(file) && !acceptAllowsVideo(accept)) {
      toast.error('Видео загружается только в «Прочие файлы»');
      continue;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      toast.error(
        isVideoFile(file)
          ? `Видео «${file.name}» больше ${PROJECT_FILE_MAX_MB} МБ`
          : `Файл ${file.name} слишком большой (максимум ${PROJECT_FILE_MAX_MB} МБ)`
      );
      continue;
    }
    valid.push(file);
  }
  return valid;
};

interface FileUploaderProps {
  onUpload: (
    files: File[],
    onProgress?: (current: number, total: number, fileName: string) => void
  ) => Promise<void>;
  accept?: string;
  disabled?: boolean;
  hint?: string;
}

export const FileUploader: React.FC<FileUploaderProps> = ({
  onUpload,
  accept,
  disabled = false,
  hint,
}) => {
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const busyRef = useRef(false);
  const [result, setResult] = useState('');
  const [fileProgress, setFileProgress] = useState('');

  const runUpload = async (files: File[]) => {
    if (disabled || busyRef.current || files.length === 0) return;
    busyRef.current = true;
    setIsUploading(true);
    setResult('');
    setFileProgress('');
    try {
      await onUpload(files, (current, total, fileName) => setFileProgress(`${current} из ${total}: ${fileName}`));
      setResult('Обработка завершена. Проверьте результат в списке файлов.');
    } catch (err) {
      console.error(err);
      setResult('Не удалось завершить загрузку. Проверьте сообщение об ошибке и повторите попытку.');
    } finally {
      busyRef.current = false;
      setIsUploading(false);
    }
  };

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      if (disabled) return;
      const validFiles = filterUploadable(snapshotFiles(e.dataTransfer.files), accept);

      if (validFiles.length === 0) return;

      await runUpload(validFiles);
    }
  }, [onUpload, disabled, accept]);

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const validFiles = filterUploadable(snapshotFiles(e.target.files), accept);

      e.target.value = '';

      if (validFiles.length === 0) return;

      await runUpload(validFiles);
    }
  };

  return (
    <label
      htmlFor={inputId}
      onDragEnter={disabled ? undefined : handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={disabled || isUploading ? undefined : handleDrop}
      className={`
        relative group block
        border-2 border-dashed rounded-sm transition-all duration-300
        flex flex-col items-center justify-center p-8 text-center
        min-h-[140px] font-serif
        ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
        ${isDragging
          ? 'border-gray-900 bg-brand-50'
          : 'border-brand-200 bg-white hover:border-brand-400 hover:bg-brand-50/50'}
      `}
    >
      <input
        id={inputId}
        type="file"
        multiple
        accept={accept}
        onChange={handleFileInput}
        className="hidden"
        disabled={isUploading || disabled}
      />

      {isUploading ? (
        <div className="flex flex-col items-center animate-fade-in">
          <Loader2 className="w-10 h-10 text-brand-800 animate-spin mb-3" />
          <p className="text-sm font-sans font-medium text-brand-600">Загрузка и серверная проверка формата...</p>
          <p className="text-xs font-sans text-brand-400 mt-1">{fileProgress || 'Подождите окончания проверки. Не закрывайте страницу.'}</p>
        </div>
      ) : (
        <div className="flex flex-col items-center transition-transform group-hover:scale-105 duration-300">
          <div className={`
             w-12 h-12 rounded-full flex items-center justify-center mb-3
             ${isDragging ? 'bg-brand-800 text-white' : 'bg-brand-50 text-brand-400 group-hover:bg-brand-100 group-hover:text-brand-600'}
           `}>
            <Upload size={24} />
          </div>

          <h3 className="text-sm font-bold text-brand-800 mb-1">
            {isDragging ? 'Отпустите файлы здесь' : 'Загрузить файлы'}
          </h3>
          <p className="text-xs font-sans text-brand-500 max-w-[250px] leading-relaxed">
            {hint || `Перетащите файлы (PDF, изображения, документы) или кликните для выбора. До ${PROJECT_FILE_MAX_MB} МБ`}
          </p>
        </div>
      )}
      {!isUploading && result && <p role="status" className="mt-3 max-w-md text-xs font-sans text-brand-600">{result}</p>}
    </label>
  );
};
