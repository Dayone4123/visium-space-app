import React, { useEffect, useState } from 'react';
import { useStorageUrl } from './useSignedUrl';

const ExampleImage: React.FC<{ path: string; index: number }> = ({ path, index }) => {
  const media = useStorageUrl(undefined, path);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [media.src]);
  return <div className="min-w-0">
    {media.src && !media.failed && !failed ? <a href={media.src} target="_blank" rel="noreferrer" aria-label={`Открыть пример ${index + 1} полностью`}>
      <img src={media.src} alt={`Пример к планировке ${index + 1}`} loading="lazy" onError={() => setFailed(true)}
        className="h-28 w-full rounded-lg border border-brand-100 bg-brand-50 object-contain" />
    </a> : <button type="button" onClick={() => { setFailed(false); media.refresh(); }} className="min-h-20 w-full rounded-lg border border-brand-200 px-2 text-xs">
      {media.loading ? 'Загрузка примера…' : 'Повторить загрузку примера'}
    </button>}
  </div>;
};

export const LayoutCommentImages: React.FC<{ paths?: string[] }> = ({ paths }) => paths?.length ?
  <div className="mt-3"><p className="mb-2 text-xs text-brand-500">Примеры к планировке · нажмите, чтобы рассмотреть</p>
    <div className="grid grid-cols-2 gap-2">{paths.map((path, index) => <ExampleImage key={path} path={path} index={index} />)}</div>
  </div> : null;

export const LayoutExampleDraft: React.FC<{ images: File[]; disabled: boolean; onRemove: (index: number) => void }> = ({ images, disabled, onRemove }) => {
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = images.map(image => URL.createObjectURL(image));
    setPreviews(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [images]);
  return <div className="mt-2 grid grid-cols-3 gap-2">{images.map((image, index) => <div key={index} className="min-w-0">
    <img src={previews[index]} alt={image.name} className="h-16 w-full rounded bg-white object-contain" />
    <button type="button" disabled={disabled} onClick={() => onRemove(index)} className="min-h-9 w-full truncate text-xs text-brand-600" aria-label={`Убрать пример ${index + 1}`}>Убрать</button>
  </div>)}</div>;
};
