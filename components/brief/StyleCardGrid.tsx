import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Maximize2, X } from 'lucide-react';
import {
  CUSTOM_STYLE_SLOTS,
  INTERIOR_STYLES,
  type CustomStyleSlotId,
  type StyleCustomAnswer,
} from '../../data/briefAesthetics';
import { MediaLoading, StorageImage } from '../StorageImage';
import { useStorageUrl } from '../useSignedUrl';

const StyleLightbox: React.FC<{ src: string; label: string; onClose: () => void }> = ({ src, label, onClose }) => {
  const { src: resolved, loading, failed } = useStorageUrl(src);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [resolved]);
  const showImage = !loading && !!resolved && !failed && !broken;
  return (
    <div
      className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <button
        type="button"
        aria-label="Закрыть"
        className="absolute top-4 right-4 p-1 text-white/80 hover:text-white"
        onClick={onClose}
      >
        <X size={20} />
      </button>
      <div
        className="relative max-w-full max-h-[90vh] min-w-[12rem] min-h-[10rem] flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {loading && (
          <div className="relative w-[min(90vw,36rem)] aspect-[4/3] rounded-xl overflow-hidden">
            <MediaLoading />
          </div>
        )}
        {!loading && (failed || broken || !resolved) && (
          <div className="px-6 py-8 rounded-xl bg-brand-50 text-brand-500 text-sm">Не удалось открыть изображение</div>
        )}
        {showImage && (
          <img
            src={resolved}
            alt={label}
            className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-xl"
            onError={() => setBroken(true)}
          />
        )}
      </div>
    </div>
  );
};

interface StyleCardGridProps {
  selected: string[];
  disabled?: boolean;
  customAnswers: Record<CustomStyleSlotId, StyleCustomAnswer>;
  uploadingSlot?: CustomStyleSlotId | null;
  onChange: (next: string[]) => void;
  onCustomNameChange: (id: CustomStyleSlotId, name: string) => void;
  onCustomPhoto: (id: CustomStyleSlotId, file: File) => void;
  onCustomPhotoRemove: (id: CustomStyleSlotId) => void;
}

export const StyleCardGrid: React.FC<StyleCardGridProps> = ({
  selected,
  disabled,
  customAnswers,
  uploadingSlot,
  onChange,
  onCustomNameChange,
  onCustomPhoto,
  onCustomPhotoRemove,
}) => {
  const [lightbox, setLightbox] = useState<{ src: string; label: string } | null>(null);
  const fileRefs = useRef<Record<CustomStyleSlotId, HTMLInputElement | null>>({
    custom_1: null,
    custom_2: null,
  });

  const toggle = (id: string) => {
    if (disabled) return;
    if (selected.includes(id)) onChange(selected.filter((v) => v !== id));
    else onChange([...selected, id]);
  };

  const openPicker = (id: CustomStyleSlotId) => {
    if (disabled) return;
    const input = fileRefs.current[id];
    if (input) input.value = '';
    input?.click();
  };

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  return (
    <>
      {CUSTOM_STYLE_SLOTS.map((slot) => (
        <input
          key={`file-${slot.id}`}
          ref={(el) => {
            fileRefs.current[slot.id] = el;
          }}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp"
          data-brief-style-slot={slot.id}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onCustomPhoto(slot.id, file);
          }}
        />
      ))}

      <div className="vz-brief-style-grid grid grid-cols-2 md:grid-cols-3 gap-3">
        {INTERIOR_STYLES.map((style) => {
          const isOn = selected.includes(style.id);

          return (
            <div key={style.id} className="min-w-0">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => toggle(style.id)}
                  disabled={disabled}
                  aria-pressed={isOn}
                  aria-label={style.label}
                  className={`block w-full overflow-hidden rounded-xl aspect-[4/3] bg-brand-100 border transition-colors ${
                    isOn ? 'border-brand-800' : 'border-subtle hover:border-brand-300'
                  } ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  <img src={style.image} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                </button>
                <button
                  type="button"
                  aria-label={`Открыть «${style.label}» на весь экран`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightbox({ src: style.image, label: style.label });
                  }}
                  className="absolute top-1.5 left-1.5 z-10 p-2 rounded-full bg-white/95 text-brand-700 border border-subtle shadow-sm hover:bg-white"
                >
                  <Maximize2 size={14} strokeWidth={1.8} />
                </button>
                {isOn && (
                  <span className="pointer-events-none absolute bottom-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-brand-400 text-white flex items-center justify-center">
                    <Check size={11} />
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => toggle(style.id)}
                disabled={disabled}
                className={`mt-1.5 text-left text-[13px] leading-snug ${
                  isOn ? 'text-brand-800 font-medium' : 'text-brand-800'
                } ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
              >
                {style.label}
              </button>
            </div>
          );
        })}

        {CUSTOM_STYLE_SLOTS.map((slot) => {
          const custom = customAnswers[slot.id] || {};
          const uploading = uploadingSlot === slot.id;
          const photo = custom.url;

          return (
            <div key={slot.id} className="min-w-0">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => (photo ? setLightbox({ src: photo, label: slot.label }) : openPicker(slot.id))}
                  disabled={disabled || uploading}
                  aria-label={photo ? `Открыть загруженное фото` : 'Загрузить своё направление'}
                  className={`block w-full overflow-hidden rounded-xl aspect-[4/3] border border-dashed transition-colors ${
                    photo
                      ? 'bg-brand-100 border-subtle shadow-sm'
                      : 'bg-white border-brand-200 hover:border-brand-400'
                  } ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
                >
                  {photo ? (
                    <StorageImage url={photo} alt="" loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <span className="w-full h-full flex items-center justify-center px-4">
                      <span className="text-[13px] leading-snug text-center text-brand-400">
                        {uploading ? 'Загрузка…' : 'Сюда вы можете загрузить своё направление'}
                      </span>
                    </span>
                  )}
                  {uploading && photo && (
                    <span className="absolute inset-0 z-20 flex items-center justify-center bg-white/65">
                      <Loader2 size={22} className="animate-spin text-brand-700" />
                    </span>
                  )}
                </button>

                {photo && (
                  <button
                    type="button"
                    aria-label="Открыть фото на весь экран"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightbox({ src: photo, label: slot.label });
                    }}
                    className="absolute top-1.5 left-1.5 z-10 p-2 rounded-full bg-white/95 text-brand-700 border border-subtle shadow-sm hover:bg-white"
                  >
                    <Maximize2 size={14} strokeWidth={1.8} />
                  </button>
                )}

                {!disabled && photo && (
                  <button
                    type="button"
                    aria-label="Убрать фото"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCustomPhotoRemove(slot.id);
                    }}
                    className="absolute top-1.5 right-1.5 z-10 p-2 rounded-full bg-white/95 text-brand-700 border border-subtle shadow-sm hover:bg-white"
                  >
                    <X size={14} strokeWidth={1.8} />
                  </button>
                )}

                {!disabled && photo && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openPicker(slot.id);
                    }}
                    className="absolute bottom-1.5 left-1.5 z-10 px-2 py-1 rounded-sm bg-white/95 text-[11px] text-brand-700 border border-subtle shadow-sm hover:bg-white"
                  >
                    Заменить
                  </button>
                )}
              </div>
              <input
                type="text"
                value={custom.name || ''}
                onChange={(e) => onCustomNameChange(slot.id, e.target.value)}
                placeholder="Или впишите словами"
                disabled={disabled}
                className="mt-1.5 w-full p-2.5 bg-white border border-subtle rounded-sm outline-none focus:border-brand-800 transition-colors text-sm"
              />
            </div>
          );
        })}
      </div>

      {lightbox && (
        <StyleLightbox src={lightbox.src} label={lightbox.label} onClose={() => setLightbox(null)} />
      )}
    </>
  );
};
