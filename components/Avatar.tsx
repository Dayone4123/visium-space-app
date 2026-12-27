import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  AVATAR_REFRESH_BEFORE_MS,
  avatarObjectPathFromStored,
  canViewAvatarObject,
  dropAvatarViewUrl,
  loadAvatarViewUrl,
} from '../services/avatar';
import { signAvatarObject } from '../services/avatarSigning';
import { SUPABASE_URL } from '../services/supabase';

export const AvatarViewerContext = createContext<{ userId: string; isAdmin: boolean } | null>(null);

export const AvatarViewerProvider: React.FC<{
  userId: string;
  isAdmin: boolean;
  children: React.ReactNode;
}> = ({ userId, isAdmin, children }) => (
  <AvatarViewerContext.Provider value={{ userId, isAdmin }}>{children}</AvatarViewerContext.Provider>
);

interface AvatarProps {
  url?: string | null;
  name?: string | null;
  ownerId?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  className?: string;
  onClick?: () => void;
}

export const Avatar: React.FC<AvatarProps> = ({ url, name, ownerId, size = 'md', className = '', onClick }) => {
  const viewer = useContext(AvatarViewerContext);
  const [src, setSrc] = useState('');
  const [broken, setBroken] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const attemptRef = useRef('');
  const failedRef = useRef(false);
  const timerRef = useRef(0);
  const preview = url?.trim().startsWith('blob:') ? url.trim() : '';
  const path = preview ? null : avatarObjectPathFromStored(url, SUPABASE_URL);
  const subjectId = ownerId || viewer?.userId || null;
  const allowed = path
    ? canViewAvatarObject(path, viewer?.userId, viewer?.isAdmin === true, subjectId)
    : false;

  useEffect(() => {
    setBroken(false);
    setPreviewFailed(false);
    setSrc('');
    if (!path || !allowed) return undefined;
    const previous = attemptRef.current;
    if (previous && previous !== path && viewer?.userId) dropAvatarViewUrl(viewer.userId, previous);
    attemptRef.current = path;
    let cancelled = false;
    failedRef.current = false;
    const run = async () => {
      if (cancelled || failedRef.current || attemptRef.current !== path) return;
      try {
        const signed = await loadAvatarViewUrl(path, signAvatarObject, viewer?.userId || '');
        if (cancelled || failedRef.current || attemptRef.current !== path) return;
        setSrc(signed.url);
        const delay = Math.max(0, signed.expiresAt - Date.now() - AVATAR_REFRESH_BEFORE_MS);
        timerRef.current = window.setTimeout(() => { void run(); }, delay);
      } catch {
        if (!cancelled && attemptRef.current === path) {
          failedRef.current = true;
          setBroken(true);
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
      window.clearTimeout(timerRef.current);
    };
  }, [path, allowed, preview, viewer?.userId]);

  const getInitials = (value?: string | null) => {
    if (!value) return 'U';
    return value.charAt(0).toUpperCase();
  };

  const sizeClasses = {
    sm: 'w-6 h-6 text-xs',
    md: 'w-8 h-8 text-sm',
    lg: 'w-10 h-10 text-base',
    xl: 'w-16 h-16 text-xl',
    '2xl': 'w-24 h-24 text-3xl'
  };

  const baseClasses = `rounded-full flex items-center justify-center font-serif flex-shrink-0 object-cover ${sizeClasses[size]} ${className}`;
  const imageSrc = (!previewFailed && preview) || (allowed && !broken ? src : '');

  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt={name || 'Avatar'}
        className={`${baseClasses} bg-gray-100`}
        onClick={onClick}
        onError={() => {
          if (preview) {
            setPreviewFailed(true);
            return;
          }
          failedRef.current = true;
          window.clearTimeout(timerRef.current);
          setBroken(true);
          setSrc('');
        }}
      />
    );
  }

  return (
    <div
      className={`${baseClasses} bg-brand-100 text-brand-800 border border-brand-200 select-none`}
      onClick={onClick}
    >
      {getInitials(name)}
    </div>
  );
};
