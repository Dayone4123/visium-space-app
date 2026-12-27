
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ChatMessage, UserRole, User } from '../types';
import { Send, Check, CheckCheck, Lock, Trash2, Paperclip, X, FileText, Image as ImageIcon, Loader2, Mic, Pencil } from 'lucide-react';
import { deleteMessage, deleteSupportMessage, updateMessageText, updateSupportMessageText, uploadChatAttachment } from '../services/dataService';
import {
  canAuthorEditMessage,
  clipChatText,
  formatEditCountdown,
  MAX_CHAT_CHARS,
  messageEditRemainingMs,
} from '../services/chatModeration';
import {
  formatVoiceClock,
  isVoiceAttachment,
  MAX_VOICE_SECONDS,
  pickRecorderMime,
  voiceFileFromBlob,
  VOICE_MESSAGE_TEXT,
  voiceTranscriptOf,
} from '../services/voiceMessage';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import { Avatar } from './Avatar';
import { toast } from 'react-hot-toast';
import { isDangerousUploadName, isOfficeFileName } from '../services/uploadMime';
import { safeHref } from '../services/safeUrl';
import { useSignedUrl } from './useSignedUrl';

const SignedChatAttachment: React.FC<{
  url: string;
  tone: 'own' | 'theirs';
  transcript?: string;
  scrollToBottom: () => void;
}> = ({ url, tone, transcript, scrollToBottom }) => {
  const src = useSignedUrl(url);
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return (
      <div className="mb-2 mt-1 text-xs text-red-500 bg-red-50 p-2 rounded border border-red-200">
        Заблокировано: небезопасная ссылка на файл
      </div>
    );
  }
  if (isVoiceAttachment(url) || isVoiceAttachment(src)) {
    return (
      <div className="mb-1 mt-0.5">
        <VoiceMessagePlayer src={src || url} tone={tone} transcript={transcript} />
      </div>
    );
  }
  const isImage = /\.(jpg|jpeg|png|gif|webp)$/i.test(url.split('?')[0]);
  const fileName = url.split('/').pop()?.split('?')[0] || 'Файл';
  if (isImage) {
    return (
      <div className="mb-2 mt-1">
        <a href={safeHref(src || url)} target="_blank" rel="noopener noreferrer" className="block">
          <img
            src={src || url}
            alt="Вложение"
            className="max-w-full max-h-60 rounded-md border border-brand-200 object-cover"
            onLoad={scrollToBottom}
          />
        </a>
      </div>
    );
  }
  return (
    <div className="mb-2 mt-1">
      <a
        href={safeHref(src || url)}
        download={fileName}
        rel="noopener noreferrer"
        className="flex items-center gap-2 p-3 bg-brand-50 border border-brand-200 rounded-md hover:bg-brand-100 transition-colors text-brand-700"
      >
        <div className="p-2 bg-white rounded-full border border-brand-200">
          <FileText size={16} className="text-brand-500" />
        </div>
        <span className="text-xs font-bold underline truncate max-w-[150px]">{fileName}</span>
      </a>
      {isOfficeFileName(fileName) && (
        <p className="mt-1 text-[10px] text-brand-500 leading-snug">
          Файл проверен на соответствие формату. Открывайте макросы только от доверенных лиц
        </p>
      )}
    </div>
  );
};

interface ChatProps {
  currentUser: User;
  messages: ChatMessage[];
  onSendMessage: (text: string, attachmentUrl?: string | null, attachmentName?: string) => void | Promise<void>;
  onDeleteMessage?: (messageId: string) => void | Promise<void>;
  projectId: string;
  customTitle?: string;
  hideHeader?: boolean;
  readOnly?: boolean;
  isVisible?: boolean; // New prop to trigger scroll when chat becomes visible
  hasOlderMessages?: boolean;
  loadingOlderMessages?: boolean;
  onLoadOlderMessages?: () => void | Promise<void>;
}

export const Chat: React.FC<ChatProps> = ({
  currentUser,
  messages,
  onSendMessage,
  onDeleteMessage,
  projectId,
  customTitle,
  hideHeader = false,
  readOnly = false,
  isVisible = true,
  hasOlderMessages = false,
  loadingOlderMessages = false,
  onLoadOlderMessages,
}) => {
  const [inputText, setInputText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array.from({ length: 24 }, () => 0.22));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [savingEdit, setSavingEdit] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sendOnStopRef = useRef(false);
  const stoppingRef = useRef(false);
  const lastLevelAtRef = useRef(0);
  const suppressAutoScrollRef = useRef(false);
  const lastTailIdRef = useRef<string | null>(null);
  const wasVisibleRef = useRef(false);

  const isAdmin = currentUser.role === UserRole.ADMIN;
  const isSupport = projectId.startsWith('support-');

  useEffect(() => {
    const tick = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  const isOwnMessage = (msg: ChatMessage) => {
    if (isSupport && isAdmin) return msg.senderId === 'admin' || msg.senderId === currentUser.id;
    return msg.senderId === currentUser.id;
  };

  const uniqueMessages = useMemo(() => {
    const seen = new Set();
    return messages.filter(m => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      if (!isSupport && !isAdmin && (m.sender?.role === UserRole.ADMIN || m.senderId === 'admin')) {
        return false;
      }
      return true;
    });
  }, [messages, isAdmin, isSupport]);

  const getHeaderTitle = () => {
    if (customTitle) return customTitle;
    if (currentUser.role === UserRole.CLIENT) return "Чат с дизайнером";
    if (currentUser.role === UserRole.DESIGNER) return "Чат с клиентом";
    return "История переписки";
  };

  const scrollToBottom = () => {
    if (suppressAutoScrollRef.current) return;
    // Timeout allows DOM to update (e.g. from display:none to block) before scrolling
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }, 100);
  };

  // Scroll for a new message at the bottom. Prepending older history must keep
  // the reader near the place where they pressed the history button.
  useEffect(() => {
    const tailId = uniqueMessages[uniqueMessages.length - 1]?.id || null;
    if (isVisible && (tailId !== lastTailIdRef.current || !wasVisibleRef.current)) {
      scrollToBottom();
    }
    lastTailIdRef.current = tailId;
    wasVisibleRef.current = isVisible;
  }, [uniqueMessages, isVisible]);

  const loadOlder = async () => {
    if (!onLoadOlderMessages || loadingOlderMessages) return;
    suppressAutoScrollRef.current = true;
    try {
      await onLoadOlderMessages();
    } finally {
      window.setTimeout(() => { suppressAutoScrollRef.current = false; }, 1200);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (isDangerousUploadName(file.name, file.type)) {
        toast.error('Этот тип файла нельзя загружать');
        e.target.value = '';
        return;
      }
      setSelectedFile(file);
    }
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const stopCapture = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    analyserRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  };

  const stopRecording = (sendIt: boolean) => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive' || stoppingRef.current) {
      if (!recorder || recorder.state === 'inactive') {
        stopCapture();
        setRecording(false);
      }
      return;
    }
    sendOnStopRef.current = sendIt;
    stoppingRef.current = true;
    recorder.onstop = () => {
      const mime = recorder.mimeType || chunksRef.current[0]?.type || 'audio/webm';
      const blob = new Blob(chunksRef.current, { type: mime.split(';')[0] });
      const duration = Math.max(1, (Date.now() - startedAtRef.current) / 1000);
      const shouldSend = sendOnStopRef.current;
      window.setTimeout(() => {
        stopCapture();
        setRecording(false);
        setRecordSeconds(0);
        mediaRecorderRef.current = null;
        stoppingRef.current = false;
        if (!shouldSend || blob.size < 400) {
          if (shouldSend && blob.size < 400) toast.error('Слишком коротко — удержите чуть дольше.');
          return;
        }
        void sendVoiceFile(voiceFileFromBlob(blob, duration));
      }, 280);
    };
    try {
      recorder.stop();
    } catch {
      stoppingRef.current = false;
      stopCapture();
      setRecording(false);
    }
  };

  const sendVoiceFile = async (file: File) => {
    setIsUploading(true);
    try {
      const attachmentUrl = await uploadChatAttachment(file, {
        userId: currentUser.id,
        projectId,
      });
      if (!attachmentUrl) {
        toast.error('Не удалось отправить голосовое.');
        return;
      }
      await onSendMessage(VOICE_MESSAGE_TEXT, attachmentUrl, file.name);
    } catch (err) {
      console.error(err);
      toast.error('Не удалось отправить голосовое.');
    } finally {
      setIsUploading(false);
    }
  };

  const tickLevels = () => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.min(1, Math.sqrt(sum / data.length) * 3.2);
    const now = performance.now();
    if (now - lastLevelAtRef.current > 80) {
      lastLevelAtRef.current = now;
      setLevels((prev) => [...prev.slice(1), 0.18 + rms * 0.82]);
    }
    rafRef.current = window.requestAnimationFrame(tickLevels);
  };

  const startRecording = async () => {
    if (recording || isUploading || readOnly) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Браузер не умеет записывать голос. Откройте кабинет в Chrome или Safari.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickRecorderMime();
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      mediaRecorderRef.current = recorder;
      startedAtRef.current = Date.now();
      stoppingRef.current = false;
      sendOnStopRef.current = false;
      setLevels(Array.from({ length: 24 }, () => 0.22));
      setRecordSeconds(0);
      setRecording(true);
      try {
        recorder.start(120);
      } catch {
        recorder.start();
      }

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;
      tickLevels();

      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS && mediaRecorderRef.current?.state === 'recording') {
          stopRecording(true);
        }
      }, 200);
    } catch (err) {
      console.error(err);
      stopCapture();
      setRecording(false);
      toast.error('Нужен доступ к микрофону.');
    }
  };

  useEffect(() => () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    stopCapture();
  }, []);

  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') stopRecording(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [recording]);

  const handleSubmit = async (e: React.FormEvent | React.KeyboardEvent) => {
    e.preventDefault();
    if ((!inputText.trim() && !selectedFile) || isUploading) return;

    let attachmentUrl = null;
    const attachmentName = selectedFile?.name;
    const hadFile = Boolean(selectedFile);

    try {
      if (selectedFile) {
        setIsUploading(true);
        try {
          attachmentUrl = await uploadChatAttachment(selectedFile, {
            userId: currentUser.id,
            projectId,
          });
          if (!attachmentUrl) {
            toast.error("Не удалось загрузить файл. Проверьте подключение и повторите отправку или выберите другой файл.");
            return;
          }
        } catch (err) {
          console.error("File upload error", err);
          const msg = err instanceof Error ? err.message : '';
          toast.error(/антивирус/i.test(msg) ? msg : 'Не удалось загрузить файл. Повторите отправку или выберите другой файл.');
          return;
        }
      }

      if (hadFile) setIsUploading(true);
      await onSendMessage(clipChatText(inputText), attachmentUrl, attachmentName);
      setInputText('');
      handleClearFile();
    } catch {
      toast.error('Не удалось отправить сообщение.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async (msgId: string) => {
    if (msgId.startsWith('temp-')) return;
    if (!window.confirm('Удалить это сообщение?')) return;
    try {
      if (isSupport) await deleteSupportMessage(msgId);
      else await deleteMessage(msgId);
      await onDeleteMessage?.(msgId);
    } catch (e) {
      console.error(e);
      const msg = e instanceof Error ? e.message : 'Не удалось удалить сообщение';
      toast.error(msg);
    }
  };

  const startEdit = (msg: ChatMessage) => {
    if (msg.id.startsWith('temp-')) return;
    setEditingId(msg.id);
    setEditText(msg.text === VOICE_MESSAGE_TEXT ? '' : msg.text);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditText('');
  };

  const saveEdit = async (msgId: string) => {
    const next = clipChatText(editText.trim());
    if (!next) {
      toast.error('Сообщение не может быть пустым');
      return;
    }
    setSavingEdit(true);
    try {
      if (isSupport) await updateSupportMessageText(msgId, next);
      else await updateMessageText(msgId, next);
      cancelEdit();
    } catch (e) {
      console.error(e);
      const msg = e instanceof Error ? e.message : 'Не удалось изменить сообщение';
      toast.error(msg);
    } finally {
      setSavingEdit(false);
    }
  };

  const formatTime = (timestamp: string) => {
    try {
      const date = new Date(timestamp);
      const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      const day = date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
      return `${time} ${day}`;
    } catch (e) {
      return '';
    }
  };

  const renderAttachment = (url: string, tone: 'own' | 'theirs' = 'theirs', transcript?: string) => {
    return <SignedChatAttachment url={url} tone={tone} transcript={transcript} scrollToBottom={scrollToBottom} />;
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#f0f2f5] rounded-sm border border-brand-100 shadow-sm overflow-hidden font-sans">
      {/* Header */}
      {(!hideHeader || readOnly) && <div className="px-6 py-3 bg-white border-b border-brand-100 flex items-center justify-between flex-shrink-0 shadow-sm z-10">
        <div className="flex flex-col">
          <h3 className="font-serif font-bold text-brand-800 text-sm md:text-base">{getHeaderTitle()}</h3>
          <span className="text-[10px] text-green-600 font-bold uppercase tracking-widest flex items-center gap-1">
            <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></div> Online
          </span>
        </div>
        {readOnly && (
          <span className="flex items-center text-[9px] text-brand-500 uppercase tracking-widest bg-brand-50 border border-brand-200 px-2 py-1 rounded">
            <Lock size={10} className="mr-1.5" /> Только чтение
          </span>
        )}
      </div>}

      {/* Messages Area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-[#efece9] custom-scrollbar relative">
        {/* Decorative Background Pattern */}
        <div className="absolute inset-0 opacity-[0.03] pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(#473f3b 1px, transparent 1px)', backgroundSize: '20px 20px' }}>
        </div>

        {hasOlderMessages && onLoadOlderMessages ? (
          <div className="relative z-10 flex justify-center pb-1">
            <button
              type="button"
              onClick={() => void loadOlder()}
              disabled={loadingOlderMessages}
              className="rounded-full border border-brand-200 bg-white/90 px-4 py-2 text-xs font-semibold text-brand-600 shadow-sm hover:bg-white disabled:cursor-wait disabled:opacity-60"
            >
              {loadingOlderMessages ? 'Загружаю…' : 'Показать более ранние сообщения'}
            </button>
          </div>
        ) : null}

        {uniqueMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-brand-400 opacity-60">
            <div className="bg-white/50 p-4 rounded-full mb-3">
              <Lock size={24} />
            </div>
            <span className="text-xs font-medium text-center max-w-[200px]">
              История сообщений пуста.
            </span>
          </div>
        ) : (
          uniqueMessages.map((msg, index) => {
            let isRightSide = false;

            // Logic to determine sides
            if (isSupport && isAdmin) {
              isRightSide = (msg.senderId === 'admin' || msg.senderId === currentUser.id);
            } else if (isAdmin && !isSupport) {
              // Admin observing: Designer on Right, Client on Left
              const senderRole = msg.sender?.role;
              isRightSide = (senderRole === UserRole.DESIGNER || msg.senderId === currentUser.id);
            } else {
              // Standard Chat
              isRightSide = (msg.senderId === currentUser.id);
            }

            const senderName = isRightSide ? 'Вы' : (msg.sender?.name || 'Собеседник');
            const isVoice = isVoiceAttachment(msg.attachmentUrl, msg.text) || msg.text === VOICE_MESSAGE_TEXT;
            const own = isOwnMessage(msg);
            const inWindow = canAuthorEditMessage(msg.timestamp, nowTs);
            const remaining = messageEditRemainingMs(msg.timestamp, nowTs);
            const canEdit = !readOnly && own && inWindow && !msg.id.startsWith('temp-');
            const canDelete = !msg.id.startsWith('temp-') && (isAdmin || (!readOnly && own && inWindow));
            const isEditing = editingId === msg.id;

            return (
              <div
                key={msg.id}
                className={`flex w-full ${isRightSide ? 'justify-end' : 'justify-start'} group relative z-10`}
              >
                {/* Left Side Avatar */}
                {!isRightSide && (
                  <div className="flex-shrink-0 mr-3 mt-5">
                    <Avatar url={msg.sender?.avatarUrl} name={msg.sender?.name} ownerId={msg.senderId} size="sm" />
                  </div>
                )}

                <div className={`flex flex-col ${isRightSide ? 'items-end' : 'items-start'} max-w-[85%] md:max-w-[70%]`}>

                  {/* 1. Name Above Box */}
                  <span className="text-[10px] font-bold text-brand-500 mb-1 px-1">
                    {senderName}
                  </span>

                  {/* 2. Message Bubble (Text + Attachment) */}
                  <div
                    className={`
                        text-sm shadow-sm relative group-hover:shadow-md transition-shadow
                        ${isVoice && !isEditing ? 'px-3 py-2.5' : 'px-4 py-2'}
                        ${isRightSide
                        ? 'bg-brand-400 text-white rounded-2xl rounded-tr-sm'
                        : 'bg-white text-brand-800 rounded-2xl rounded-tl-sm border border-brand-100'}
                        ${msg.id.startsWith('temp-') ? 'opacity-70' : ''}
                      `}
                  >
                    {msg.attachmentUrl && renderAttachment(msg.attachmentUrl, isRightSide ? 'own' : 'theirs', voiceTranscriptOf(msg.text))}

                    {isEditing ? (
                      <div className="min-w-[180px]">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value.slice(0, MAX_CHAT_CHARS))}
                          maxLength={MAX_CHAT_CHARS}
                          rows={3}
                          className={`w-full text-sm rounded-md p-2 outline-none resize-none ${
                            isRightSide
                              ? 'bg-white/15 text-white placeholder-white/60'
                              : 'bg-brand-50 text-brand-800'
                          }`}
                          autoFocus
                        />
                        <div className="flex items-center gap-2 mt-1.5">
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => saveEdit(msg.id)}
                            className={`text-[10px] font-bold uppercase tracking-wider ${isRightSide ? 'text-white' : 'text-brand-700'}`}
                          >
                            {savingEdit ? '…' : 'Сохранить'}
                          </button>
                          <button
                            type="button"
                            onClick={cancelEdit}
                            className={`text-[10px] uppercase tracking-wider ${isRightSide ? 'text-white/70' : 'text-brand-400'}`}
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : (
                      !isVoice && msg.text && (
                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                          {msg.text}
                        </p>
                      )
                    )}
                  </div>

                  {/* 3. Date/Time & Status Below Box */}
                  <div className="vz-chat-message-meta flex flex-wrap items-center gap-1.5 mt-1 px-1">
                    <span className="text-[9px] text-brand-400 font-medium">
                      {formatTime(msg.timestamp)}
                      {msg.editedAt ? ' · изменено' : ''}
                    </span>

                    {isRightSide && !msg.id.startsWith('temp-') && (
                      <span className={msg.isRead ? 'text-blue-500' : 'text-brand-300'}>
                        {msg.isRead ? <CheckCheck size={12} /> : <Check size={12} />}
                      </span>
                    )}

                    {canEdit && remaining > 0 && (
                      <span className="text-[9px] text-brand-400 font-medium" title="Можно изменить или удалить">
                        ещё {formatEditCountdown(remaining)}
                      </span>
                    )}

                    {canEdit && (
                      <button
                        onClick={() => startEdit(msg)}
                        className="vz-chat-message-action opacity-80 md:opacity-0 group-hover:opacity-100 transition-opacity text-brand-300 hover:text-brand-600 ml-0.5"
                        aria-label="Изменить сообщение" title="Изменить"
                      >
                        <Pencil size={14} />
                      </button>
                    )}

                    {canDelete && (
                      <button
                        onClick={() => handleDelete(msg.id)}
                        className="vz-chat-message-action opacity-80 md:opacity-0 group-hover:opacity-100 transition-opacity text-brand-300 hover:text-red-500 ml-0.5"
                        aria-label="Удалить сообщение" title="Удалить"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} className="h-1" />
      </div>

      {/* Input Area */}
      {!readOnly && (
        <div className="bg-white border-t border-brand-100 flex-shrink-0 relative z-20 flex flex-col">
          {/* File Preview */}
          {selectedFile && !recording && (
            <div className="px-4 pt-3 flex items-center animate-fade-in">
              <div className="bg-brand-50 border border-brand-200 text-brand-700 px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-2 shadow-sm">
                {selectedFile.type.startsWith('image/') ? <ImageIcon size={14} /> : <FileText size={14} />}
                <span className="max-w-[150px] truncate">{selectedFile.name}</span>
                <button onClick={handleClearFile} className="hover:text-red-500 transition-colors bg-white rounded-full p-0.5 ml-1">
                  <X size={12} />
                </button>
              </div>
            </div>
          )}

          {recording ? (
            <div className="p-3 vz-chat-composer">
              <div className="flex items-center gap-2 max-w-5xl mx-auto w-full">
                <button
                  type="button"
                  onClick={() => stopRecording(false)}
                  className="p-2.5 text-brand-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors duration-150 active:scale-[0.97]"
                  title="Отменить"
                >
                  <X size={20} />
                </button>
                <div className="flex-1 bg-[#f0f2f5] rounded-2xl px-4 py-2 flex items-center gap-3 min-w-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
                  <div className="flex items-end gap-[3px] h-6 flex-1 min-w-0">
                    {levels.map((level, i) => (
                      <span
                        key={i}
                        className="flex-1 rounded-full bg-red-400 min-w-[3px] transition-[height] duration-100"
                        style={{ height: `${Math.round(level * 100)}%` }}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-medium tabular-nums text-brand-700 shrink-0">
                    {formatVoiceClock(recordSeconds)}
                    <span className="text-brand-400"> / {formatVoiceClock(MAX_VOICE_SECONDS)}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => stopRecording(true)}
                  className="p-3 bg-brand-800 text-white rounded-full hover:bg-brand-900 transition-colors duration-150 shadow-md active:scale-[0.97] flex-shrink-0"
                  title="Отправить"
                >
                  <Send size={18} className="translate-x-0.5 translate-y-0.5" />
                </button>
              </div>
            </div>
          ) : (
          <form onSubmit={handleSubmit} className="p-3 vz-chat-composer">
            <div className="flex items-end gap-2 max-w-5xl mx-auto w-full">
              {/* Attachment Button */}
              <div className="relative">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileSelect}
                  className="hidden"
                  disabled={isUploading}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="p-2.5 text-brand-400 hover:text-brand-600 hover:bg-brand-100 rounded-full transition-all active:scale-[0.97]"
                  title="Прикрепить файл"
                >
                  <Paperclip size={20} />
                </button>
              </div>

              <div className="flex-1 bg-[#f0f2f5] rounded-2xl flex items-center px-4 py-2 border border-transparent focus-within:border-brand-300 focus-within:bg-white transition-all">
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value.slice(0, MAX_CHAT_CHARS))}
                  onKeyDown={handleKeyDown}
                  placeholder="Напишите сообщение..."
                  maxLength={MAX_CHAT_CHARS}
                  className="flex-1 bg-transparent outline-none text-sm text-brand-800 placeholder-gray-400 max-h-32 py-1.5"
                  autoComplete="off"
                  disabled={isUploading}
                />
              </div>
              {inputText.trim() || selectedFile ? (
              <button
                type="submit"
                disabled={isUploading}
                className="p-3 bg-brand-800 text-white rounded-full hover:bg-brand-900 transition-all shadow-md active:scale-[0.97] disabled:opacity-50 disabled:scale-100 flex-shrink-0"
              >
                {isUploading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} className="translate-x-0.5 translate-y-0.5" />}
              </button>
              ) : (
              <button
                type="button"
                onClick={startRecording}
                disabled={isUploading}
                className="p-3 bg-brand-800 text-white rounded-full hover:bg-brand-900 transition-colors duration-150 shadow-md active:scale-[0.97] disabled:opacity-50 flex-shrink-0"
                title="Голосовое сообщение"
              >
                {isUploading ? <Loader2 size={18} className="animate-spin" /> : <Mic size={18} />}
              </button>
              )}
            </div>
          </form>
          )}
        </div>
      )}
    </div>
  );
};
