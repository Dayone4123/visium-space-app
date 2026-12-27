import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import {
  clearUploadProgress,
  dismissUploadProgress,
  getUploadProgress,
  subscribeUploadProgress,
} from '../services/uploadProgressStore';

const STROKE = '#2EE66A';
const TRACK = '#E8E3DD';

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} КБ`;
  const mb = kb / 1024;
  return `${mb.toLocaleString('ru-RU', {
    minimumFractionDigits: mb < 10 ? 1 : 0,
    maximumFractionDigits: 1,
  })} МБ`;
};

const filesWord = (n: number) => {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return 'файл';
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return 'файла';
  return 'файлов';
};

const ProgressRing: React.FC<{ percent: number; done: boolean }> = ({ percent, done }) => {
  const size = 31;
  const stroke = 2.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = (done ? 100 : Math.min(100, Math.max(0, percent))) / 100;
  return (
    <span className="relative inline-flex h-[31px] w-[31px] shrink-0 items-center justify-center" aria-hidden>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={TRACK} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={STROKE}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          className="transition-[stroke-dashoffset] duration-200 ease-out"
        />
      </svg>
      {done && (
        <svg width="10" height="10" viewBox="0 0 14 14" className="absolute">
          <path
            d="M2.5 7.2 L5.4 10 L11.5 3.6"
            fill="none"
            stroke={STROKE}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
};

export const UploadProgressWidget: React.FC = () => {
  const snapshot = useSyncExternalStore(subscribeUploadProgress, getUploadProgress, getUploadProgress);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);

  const items = snapshot.items;
  const finished = items.length > 0 && items.every((item) => item.status === 'done' || item.status === 'error');
  const loaded = items.reduce((sum, item) => sum + item.loaded, 0);
  const total = items.reduce((sum, item) => sum + Math.max(item.size, 1), 0);
  const uploadingIndex = items.findIndex((item) => item.status === 'uploading' || item.status === 'queued');
  const current = uploadingIndex >= 0 ? uploadingIndex + 1 : items.length;
  const percent = total > 0 ? Math.round((loaded / total) * 100) : 0;
  const expanded = hovered || pinned;

  useEffect(() => {
    if (!finished || snapshot.dismissed || items.length === 0) return;
    const timer = window.setTimeout(() => clearUploadProgress(), 2800);
    return () => window.clearTimeout(timer);
  }, [finished, snapshot.dismissed, items.length]);

  useEffect(() => {
    if (!items.length) {
      setHovered(false);
      setPinned(false);
    }
  }, [items.length]);

  const summary = useMemo(() => {
    if (!items.length) return '';
    if (finished) {
      const failed = items.filter((item) => item.status === 'error').length;
      if (failed) return `Готово, с ошибкой: ${failed}`;
      return items.length === 1 ? 'Файл загружен' : `Загружено ${items.length} ${filesWord(items.length)}`;
    }
    if (items.length === 1) return 'Загрузка файла';
    return `${current} из ${items.length} файлов`;
  }, [current, finished, items]);

  if (!items.length || snapshot.dismissed) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-[900] w-[min(20.5rem,calc(100vw-1.75rem))]"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative">
        <div
          className={`absolute bottom-full right-0 left-0 mb-2 overflow-hidden rounded-sm border border-brand-100 bg-white shadow-[0_12px_32px_rgba(14,12,10,0.12)] transition-[opacity,transform] duration-200 ease-out ${
            expanded ? 'opacity-100 translate-y-0' : 'pointer-events-none translate-y-1 opacity-0'
          }`}
          aria-hidden={!expanded}
        >
          <ul className="max-h-48 overflow-y-auto py-1.5">
            {items.map((item) => {
              const filePercent = item.size > 0 ? Math.round((item.loaded / item.size) * 100) : 0;
              return (
                <li key={item.id} className="px-3 py-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-[12px] text-brand-800">{item.name}</span>
                    <span className="shrink-0 text-[10px] uppercase tracking-wider text-brand-400">
                      {item.status === 'error' ? 'ошибка' : item.status === 'done' ? 'готово' : `${filePercent}%`}
                    </span>
                  </div>
                  <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-brand-100">
                    <div
                      className="h-full rounded-full bg-[#2EE66A] transition-[width] duration-200 ease-out"
                      style={{ width: `${item.status === 'error' ? 100 : filePercent}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div
          role="status"
          aria-live="polite"
          onClick={() => setPinned((open) => !open)}
          className="flex cursor-default items-center gap-3 rounded-sm border border-brand-100 bg-white/95 px-3 py-2.5 shadow-[0_12px_32px_rgba(14,12,10,0.12)] backdrop-blur-sm"
        >
          <ProgressRing percent={finished ? 100 : percent} done={finished && items.every((item) => item.status === 'done')} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-brand-800">{summary}</p>
            <p className="mt-0.5 text-[11px] text-brand-400">
              {formatBytes(Math.min(loaded, total))} из {formatBytes(total)}
            </p>
          </div>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              dismissUploadProgress();
              if (finished) clearUploadProgress();
            }}
            className="shrink-0 p-1 text-brand-300 transition-colors hover:text-brand-800"
            aria-label="Скрыть загрузку"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
