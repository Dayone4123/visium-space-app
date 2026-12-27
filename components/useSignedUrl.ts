import { useCallback, useEffect, useState } from 'react';
import { peekCachedSignedViewUrl, resolveReadableUrl } from '../services/s3Service';

export const useStorageUrl = (url?: string | null, storagePath?: string | null) => {
  const [revision, setRevision] = useState(0);
  const key = `${storagePath || ''}\n${(url || '').split('?')[0]}`;
  const peeked = peekCachedSignedViewUrl(url, storagePath);
  const [result, setResult] = useState({ key, src: peeked, loading: !peeked, failed: false });
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let live = true;
    const cached = peekCachedSignedViewUrl(url, storagePath);
    setResult({ key, src: cached, loading: !cached, failed: false });
    void resolveReadableUrl(url, storagePath).then((src) => {
      if (live) setResult({ key, src, loading: false, failed: false });
    }).catch(() => {
      if (live) setResult({ key, src: cached || '', loading: false, failed: true });
    });
    return () => {
      live = false;
    };
  }, [url, storagePath, key, revision]);
  return {
    ...result,
    src: result.key === key ? result.src : peeked,
    loading: result.key !== key ? !peeked : result.loading,
    failed: result.key === key && result.failed,
    revision,
    refresh,
  };
};

export const useSignedUrl = (url?: string | null, storagePath?: string | null) =>
  useStorageUrl(url, storagePath).src;
