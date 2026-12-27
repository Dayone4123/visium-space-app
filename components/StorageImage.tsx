import { MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Image as ImageIcon, RotateCw } from 'lucide-react';
import { reportStorageMediaFailure } from '../services/storageMediaFailure';
import { useStorageUrl } from './useSignedUrl';

export const MediaLoading = () => <MediaSkeleton className="absolute inset-0" />;

export const StorageImage = ({
  url,
  storagePath,
  fallbackStoragePath,
  alt,
  className = '',
  loading,
}: {
  url?: string | null;
  storagePath?: string | null;
  fallbackStoragePath?: string | null;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}) => {
  const primaryIdentity = storagePath || (url || '').split('?')[0];
  const [useFallback, setUseFallback] = useState(false);
  const fallbackUsedFor = useRef('');
  useLayoutEffect(() => {
    setUseFallback(false);
    fallbackUsedFor.current = '';
  }, [primaryIdentity, fallbackStoragePath]);
  const activateFallback = () => {
    if (!fallbackStoragePath || fallbackUsedFor.current === primaryIdentity) return;
    fallbackUsedFor.current = primaryIdentity;
    setUseFallback(true);
  };
  const activePath = useFallback && fallbackStoragePath ? fallbackStoragePath : storagePath;
  const { src, loading: resolving, failed, revision, refresh } = useStorageUrl(url, activePath);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loadedSrc, setLoadedSrc] = useState('');
  const [failedSrc, setFailedSrc] = useState('');
  const [retried, setRetried] = useState(false);
  const identity = activePath || (url || '').split('?')[0];

  useLayoutEffect(() => {
    if (failed && fallbackStoragePath && !useFallback) activateFallback();
  }, [failed, fallbackStoragePath, useFallback, primaryIdentity]);

  useLayoutEffect(() => {
    setFailedSrc('');
    setRetried(false);
    setLoadedSrc('');
  }, [identity]);

  useLayoutEffect(() => {
    const image = imgRef.current;
    if (src && image && image.complete && image.naturalWidth > 0) {
      setLoadedSrc(src);
    } else {
      setLoadedSrc('');
    }
  }, [identity, src]);

  const retry = () => { setFailedSrc(''); setLoadedSrc(''); refresh(); };
  const onError = () => {
    if (!retried) {
      setRetried(true);
      refresh();
      return;
    }
    if (fallbackStoragePath && !useFallback) {
      activateFallback();
      return;
    }
    setFailedSrc(src);
    reportStorageMediaFailure(identity);
  };
  const error = !resolving && (failed || !src || failedSrc === src);
  const showImage = Boolean(src && !error);
  const imageReady = showImage && loadedSrc === src;

  return (
    <div className="relative w-full h-full overflow-hidden">
      {showImage && (
        <img
          ref={imgRef}
          key={`${identity}:${revision}`}
          src={src}
          alt={alt}
          loading={loading}
          decoding="async"
          onLoad={() => setLoadedSrc(src)}
          onError={onError}
          className={`${className} ${imageReady ? 'opacity-100' : 'opacity-0'} motion-safe:transition-opacity motion-safe:duration-200`}
        />
      )}
      {!error && !imageReady && <MediaLoading />}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-brand-50 text-brand-400">
          <ImageIcon size={24} strokeWidth={1.25} aria-hidden="true" />
          <span className="text-[10px] tracking-wide text-center px-2">Изображение недоступно</span>
          <button type="button" onClick={(event) => { event.stopPropagation(); retry(); }} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-brand-600 rounded-lg hover:bg-brand-100">
            <RotateCw size={13} /> Загрузить снова
          </button>
        </div>
      )}
    </div>
  );
};
