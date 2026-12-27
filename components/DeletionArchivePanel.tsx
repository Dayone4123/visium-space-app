import React from 'react';
import { DeletionArchive } from '../types';
import { TABS } from '../constants';
import { deletionSourceMissingNote } from '../services/userDeletionResume';

const tabName = (id?: string) => TABS.find((t) => t.id === id)?.label || id || 'Файлы';

export const DeletionArchivePanel: React.FC<{ archive: DeletionArchive }> = ({ archive }) => {
  const snap = archive.snapshot || {};
  const profile = (snap.profile || {}) as Record<string, unknown>;
  const projects = Array.isArray(snap.projects) ? snap.projects as Array<Record<string, unknown>> : [];
  const files = Array.isArray(snap.files) ? snap.files as Array<Record<string, unknown>> : [];
  const messages = Array.isArray(snap.messages) ? snap.messages as Array<Record<string, unknown>> : [];
  const questionnaires = Array.isArray(snap.questionnaires)
    ? snap.questionnaires as Array<Record<string, unknown>>
    : [];
  const missingNote = archive.status === 'COMPLETED' ? deletionSourceMissingNote(snap.source_missing_count) : null;

  return (
    <div className="mt-3 space-y-3 text-[12px] text-brand-700">
      <div className="grid sm:grid-cols-2 gap-2">
        <div className="vz-admin-note p-3">
          <p className="text-xs font-semibold text-brand-500 mb-1.5">Профиль</p>
          <p className="font-medium text-brand-900">{String(profile.name || profile.email || '—')}</p>
          <p className="text-brand-500 mt-0.5">{String(profile.email || '—')}</p>
          {profile.phone ? <p className="text-brand-500">{String(profile.phone)}</p> : null}
        </div>
        <div className="vz-admin-note p-3">
          <p className="text-xs font-semibold text-brand-500 mb-1.5">Состав архива</p>
          <p>Проектов: {projects.length}</p>
          <p>Файлов: {files.length}</p>
          <p>Сообщений: {messages.length}</p>
          <p>Анкет: {questionnaires.length}</p>
          <p>Скопировано объектов хранения: {String(snap.storageCopied ?? 0)}</p>
          {missingNote ? <p>{missingNote}</p> : null}
        </div>
      </div>

      {projects.length > 0 && (
        <div className="vz-admin-note p-3">
          <p className="text-xs font-semibold text-brand-500 mb-2">Проекты</p>
          <ul className="space-y-1.5">
            {projects.map((p) => (
              <li key={String(p.id)}>
                <span className="font-medium text-brand-900">{String(p.name || 'Без названия')}</span>
                {p.address ? <span className="text-brand-500"> · {String(p.address)}</span> : null}
                {p.area ? <span className="text-brand-400"> · {String(p.area)}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      {files.length > 0 && (
        <div className="vz-admin-note p-3">
          <p className="text-xs font-semibold text-brand-500 mb-2">Файлы</p>
          <ul className="space-y-1 max-h-48 overflow-y-auto">
            {files.map((f) => (
              <li key={String(f.id)} className="flex flex-wrap gap-x-2">
                <span className="font-medium">{String(f.name || 'файл')}</span>
                <span className="text-brand-400">{tabName(String(f.tab_id || ''))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {messages.length > 0 && (
        <div className="vz-admin-note p-3">
          <p className="text-xs font-semibold text-brand-500 mb-2">Переписка (фрагменты)</p>
          <ul className="space-y-2 max-h-48 overflow-y-auto">
            {messages.slice(0, 40).map((m) => (
              <li key={String(m.id)} className="text-brand-600">
                {String(m.text || (m.attachment_url ? 'вложение' : '—'))}
              </li>
            ))}
            {messages.length > 40 && (
              <li className="text-brand-400">Ещё {messages.length - 40} сообщений в JSON-снимке</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
