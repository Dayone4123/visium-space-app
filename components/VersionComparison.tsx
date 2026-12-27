import React, { useRef, useState } from 'react';
import { FileContentVersion, ProjectFile } from '../types';
import { isPendingDeletion } from '../services/orgPermissions';
import { useStorageUrl } from './useSignedUrl';

const Preview: React.FC<{ version: FileContentVersion }> = ({ version }) => {
  const { src, loading, failed, refresh } = useStorageUrl(version.url, version.storagePath);
  const [broken, setBroken] = useState(false);
  return <figure className="flex min-h-0 flex-col gap-2">
    <figcaption className="text-sm font-semibold">Версия {version.sequenceNo}</figcaption>
    {loading ? <span role="status">Загружаем…</span> : broken || failed || !src
      ? <button type="button" onClick={() => { setBroken(false); refresh(); }}>Ошибка загрузки. Повторить</button>
      : <img alt={version.name} src={src} onError={() => setBroken(true)} className="min-h-0 w-full flex-1 object-contain" />}
  </figure>;
};

export const VersionComparison: React.FC<{
  file: ProjectFile; selected: FileContentVersion; client: boolean; disabled: boolean;
}> = ({ file, selected, client, disabled }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState('');
  const allowed = (v: FileContentVersion) => v.fileId === file.id && !!v.id && v.type === 'image'
    && !!v.storagePath && ['SCREENED', 'FORMAT_VERIFIED'].includes(v.validationStatus)
    && (!client || (v.reviewState !== 'DRAFT' && !!v.clientVisibleAt));
  if (isPendingDeletion(file) || !allowed(selected)) return null;
  const older = (file.versions || []).filter(v => allowed(v) && v.id !== selected.id && v.sequenceNo < selected.sequenceNo)
    .sort((a, b) => b.sequenceNo - a.sequenceNo);
  const previous = older.find(v => v.id === choice) || older[0];
  if (!previous) return null;
  return <>
    <button type="button" disabled={disabled} onClick={() => { dialog.current?.showModal(); setOpen(true); }}
      className="w-full rounded-lg border border-brand-200 px-3 py-2 text-sm">Сравнить версии</button>
    <dialog data-vz-compare ref={dialog} onClose={() => setOpen(false)} aria-label="Сравнить версии"
      onKeyDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      className="m-auto h-[90dvh] w-[96vw] rounded-xl bg-white p-4 text-brand-900 backdrop:bg-black/70">
      {open && <div className="flex h-full flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label>Сравнить с <select className="rounded border p-2" value={previous.id} onChange={event => setChoice(event.target.value)}>
            {older.map(v => <option key={v.id} value={v.id}>версией {v.sequenceNo}</option>)}
          </select></label>
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-lg bg-brand-900 px-4 py-2 text-sm text-white">Закрыть</button>
        </div>
        <div className="grid min-h-0 flex-1 grid-rows-2 gap-3 sm:grid-cols-2 sm:grid-rows-1">
          <Preview key={previous.id} version={previous} />
          <Preview key={selected.id} version={selected} />
        </div>
        <p className="text-xs">Открыта версия {selected.sequenceNo}. Сравнение не меняет выбранную версию.</p>
      </div>}
    </dialog>
  </>;
};
