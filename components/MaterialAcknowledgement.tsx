import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ProjectFile, User, UserRole } from '../types';
import { supabase } from '../services/supabase';
import { recordClientMaterialEvent } from '../services/clientActivityService';

const acknowledgementEvents = new EventTarget();

export const MaterialAcknowledgement: React.FC<{ file: ProjectFile; user: User }> = ({ file, user }) => {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setSaved(false);
    const acknowledged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; versionId?: string | null }>).detail;
      if (detail.userId === user.id && detail.versionId === file.displayedVersionId) setSaved(true);
    };
    acknowledgementEvents.addEventListener('saved', acknowledged);
    if (user.role === UserRole.CLIENT && file.displayedVersionId) {
      void supabase.rpc('client_material_acknowledgement', { p_version_id: file.displayedVersionId })
        .then(({ data, error }) => { if (live && !error && data) setSaved(true); }, () => undefined);
    }
    return () => { live = false; acknowledgementEvents.removeEventListener('saved', acknowledged); };
  }, [file.displayedVersionId, user.id, user.role]);
  if (user.role !== UserRole.CLIENT || !file.displayedVersionId) return null;
  return <div className="rounded-lg border border-brand-200 bg-white p-3 text-brand-700">
    <button type="button" disabled={busy || saved} onClick={async () => {
      if (!window.confirm('Подтверждаю ознакомление с этой версией файла. Это не утверждение проекта.')) return;
      setBusy(true);
      try {
        if (await recordClientMaterialEvent(user, file, 'FILE_ACKNOWLEDGED')) {
          setSaved(true);
          acknowledgementEvents.dispatchEvent(new CustomEvent('saved', { detail: { userId: user.id, versionId: file.displayedVersionId } }));
        }
      } catch { toast.error('Не удалось сохранить подтверждение. Попробуйте ещё раз.'); }
      finally { setBusy(false); }
    }} className="min-h-11 text-sm font-medium disabled:opacity-60">
      {saved ? 'Ознакомление с этой версией подтверждено' : busy ? 'Сохраняем…' : 'Подтвердить ознакомление'}
    </button>
    <p className="text-xs leading-relaxed text-brand-500">Добровольная отметка для журнала проекта. Не заменяет утверждение или запрос изменений.</p>
  </div>;
};
