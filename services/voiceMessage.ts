export const VOICE_MESSAGE_TEXT = 'Голосовое сообщение';
export const MAX_VOICE_SECONDS = 300;
const MAX_STORED_TRANSCRIPT_CHARS = 8000;

/** Historical chat rows may still store a browser STT transcript in message.text. */
export const voiceTranscriptOf = (text?: string | null) => {
  const value = (text || '').trim();
  if (!value || value === VOICE_MESSAGE_TEXT) return '';
  return value.slice(0, MAX_STORED_TRANSCRIPT_CHARS);
};

const AUDIO_EXT_RE = /\.(webm|ogg|opus|m4a|mp3|wav|aac)(?:$|\?)/i;
const VOICE_NAME_RE = /(?:^|\/)voice[-_]/i;

export const isVoiceAttachment = (url?: string | null, fileName?: string | null) => {
  const name = (fileName || '').split(/[\\/]/).pop() || '';
  const fromUrl = (url || '').split('?')[0];
  return VOICE_NAME_RE.test(name) || VOICE_NAME_RE.test(fromUrl) || AUDIO_EXT_RE.test(name) || AUDIO_EXT_RE.test(fromUrl);
};

export const durationFromVoiceName = (src?: string | null) => {
  const match = (src || '').match(/voice[-_](\d+)s/i);
  return match ? Math.max(1, Number(match[1])) : 0;
};

export const formatVoiceClock = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
};

export const pickRecorderMime = () => {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
};

export const extensionForMime = (mime: string) => {
  const type = (mime || '').toLowerCase();
  if (type.includes('mp4') || type.includes('aac') || type.includes('m4a')) return 'm4a';
  if (type.includes('ogg') || type.includes('opus')) return 'ogg';
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  return 'webm';
};

export const voiceFileFromBlob = (blob: Blob, durationSec: number) => {
  const mime = blob.type || pickRecorderMime().split(';')[0] || 'audio/webm';
  const ext = extensionForMime(mime);
  const secs = Math.max(1, Math.round(durationSec));
  return new File([blob], `voice-${secs}s.${ext}`, { type: mime });
};

export const waveformFromSeed = (seed: string, count = 32) => {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash = Math.imul(hash ^ (i + 13), 16777619);
    bars.push(0.22 + ((hash >>> 0) % 78) / 100);
  }
  return bars;
};
