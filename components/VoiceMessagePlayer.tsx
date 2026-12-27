import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Pause, Play } from 'lucide-react';
import { durationFromVoiceName, formatVoiceClock, waveformFromSeed } from '../services/voiceMessage';

interface VoiceMessagePlayerProps {
  src: string;
  tone?: 'own' | 'theirs';
  transcript?: string;
  onSourceError?: () => void;
  expandTranscript?: boolean;
}

let activeAudio: HTMLAudioElement | null = null;
const stopActive = (except?: HTMLAudioElement) => {
  if (activeAudio && activeAudio !== except) {
    activeAudio.pause();
    activeAudio = null;
  }
};

export const VoiceMessagePlayer: React.FC<VoiceMessagePlayerProps> = ({ src, tone = 'theirs', transcript, onSourceError, expandTranscript }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(() => durationFromVoiceName(src));
  const [rate, setRate] = useState(1);
  const [open, setOpen] = useState(false);
  const bars = useMemo(() => waveformFromSeed(src), [src]);
  const own = tone === 'own';
  const text = (transcript || '').trim();
  useEffect(() => { if (text && expandTranscript) setOpen(true); }, [text, expandTranscript]);

  useEffect(() => {
    const audio = new Audio(src);
    audio.preload = 'metadata';
    audio.setAttribute('playsinline', '');
    audioRef.current = audio;
    setDuration(durationFromVoiceName(src));
    setCurrent(0);
    setPlaying(false);

    const onTime = () => setCurrent(audio.currentTime);
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onEnd = () => {
      setPlaying(false);
      setCurrent(0);
      if (activeAudio === audio) activeAudio = null;
    };
    const onPause = () => {
      if (activeAudio === audio) setPlaying(false);
    };

    const onError = () => { setPlaying(false); onSourceError?.(); };
    audio.addEventListener('error', onError);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('durationchange', onMeta);
    audio.addEventListener('ended', onEnd);
    audio.addEventListener('pause', onPause);

    return () => {
      audio.pause();
      if (activeAudio === audio) activeAudio = null;
      audio.removeEventListener('error', onError);
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('durationchange', onMeta);
      audio.removeEventListener('ended', onEnd);
      audio.removeEventListener('pause', onPause);
      audio.src = '';
    };
  }, [src]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    stopActive(audio);
    activeAudio = audio;
    audio.playbackRate = rate;
    void audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  };

  const seek = (ratio: number) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    audio.currentTime = Math.min(duration, Math.max(0, ratio * duration));
    setCurrent(audio.currentTime);
  };

  const cycleRate = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = rate >= 2 ? 1 : rate >= 1.5 ? 2 : 1.5;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const progress = duration > 0 ? current / duration : 0;
  const shown = playing || current > 0 ? current : duration;

  return (
    <div className={`min-w-[196px] max-w-[260px] ${own ? 'text-white' : 'text-brand-800'}`}>
    <div className="flex items-center gap-2.5">
      <button
        type="button"
        onClick={toggle}
        className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 active:scale-[0.97] transition-transform duration-150 ${
          own ? 'bg-white/20 hover:bg-white/30' : 'bg-brand-800 text-white hover:bg-brand-900'
        }`}
        aria-label={playing ? 'Пауза' : 'Слушать'}
      >
        {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        <button
          type="button"
          className="flex items-end gap-[2px] h-7 w-full"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            seek((e.clientX - rect.left) / rect.width);
          }}
          aria-label="Перемотка"
        >
          {bars.map((height, i) => {
            const filled = i / bars.length <= progress;
            return (
              <span
                key={i}
                className={`flex-1 rounded-full min-w-[2px] transition-colors duration-150 ${
                  own
                    ? filled || playing && Math.abs(i / bars.length - progress) < 0.04
                      ? 'bg-white'
                      : 'bg-white/35'
                    : filled
                      ? 'bg-brand-800'
                      : 'bg-brand-200'
                }`}
                style={{ height: `${Math.round(height * 100)}%` }}
              />
            );
          })}
        </button>
        <div className="flex items-center justify-between mt-1">
          <span className={`text-[10px] font-medium tabular-nums ${own ? 'text-white/80' : 'text-brand-400'}`}>
            {formatVoiceClock(shown)}
          </span>
          <button
            type="button"
            onClick={cycleRate}
            className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-sm active:scale-[0.97] ${
              own ? 'bg-white/15 hover:bg-white/25' : 'bg-brand-50 text-brand-500 hover:bg-brand-100'
            }`}
          >
            {rate}x
          </button>
        </div>
      </div>
    </div>
      {text ? (
        <div className="mt-1.5">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider active:scale-[0.97] ${
              own ? 'text-white/80 hover:text-white' : 'text-brand-500 hover:text-brand-700'
            }`}
            aria-expanded={open}
          >
            Расшифровка
            <ChevronDown size={12} className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && (
            <p className={`mt-1.5 text-[12px] leading-relaxed whitespace-pre-wrap break-words max-h-32 overflow-y-auto ${
              own ? 'text-white/90' : 'text-brand-700'
            }`}>
              {text}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
};
