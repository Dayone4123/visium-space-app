import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FileRemark } from '../types';
import { useStorageUrl } from './useSignedUrl';
import { getPublicUrl } from '../services/s3Service';
import { requestVoiceRemarkTranscription } from '../services/fileReviewService';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';

export const VoiceRemark: React.FC<{ remark: FileRemark; canTranscribe: boolean; onRefresh: () => Promise<void> }> = ({ remark, canTranscribe, onRefresh }) => {
  const audio = useStorageUrl(getPublicUrl('project-files', remark.audioPath || ''), remark.audioPath);
  const [requesting, setRequesting] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  useEffect(() => setPlaybackFailed(false), [audio.src]);
  const queued = remark.transcriptionStatus === 'PENDING' || remark.transcriptionStatus === 'PROCESSING';
  const transcribe = async () => {
    if (requesting || queued) return;
    setRequesting(true);
    try { await requestVoiceRemarkTranscription(remark.id); await onRefresh(); }
    catch { toast.error('Не удалось запустить расшифровку. Проверьте доступ или повторите позже.'); }
    finally { setRequesting(false); }
  };
  return <div className="mt-2 space-y-2">
    {audio.src ? <VoiceMessagePlayer src={audio.src} transcript={remark.transcript || ''} expandTranscript onSourceError={() => setPlaybackFailed(true)} /> : <button type="button" onClick={audio.refresh} className="text-xs underline">{audio.loading ? 'Загрузка аудио…' : 'Повторить загрузку аудио'}</button>}
    {playbackFailed && <button type="button" onClick={audio.refresh} className="min-h-11 text-xs underline">Обновить доступ к аудио</button>}
    {canTranscribe && !remark.transcript && <button type="button" disabled={requesting || queued} onClick={() => void transcribe()} className="min-h-11 rounded-lg border border-brand-200 px-3 text-xs disabled:opacity-50">{remark.transcriptionStatus === 'PENDING' ? 'В очереди на расшифровку…' : requesting || queued ? 'Расшифровываем…' : remark.transcriptionStatus === 'FAILED' ? 'Повторить расшифровку' : 'Расшифровать'}</button>}
    {remark.transcriptionStatus === 'FAILED' && <p className="text-xs text-amber-700">Расшифровка не получилась. Аудио можно прослушать.</p>}
    {remark.transcript && <p className="text-[11px] text-brand-400">Автоматический текст может содержать ошибки. Сверяйте важные детали с записью.</p>}
  </div>;
};
