import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Loader2, RotateCcw, Send, Upload, MessageSquare, Info } from 'lucide-react';
import toast from 'react-hot-toast';
import { FileComment, ProjectFile, User, UserRole, TabId } from '../types';
import { submitFileVersionForReview, uploadProjectFileVersion } from '../services/dataService';
import { changeFileRemarkStatus, createFileRemark, fetchFileRemarks, createVoiceFileRemark } from '../services/fileReviewService';
import { supabase } from '../services/supabase';
import { canEditProjectTab } from '../services/orgPermissions';
import { VoiceRemarkRecorder } from './VoiceRemarkRecorder';
import { VoiceRemark } from './VoiceRemark';
import { LayoutCommentImages, LayoutExampleDraft } from './LayoutCommentImages';
import { validateLayoutExamples, LAYOUT_EXAMPLE_LIMIT } from '../services/layoutExamples';
import { VersionComparison } from './VersionComparison';
import { materialReviewStatus } from '../services/materialReviewStatus';

interface Props {
  file: ProjectFile;
  currentUser: User;
  onRefresh: (versionId?: string) => Promise<void>;
  onSelectVersion: (versionId: string) => void;
  comments: FileComment[];
  loadingComments: boolean;
  draft: string;
  onDraftChange: (text: string) => void;
  onSendComment: (images?: File[], requestId?: string) => Promise<boolean>;
  sendingComment: boolean;
  canPostComment: boolean;
  composerRef?: React.RefObject<HTMLTextAreaElement>;
  onOpenRemarksChange?: (count: number) => void;
  onRemarkCountChange?: (count: number) => void;
  decisionComment?: string;
  revisionMode?: boolean;
  onSubmitRevision?: () => Promise<void>;
  onVoicePendingChange?: (pending: boolean) => void;
}

export const FileVersionReviewPanel: React.FC<Props> = ({ file, currentUser, onRefresh, onSelectVersion, comments, loadingComments, draft, onDraftChange, onSendComment, sendingComment, canPostComment, composerRef, onOpenRemarksChange, onRemarkCountChange, decisionComment, revisionMode = false, onSubmitRevision, onVoicePendingChange }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const exampleInput = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<File[]>([]);
  const requestId = useRef(crypto.randomUUID());
  const canAttach = currentUser.role === UserRole.DESIGNER && file.tabId === TabId.LAYOUTS && canEditProjectTab(currentUser, file.tabId);
  const pickImages = (picked: FileList | null) => {
    if (!picked || busy) return;
    const next = [...images, ...Array.from(picked)];
    try { validateLayoutExamples(next); setImages(next); requestId.current = crypto.randomUUID(); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Не удалось выбрать изображения'); }
    if (exampleInput.current) exampleInput.current.value = '';
  };
  const localComposer = useRef<HTMLTextAreaElement>(null);
  const composer = composerRef || localComposer;
  const currentFile = useRef(file.id);
  currentFile.current = file.id;
  const [remarks, setRemarks] = useState<Awaited<ReturnType<typeof fetchFileRemarks>>>([]);
  const [loadError, setLoadError] = useState(false);
  const [loadingRemarks, setLoadingRemarks] = useState(true);
  const [voicePending, setVoicePending] = useState(false);
  const [operation, setOperation] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState('');
  const isClient = currentUser.role === UserRole.CLIENT;
  const isDesigner = currentUser.role === UserRole.DESIGNER;
  const [asRemark, setAsRemark] = useState(isClient);
  const busy = operation !== null || sendingComment;
  const versionId = file.displayedVersionId || file.reviewVersionId || file.currentVersionId;
  const selected = file.versions?.find(version => version.id === versionId);
  const canRemark = isClient && selected?.id === file.reviewVersionId && selected?.reviewState === 'SUBMITTED';
  const versionRemarks = remarks.filter(remark => remark.fileVersionId === versionId);
  const previousOpen = remarks.filter(remark => remark.fileVersionId !== versionId && remark.status === 'OPEN');
  const openCount = versionRemarks.filter(remark => remark.status === 'OPEN').length;
  const status = materialReviewStatus(file);
  useEffect(() => { onOpenRemarksChange?.(openCount); }, [openCount, file.id, versionId, onOpenRemarksChange]);
  useEffect(() => { onRemarkCountChange?.(versionRemarks.length); }, [versionRemarks.length, file.id, versionId, onRemarkCountChange]);
  const voiceAvailable = canRemark && [TabId.VISUALIZATIONS, TabId.LAYOUTS].includes(file.tabId);
  const voiceChanged = (pending: boolean) => { setVoicePending(pending); onVoicePendingChange?.(pending); };

  const load = async () => {
    const id = file.id;
    try {
      const rows = await fetchFileRemarks(id);
      if (currentFile.current === id) { setRemarks(rows); setLoadError(false); }
    } catch { if (currentFile.current === id) setLoadError(true); }
    finally { if (currentFile.current === id) setLoadingRemarks(false); }
  };
  useEffect(() => {
    setRemarks([]); setUploadResult(''); setLoadError(false); setLoadingRemarks(true);
    void load();
    const channel = supabase.channel(`file-remarks-panel:${file.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'file_remarks', filter: `file_id=eq.${file.id}` }, () => void load()).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [file.id, file.versions?.length]);

  const pendingTranscription = versionRemarks.some(remark => ['PENDING', 'PROCESSING'].includes(remark.transcriptionStatus || ''));
  useEffect(() => {
    if (!pendingTranscription) return;
    const timer = window.setInterval(() => { if (document.visibilityState !== 'hidden') void load(); }, 4000);
    return () => clearInterval(timer);
  }, [pendingTranscription, file.id]);
  const saveVoice = async (audio: File, seconds: number, requestId: string) => {
    if (!canRemark || !versionId || busy) throw new Error('voice_not_allowed');
    setOperation('voice');
    try {
      await createVoiceFileRemark({ versionId, userId: currentUser.id, projectId: file.projectId, tabId: file.tabId }, audio, seconds, requestId);
      await load();
      toast.success('Голосовая правка отправлена');
    } finally { setOperation(null); }
  };

  const upload = async (picked?: File) => {
    if (!picked || !isDesigner || busy) return;
    setOperation('upload'); setUploadResult('');
    try {
      const version = await uploadProjectFileVersion(file, picked, currentUser);
      await onRefresh(version.id);
      setUploadResult('Черновик готов. Отправьте его на согласование.');
    } catch { setUploadResult('Не удалось загрузить версию. Повторите попытку.'); }
    finally { setOperation(null); if (inputRef.current) inputRef.current.value = ''; }
  };
  const submit = async () => {
    if (!selected || busy) return;
    setOperation('submit');
    try { await submitFileVersionForReview(selected.id); await onRefresh(selected.id); toast.success('Версия отправлена на согласование'); }
    catch { toast.error('Не удалось отправить версию'); }
    finally { setOperation(null); }
  };
  const send = async () => {
    if (!draft.trim() || busy) return;
    if (asRemark && canRemark) {
      setOperation('remark');
      try { await createFileRemark(versionId!, draft); onDraftChange(''); await load(); }
      catch { toast.error('Не удалось сохранить замечание'); }
      finally { setOperation(null); }
    } else if (canPostComment) {
      const saved = await onSendComment(canAttach && images.length ? images : undefined, requestId.current);
      if (saved) { setImages([]); requestId.current = crypto.randomUUID(); }
    }
  };
  const changeStatus = async (id: string, next: 'OPEN' | 'DONE') => {
    if (busy) return;
    setOperation(id);
    try { await changeFileRemarkStatus(id, next, next === 'DONE' ? file.currentVersionId : null); await load(); }
    catch { toast.error('Не удалось изменить состояние замечания'); }
    finally { setOperation(null); }
  };
  const reply = (body: string) => {
    setAsRemark(false);
    onDraftChange(`По замечанию «${body.slice(0, 300)}»: `);
    composer.current?.focus();
  };
  const entries = [
    ...versionRemarks.map(remark => ({ id: remark.id, date: remark.createdAt, remark, comment: null })),
    ...comments.map(comment => ({ id: comment.id, date: comment.createdAt, remark: null, comment })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  return <section className="space-y-3" aria-label="Согласование материала">
    {revisionMode && canRemark && <section aria-label="Запрос правок" className="space-y-3 rounded-2xl border border-brand-100 bg-white p-4">
      <div><h3 className="text-sm font-semibold text-brand-900">Что изменить?</h3><p className="mt-1 text-xs leading-relaxed text-brand-600">Оставьте пояснение текстом или голосом. Можно отправить запрос без комментария.</p></div>
      <label className="sr-only" htmlFor="vz-revision-text">Комментарий к правкам (необязательно)</label>
      <textarea id="vz-revision-text" ref={composer} value={draft} onChange={event => onDraftChange(event.target.value)} rows={3} maxLength={4000}
        placeholder="Например, изменить цвет стен…" className="min-h-[88px] w-full resize-y rounded-xl border border-brand-200 bg-white p-3 text-sm outline-none focus:border-brand-500" />
      {voiceAvailable && <VoiceRemarkRecorder key={file.id + ':' + versionId + ':revision'} disabled={busy} onSave={saveVoice} onPendingChange={voiceChanged} />}
      <button type="button" onClick={() => void onSubmitRevision?.()} disabled={busy || voicePending || !onSubmitRevision}
        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-brand-900 px-3 text-sm font-semibold text-white disabled:opacity-50">
        {sendingComment && <Loader2 size={16} className="animate-spin" />}Отправить на доработку
      </button>
      {voicePending && <p className="text-xs text-brand-600">Сначала отправьте или удалите голосовую запись.</p>}
    </section>}
    <section aria-label="Замечания и сообщения" className="rounded-2xl border border-brand-100 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-brand-900">Замечания и сообщения</h3><span className="text-xs text-brand-500">{openCount > 0 ? `Открыто: ${openCount}` : 'Нет открытых замечаний'}</span></div>
      {decisionComment && !versionRemarks.some(remark => remark.body.trim() === decisionComment.trim()) && <section aria-label="Комментарий к решению клиента" className="rounded-xl border border-brand-100 bg-brand-50 p-3">
        <h4 className="text-xs font-semibold text-brand-700">Комментарий к решению клиента</h4>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-brand-800">{decisionComment}</p>
      </section>}
      {loadError && <button type="button" onClick={() => void load()} className="text-xs text-red-700">Не удалось загрузить замечания. Повторить</button>}
      {(loadingComments || loadingRemarks) && <p className="text-xs text-brand-500">Загрузка сообщений…</p>}
      {entries.length === 0 && !decisionComment && !loadingComments && !loadingRemarks && !loadError && <p className="rounded-xl bg-brand-50 px-3 py-4 text-center text-sm text-brand-600">Комментариев не оставлено</p>}
      {entries.map(entry => <article key={entry.id} className="rounded-xl border border-brand-100 bg-brand-50 p-3">
        <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-brand-400"><span className="font-medium text-brand-700">{entry.remark ? (entry.remark.authorRole === UserRole.DESIGNER ? 'Замечание дизайнера' : 'Замечание клиента') : entry.comment?.authorId === currentUser.id ? 'Вы' : entry.comment?.author?.name || 'Участник'}</span><time dateTime={entry.date}>{new Date(entry.date).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time></div>
        <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-brand-800">{entry.remark?.audioPath ? <VoiceRemark remark={entry.remark} canTranscribe={isDesigner && canEditProjectTab(currentUser, file.tabId)} onRefresh={load} /> : entry.remark?.body || entry.comment?.body}</div>
        {entry.comment && <LayoutCommentImages paths={entry.comment.imagePaths} />}
        {entry.remark && <div className="mt-3 flex flex-wrap items-center gap-3 text-xs"><span className={entry.remark.status === 'DONE' ? 'text-emerald-700' : 'text-amber-700'}>{entry.remark.status === 'DONE' ? 'Выполнено' : 'Открыто'}</span>{isDesigner && <button type="button" disabled={busy} onClick={() => reply(entry.remark!.body)} className="font-medium text-brand-600">Ответить</button>}{isDesigner && entry.remark.status === 'OPEN' && <button type="button" disabled={busy} onClick={() => void changeStatus(entry.id,'DONE')} className="ml-auto flex items-center gap-1.5 rounded-lg border border-brand-200 px-2.5 py-2 font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-50">{operation === entry.id ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}Отметить выполненным</button>}{entry.remark.status === 'DONE' && selected?.reviewState === 'SUBMITTED' && selected.id === file.reviewVersionId && (isClient || isDesigner) && <button type="button" disabled={busy} onClick={() => void changeStatus(entry.id,'OPEN')} className="ml-auto flex items-center gap-1 text-brand-500"><RotateCcw size={13} />Открыть снова</button>}</div>}
      </article>)}
      {previousOpen.length > 0 && <details className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800"><summary className="cursor-pointer">В других версиях: {previousOpen.length} открытых замечаний</summary>{previousOpen.map(remark => <button key={remark.id} type="button" onClick={() => onSelectVersion(remark.fileVersionId)} className="mt-2 block w-full text-left underline">{remark.body.slice(0, 100)}</button>)}</details>}
    </section>
    {!revisionMode && (canPostComment || canRemark) && <form onSubmit={event => { event.preventDefault(); void send(); }} className="rounded-2xl border border-brand-100 bg-white p-4">
      <h3 className="mb-3 text-sm font-semibold text-brand-900">Написать сообщение</h3>
      {canRemark && <label className="mb-2 flex items-center gap-2 text-xs text-brand-600"><input type="checkbox" checked={asRemark} onChange={event => setAsRemark(event.target.checked)} />Требуется исправление</label>}
      <div className="flex items-end gap-2 rounded-xl border border-brand-200 bg-white p-2"><textarea ref={composer} data-release-draft="true" value={draft} onChange={event => onDraftChange(event.target.value)} maxLength={4000} rows={2} placeholder={canRemark && asRemark ? 'Что нужно исправить?' : 'Написать сообщение…'} className="max-h-28 min-w-0 flex-1 resize-y bg-transparent px-1 py-1 text-sm outline-none" /><button type="submit" disabled={busy || !draft.trim()} aria-label="Отправить сообщение" className="rounded-lg bg-brand-900 p-2 text-white disabled:opacity-30">{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}</button></div>
      {canAttach && <div className="mt-2">
        <input ref={exampleInput} type="file" multiple accept="image/jpeg,image/png,image/webp" className="hidden" onChange={event => pickImages(event.target.files)} />
        <button type="button" disabled={busy || images.length >= LAYOUT_EXAMPLE_LIMIT} onClick={() => exampleInput.current?.click()} className="min-h-11 rounded-lg border border-brand-200 px-3 text-xs disabled:opacity-40">+ Изображения-примеры</button>
        <p className="mt-1 text-[11px] text-brand-500">К этому сообщению · до 6 JPG, PNG или WebP, по 10 МБ</p>
        <LayoutExampleDraft images={images} disabled={busy} onRemove={index => { setImages(current => current.filter((_, i) => i !== index)); requestId.current = crypto.randomUUID(); }} />
      </div>}
      {voiceAvailable && <VoiceRemarkRecorder key={file.id + ':' + versionId} disabled={busy} onSave={saveVoice} onPendingChange={voiceChanged} />}
    </form>}
    <details className="rounded-2xl border border-brand-100 bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold text-brand-900">Версии и история <span className="ml-1 font-normal text-brand-500">· {selected?.sequenceNo || 1}</span></summary>
      <div className="mt-3 space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs text-brand-500"><span>Статус версии</span><span className={`rounded-md px-2 py-1 font-medium ${status.className}`}>{status.label}</span></div>
      {selected && <label className="relative block"><span className="sr-only">Версия материала</span><select value={selected.id} disabled={busy || voicePending || revisionMode} onChange={event => onSelectVersion(event.target.value)} className="w-full appearance-none rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 pr-8 text-sm">{[...(file.versions || [])].reverse().map(version => <option key={version.id} value={version.id}>{version.origin === 'MIGRATED_BASELINE' ? 'Базовая версия' : `Версия ${version.sequenceNo}`}{version.id === file.currentVersionId ? ' · последняя' : ''}</option>)}</select><ChevronDown size={14} className="pointer-events-none absolute right-3 top-3 text-brand-400" /></label>}
      {selected && (isClient || isDesigner) && <VersionComparison key={selected.id} file={file} selected={selected} client={isClient} disabled={busy || voicePending || revisionMode} />}
      {isDesigner && <div className="flex gap-2"><input ref={inputRef} type="file" className="hidden" onChange={event => void upload(event.target.files?.[0])} /><button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-brand-200 px-2 py-2 text-xs disabled:opacity-40">{operation === 'upload' ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}{operation === 'upload' ? 'Загрузка…' : 'Новая версия'}</button><button type="button" disabled={busy || !selected || selected.id !== file.currentVersionId || !['DRAFT','SUBMITTED'].includes(selected.reviewState)} onClick={() => void submit()} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand-900 px-2 py-2 text-xs text-white disabled:opacity-40">{operation === 'submit' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}{selected?.reviewState === 'SUBMITTED' ? 'Напомнить' : 'На согласование'}</button></div>}
      {uploadResult && <p role="status" className="text-xs text-brand-600">{uploadResult}</p>}
      <details className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs text-sky-900"><summary className="cursor-pointer rounded font-medium marker:text-sky-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-600"><Info size={14} aria-hidden="true" className="mr-1.5 inline-block align-text-bottom text-sky-600" />Как проходит согласование</summary><p className="pt-2 leading-relaxed">Клиент оставляет замечания, дизайнер отвечает и отмечает выполнение. Вопросы и ответы остаются в этой же ленте. Утвердить версию можно, когда её замечания выполнены.</p></details>
      </div>
    </details>

    {!canPostComment && !canRemark && <p className="px-1 text-xs text-brand-500">Это история выбранной версии. Новые замечания доступны после отправки на согласование.</p>}
  </section>;
};
