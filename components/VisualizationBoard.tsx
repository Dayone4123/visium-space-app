import React, { useEffect, useState } from 'react';
import { ChevronDown, FolderOpen, Plus, X, FileText, Image as ImageIcon, Check, AlertTriangle, Trash2 } from 'lucide-react';
import { ProjectFile, User, UserRole, FileStatus } from '../types';
import { FileCard } from './FileCard';
import { MaterialReviewCard } from './MaterialReviewCard';
import { FileUploader } from './FileUploader';
import { ROOM_TYPES } from '../data/defaultQuestionnaire';
import { ALBUM_COPY, AlbumKind, LAYOUT_ROOM_PRESETS, VIZ_DECISION_BADGE, VIZ_DECISION_LABELS } from '../constants';
import { FILE_DELETION_REQUEST_CONFIRM } from '../services/fileDeletionFlow';
import { getFileDeletionMode, isPendingDeletion } from '../services/orgPermissions';
import { logFileViewActivity } from '../services/activityLogService';
import { StorageImage } from './StorageImage';
import { resolveReadableUrl } from '../services/s3Service';
import { openSafeExternal } from '../services/safeUrl';
import { filePreviewPaths } from '../services/imageThumbnail';

interface VisualizationBoardProps {
  files: ProjectFile[];
  rooms: string[];
  activeRoom: string | null;
  currentUser: User;
  canUpload?: boolean;
  kind?: AlbumKind;
  onSelectRoom: (room: string | null) => void;
  onAddRoom: (name: string) => Promise<void> | void;
  onRemoveRoom: (name: string) => Promise<void> | void;
  onUpload: (files: File[]) => Promise<void>;
  onViewImages: (images: ProjectFile[], startIndex: number) => void;
  onViewPdf: (file: ProjectFile) => void;
  onStatusChange: (fileId: string, status: FileStatus, comment?: string) => void;
  onDelete?: (fileId: string) => void;
}

export const UNASSIGNED_ROOM = '__none__';

const UNASSIGNED = UNASSIGNED_ROOM;

const VizThumb: React.FC<{ file: ProjectFile; className?: string }> = ({ file, className }) => {
  const preview = filePreviewPaths(file);
  return (
    <StorageImage
      url={preview.url}
      storagePath={preview.storagePath}
      fallbackStoragePath={preview.fallbackStoragePath}
      alt={file.name}
      loading="lazy"
      className={className}
    />
  );
};

type DecisionFilter = 'all' | FileStatus;

const DECISION_FILTERS: { id: DecisionFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: FileStatus.APPROVED, label: VIZ_DECISION_LABELS.APPROVED },
  { id: FileStatus.PENDING, label: VIZ_DECISION_LABELS.PENDING },
  { id: FileStatus.REVISION, label: VIZ_DECISION_LABELS.REVISION },
  { id: FileStatus.REJECTED, label: VIZ_DECISION_LABELS.REJECTED },
];

const chip = (on: boolean) =>
  `px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
    on ? 'bg-brand-900 text-white' : 'bg-white text-brand-600 border border-subtle hover:border-brand-300'
  }`;

const decisionOf = (file: ProjectFile) => file.status || FileStatus.PENDING;

type MobileFilterOption = {
  id: string;
  label: string;
  selected: boolean;
  meta?: string;
  onSelect: () => void;
};

const mobilePill =
  'inline-flex max-w-full items-center gap-1 rounded-full border border-subtle bg-white px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-brand-600';

const MobileFilterSelect: React.FC<{
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  options: MobileFilterOption[];
}> = ({ label, value, open, onToggle, onClose, options }) => (
  <div className={`relative max-w-full ${open ? 'z-50' : ''}`}>
    <button
      type="button"
      aria-expanded={open}
      aria-haspopup="listbox"
      title={`${label}: ${value}`}
      onClick={onToggle}
      className={mobilePill}
    >
      <span className="truncate">{label}: {value}</span>
      <ChevronDown size={12} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && (
      <>
        <button type="button" aria-label="Закрыть список" className="fixed inset-0 z-40 cursor-default" onClick={onClose} />
        <div
          role="listbox"
          aria-label={label}
          className="absolute left-0 top-full z-50 mt-1 flex max-h-64 min-w-[9.5rem] w-max max-w-[16rem] flex-col overflow-y-auto rounded-lg border border-subtle bg-white py-1 shadow-lg"
        >
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="option"
              aria-selected={option.selected}
              title={option.label}
              onClick={() => {
                option.onSelect();
                onClose();
              }}
              className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${
                option.selected ? 'bg-brand-50 font-medium text-brand-900' : 'text-brand-700'
              }`}
            >
              <span className="truncate">{option.label}</span>
              {option.meta != null && (
                <span className="shrink-0 tabular-nums text-xs text-brand-400">{option.meta}</span>
              )}
            </button>
          ))}
        </div>
      </>
    )}
  </div>
);

export const VisualizationBoard: React.FC<VisualizationBoardProps> = ({
  files,
  rooms,
  activeRoom,
  currentUser,
  canUpload: canUploadOverride,
  onSelectRoom,
  onAddRoom,
  onRemoveRoom,
  onUpload,
  onViewImages,
  onViewPdf,
  onStatusChange,
  onDelete,
  kind = 'visualizations',
}) => {
  const copy = ALBUM_COPY[kind];
  const isLayout = kind === 'layouts';
  const showFilters = kind === 'visualizations' || kind === 'layouts' || kind === 'drawings';
  const requireRoom = kind === 'visualizations';
  const canUpload = canUploadOverride ?? (currentUser.role === UserRole.DESIGNER || currentUser.role === UserRole.ADMIN);
  const deletionMode = getFileDeletionMode(currentUser);
  const [adding, setAdding] = useState(false);
  const [newRoom, setNewRoom] = useState('');
  const [saving, setSaving] = useState(false);
  const [decisionFilter, setDecisionFilter] = useState<DecisionFilter>('all');
  const [mobileMenu, setMobileMenu] = useState<null | 'room' | 'decision'>(null);

  useEffect(() => {
    setDecisionFilter('all');
    setMobileMenu(null);
    setAdding(false);
    setNewRoom('');
  }, [kind]);

  useEffect(() => {
    if (!mobileMenu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenu(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileMenu]);

  const hasUnassigned = files.some((f) => !f.room);
  const roomChosen = Boolean(activeRoom && activeRoom !== UNASSIGNED);

  const inRoom = !showFilters
    ? files
    : activeRoom === UNASSIGNED
      ? files.filter((f) => !f.room)
      : activeRoom
        ? files.filter((f) => f.room === activeRoom)
        : files;

  const visible = decisionFilter === 'all'
    ? inRoom
    : inRoom.filter((f) => decisionOf(f) === decisionFilter);

  const images = visible.filter((f) => f.type === 'image');
  const pdfs = visible.filter((f) => f.type === 'pdf');
  const other = visible.filter((f) => f.type !== 'image' && f.type !== 'pdf');

  const decisionCount = (id: DecisionFilter) =>
    id === 'all' ? inRoom.length : inRoom.filter((f) => decisionOf(f) === id).length;

  const submitRoom = async () => {
    const name = newRoom.trim();
    if (!name || saving) return;
    setSaving(true);
    try {
      await onAddRoom(name);
      setNewRoom('');
      setAdding(false);
    } finally {
      setSaving(false);
    }
  };

  const presets = kind === 'layouts'
    ? [...LAYOUT_ROOM_PRESETS, ...ROOM_TYPES.filter((r) => r.key !== 'other').map((r) => r.label)]
    : ROOM_TYPES.filter((r) => r.key !== 'other').map((r) => r.label);

  return (
    <div>
      {showFilters && (
      <div className="space-y-3 mb-6">
        <div className="lg:hidden space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <MobileFilterSelect
              label={isLayout ? 'Группа' : 'Комната'}
              value={activeRoom === UNASSIGNED ? 'Без комнаты' : activeRoom || 'Все'}
              open={mobileMenu === 'room'}
              onToggle={() => setMobileMenu((current) => (current === 'room' ? null : 'room'))}
              onClose={() => setMobileMenu(null)}
              options={[
                { id: 'all', label: 'Все', selected: !activeRoom, onSelect: () => onSelectRoom(null) },
                ...rooms.map((room) => ({
                  id: room,
                  label: room,
                  selected: activeRoom === room,
                  onSelect: () => onSelectRoom(room),
                })),
                ...(hasUnassigned
                  ? [{
                    id: UNASSIGNED,
                    label: 'Без комнаты',
                    selected: activeRoom === UNASSIGNED,
                    onSelect: () => onSelectRoom(UNASSIGNED),
                  }]
                  : []),
              ]}
            />
            {canUpload && activeRoom && activeRoom !== UNASSIGNED && (
              <button
                type="button"
                title="Удалить комнату"
                onClick={() => onRemoveRoom(activeRoom)}
                className="p-1.5 text-brand-300 hover:text-red-600"
              >
                <X size={16} />
              </button>
            )}
            {canUpload && !adding && (
              <button
                type="button"
                onClick={() => { setMobileMenu(null); setAdding(true); }}
                className="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider border border-dashed border-brand-300 text-brand-500 hover:border-brand-900 hover:text-brand-900 flex items-center gap-1"
              >
                <Plus size={12} /> {isLayout ? 'Группа' : 'Комната'}
              </button>
            )}
          </div>
          <MobileFilterSelect
            label="Решение"
            value={DECISION_FILTERS.find((item) => item.id === decisionFilter)?.label || 'Все'}
            open={mobileMenu === 'decision'}
            onToggle={() => setMobileMenu((current) => (current === 'decision' ? null : 'decision'))}
            onClose={() => setMobileMenu(null)}
            options={DECISION_FILTERS.map((item) => ({
              id: String(item.id),
              label: item.label,
              meta: String(decisionCount(item.id)),
              selected: decisionFilter === item.id,
              onSelect: () => setDecisionFilter(item.id),
            }))}
          />
        </div>
        <div className="hidden lg:block">
          <p className="text-[10px] uppercase tracking-widest text-brand-400 font-bold mb-2">
            {isLayout ? 'Комнаты и варианты' : 'Комнаты'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectRoom(null)}
              className={chip(!activeRoom)}
            >
              Все
            </button>
            {rooms.map((room) => (
              <div key={room} className="flex items-center">
                <button
                  type="button"
                  onClick={() => onSelectRoom(room)}
                  className={chip(activeRoom === room)}
                >
                  {room}
                </button>
                {canUpload && activeRoom === room && (
                  <button
                    type="button"
                    title="Удалить комнату"
                    onClick={() => onRemoveRoom(room)}
                    className="ml-1 p-1 text-brand-300 hover:text-red-600"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
            {hasUnassigned && (
              <button
                type="button"
                onClick={() => onSelectRoom(UNASSIGNED)}
                className={chip(activeRoom === UNASSIGNED)}
              >
                Без комнаты
              </button>
            )}
            {canUpload && !adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider border border-dashed border-brand-300 text-brand-500 hover:border-brand-900 hover:text-brand-900 flex items-center gap-1"
              >
                <Plus size={12} /> {isLayout ? 'Группа' : 'Комната'}
              </button>
            )}
          </div>
          <p className="text-[10px] uppercase tracking-widest text-brand-400 font-bold mb-2 mt-3">Решение</p>
          <div className="flex flex-wrap items-center gap-2">
            {DECISION_FILTERS.map((item) => (
              <button
                key={String(item.id)}
                type="button"
                onClick={() => setDecisionFilter(item.id)}
                className={chip(decisionFilter === item.id)}
              >
                {item.label}
                <span className={`ml-1.5 tabular-nums ${decisionFilter === item.id ? 'text-white/70' : 'text-brand-400'}`}>
                  {decisionCount(item.id)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      )}

      {showFilters && canUpload && adding && (
        <div className="mb-6 p-4 bg-white border border-subtle rounded-sm">
          <p className="text-[10px] uppercase tracking-widest text-brand-400 font-bold mb-2">
            {isLayout ? 'Новая группа' : 'Новая комната'}
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            {presets.filter((p) => !rooms.includes(p)).slice(0, 8).map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => setNewRoom(label)}
                className={`text-xs px-2.5 py-1 border rounded-sm ${newRoom === label ? 'border-brand-900 text-brand-900' : 'border-brand-100 text-brand-500 hover:border-brand-300'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              autoFocus
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitRoom(); } }}
              placeholder={isLayout ? 'Вариант 1, кухня…' : 'Кухня, спальня…'}
              className="min-w-0 w-full sm:flex-1 p-2.5 border border-subtle rounded-sm text-sm outline-none focus:border-brand-900"
            />
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={submitRoom}
                disabled={saving || !newRoom.trim()}
                className="px-4 py-2 bg-brand-900 text-white text-xs font-bold uppercase tracking-widest rounded-sm disabled:opacity-40"
              >
                Добавить
              </button>
              <button type="button" onClick={() => { setAdding(false); setNewRoom(''); }} className="px-3 py-2 text-xs text-brand-400">
                Отмена
              </button>
            </div>
          </div>
        </div>
      )}

      {canUpload && (
        <div className="mb-8">
          <p className="text-sm text-brand-500 mb-3">
            {!showFilters
              ? copy.uploadFree
              : roomChosen
                ? copy.uploadInRoom(activeRoom as string)
                : requireRoom
                  ? copy.uploadNeedRoom
                  : copy.uploadFree}
          </p>
          <FileUploader
            onUpload={onUpload}
            disabled={showFilters && requireRoom && !roomChosen}
            accept="image/*,application/pdf"
            hint="JPEG, PNG или PDF, можно несколько сразу"
          />
        </div>
      )}

      {visible.length === 0 ? (
        <div className="text-center py-16 text-brand-400 bg-white/50 border border-subtle rounded-xl">
          <FolderOpen className="mx-auto mb-3 opacity-20 w-16 h-16 text-brand-300" />
          <p className="text-lg font-sans text-brand-500">
            {inRoom.length === 0
              ? (showFilters && activeRoom && activeRoom !== UNASSIGNED
                ? copy.emptyRoom(activeRoom)
                : copy.emptyAll)
              : copy.emptyDecision}
          </p>
          <p className="text-sm mt-1 text-brand-400">
            {canUpload ? copy.emptyHintUpload : copy.emptyHintWait}
          </p>
        </div>
      ) : (
        <div className="space-y-10">
          {(images.length > 0 || pdfs.length > 0) && (
            <section aria-label="Материалы">
              <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-medium text-brand-700">Материалы</h3><span className="text-xs text-brand-400">{images.length + pdfs.length}</span></div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                {visible.filter(file => file.type === 'image' || file.type === 'pdf').map(file => <MaterialReviewCard key={file.id} file={file} onOpen={() => file.type === 'pdf' ? onViewPdf(file) : onViewImages(images, Math.max(0, images.findIndex(item => item.id === file.id)))} onDelete={canUpload && onDelete && deletionMode !== 'hidden' ? () => onDelete(file.id) : undefined} />)}
              </div>
            </section>
          )}

          {other.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {other.map((file) => (
                <FileCard
                  key={file.id}
                  file={file}
                  userRole={currentUser.role || UserRole.CLIENT}
                  onStatusChange={onStatusChange}
                  onView={() => {
                    logFileViewActivity(file.projectId, currentUser.id, file);
                    void resolveReadableUrl(file.url, file.storagePath).then((src) => {
                      openSafeExternal(src || file.url);
                    });
                  }}
                  onDelete={onDelete}
                  currentUser={currentUser}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
