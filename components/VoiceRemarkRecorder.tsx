import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Send, Trash2, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatVoiceClock, MAX_VOICE_SECONDS, pickRecorderMime, voiceFileFromBlob } from '../services/voiceMessage';

export const VoiceRemarkRecorder: React.FC<{ disabled: boolean; onSave: (audio: File, seconds: number, requestId: string) => Promise<void>; onPendingChange?: (pending: boolean) => void }> = ({ disabled, onSave, onPendingChange }) => {
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState<{ file: File; seconds: number; requestId: string; url: string } | null>(null);
  const pendingCallback = useRef(onPendingChange);
  pendingCallback.current = onPendingChange;
  useEffect(() => { pendingCallback.current?.(starting || recording || sending || !!draft); }, [starting, recording, sending, draft]);
  useEffect(() => () => pendingCallback.current?.(false), []);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const live = useRef(true);
  const timer = useRef<ReturnType<typeof setInterval>>();
  const preview = useRef('');
  const stopTracks = () => { stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; clearInterval(timer.current); };
  useEffect(() => {
    live.current = true;
    const stopWhenHidden = () => { if (document.visibilityState === 'hidden' && recorder.current?.state === 'recording') recorder.current.stop(); };
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => { live.current = false; document.removeEventListener('visibilitychange', stopWhenHidden); if (recorder.current?.state === 'recording') recorder.current.stop(); stopTracks(); if (preview.current) URL.revokeObjectURL(preview.current); };
  }, []);
  const start = async () => {
    if (disabled || starting || recording || sending) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast.error('Запись недоступна в этом браузере. Напишите замечание текстом.'); return; }
    setStarting(true);
    try {
      const capture = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!live.current) { capture.getTracks().forEach(track => track.stop()); return; }
      stream.current = capture;
      const mimeType = pickRecorderMime();
      const rec = mimeType ? new MediaRecorder(capture, { mimeType, audioBitsPerSecond: 64000 }) : new MediaRecorder(capture);
      recorder.current = rec;
      const parts: Blob[] = [];
      const started = Date.now();
      rec.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      rec.onerror = () => { stopTracks(); if (live.current) { setRecording(false); toast.error('Запись прервалась. Попробуйте ещё раз.'); } };
      rec.onstop = () => {
        stopTracks();
        if (!live.current) return;
        setRecording(false);
        const duration = Math.min(MAX_VOICE_SECONDS, (Date.now() - started) / 1000);
        const blob = new Blob(parts, { type: (rec.mimeType || parts[0]?.type || 'audio/webm').split(';')[0] });
        if (blob.size < 400 || blob.size > 10 * 1024 * 1024) { toast.error('Не удалось сохранить запись. Запишите ещё раз.'); return; }
        const file = voiceFileFromBlob(blob, duration);
        preview.current = URL.createObjectURL(file);
        setDraft({ file, seconds: duration, requestId: crypto.randomUUID(), url: preview.current });
      };
      rec.start(1000); setSeconds(0); setRecording(true);
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000); setSeconds(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS && rec.state === 'recording') rec.stop();
      }, 250);
    } catch { stopTracks(); if (live.current) toast.error('Нет доступа к микрофону. Разрешите его в настройках браузера или напишите текстом.'); }
    finally { if (live.current) setStarting(false); }
  };
  const discard = () => { if (preview.current) URL.revokeObjectURL(preview.current); preview.current = ''; setDraft(null); };
  const send = async () => {
    if (!draft || disabled || sending) return;
    setSending(true);
    try { await onSave(draft.file, draft.seconds, draft.requestId); if (live.current) discard(); }
    catch { if (live.current) toast.error('Не удалось отправить голосовую правку. Запись сохранена здесь, попробуйте ещё раз.'); }
    finally { if (live.current) setSending(false); }
  };
  return <div className="mt-3 border-t border-brand-100 pt-3 text-xs text-brand-600">
    {draft ? <div className="space-y-2"><audio src={draft.url} controls preload="metadata" className="h-10 w-full" /><div className="flex items-center justify-between gap-2"><button type="button" onClick={discard} disabled={sending} className="min-h-11 p-2" aria-label="Удалить запись"><Trash2 size={16} /></button><button type="button" onClick={() => void send()} disabled={disabled || sending} className="flex min-h-11 items-center gap-2 rounded-lg bg-brand-900 px-3 text-white disabled:opacity-50">{sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}Отправить правку</button></div></div>
      : recording ? <button type="button" onClick={() => recorder.current?.stop()} className="flex min-h-11 items-center gap-2 rounded-lg border border-red-200 px-3 text-red-700"><Square size={14} />Остановить · {formatVoiceClock(seconds)}</button>
      : <button type="button" disabled={disabled || starting} onClick={() => void start()} className="flex min-h-11 items-center gap-2 rounded-lg border border-brand-200 px-3 disabled:opacity-50">{starting ? <Loader2 size={16} className="animate-spin" /> : <Mic size={16} />}Записать голосовую правку</button>}
    <p className="mt-1 text-[11px] text-brand-400">До 5 минут. Можно прослушать перед отправкой. Это замечание к выбранной версии.</p>
  </div>;
};
