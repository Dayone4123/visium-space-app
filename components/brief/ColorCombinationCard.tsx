import React from 'react';
import { Check, Heart, X } from 'lucide-react';

export type MoodRating = 'liked' | 'disliked' | null;

interface ColorCombinationCardProps {
  title: string;
  palette: string[];
  rating: MoodRating;
  note?: string;
  disabled?: boolean;
  onRate: (next: MoodRating) => void;
  onNoteChange?: (note: string) => void;
}

const chipClass = (disabled?: boolean) =>
  `vz-brief-rating inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[13px] leading-snug transition-colors ${disabled ? 'cursor-default' : 'cursor-pointer'}`;

export const ColorCombinationCard: React.FC<ColorCombinationCardProps> = ({
  title,
  palette,
  rating,
  note,
  disabled,
  onRate,
  onNoteChange,
}) => {
  const disliked = rating === 'disliked';
  const liked = rating === 'liked';

  return (
    <div className="vz-brief-palette min-w-0" aria-label={title}>
      <div
        className={`relative grid grid-cols-4 h-16 overflow-hidden rounded-xl border ${
          liked ? 'border-brand-800' : 'border-subtle'
        }`}
      >
        {palette.map((color) => (
          <span
            key={color}
            title={color}
            className="h-full min-w-0"
            style={{ backgroundColor: color }}
          />
        ))}
        {liked && (
          <span className="pointer-events-none absolute bottom-1.5 right-1.5 z-10 w-5 h-5 rounded-sm bg-brand-400 text-white flex items-center justify-center">
            <Check size={11} />
          </span>
        )}
      </div>
      <p className="vz-brief-palette-title">{title}</p>
      <div className="vz-brief-palette-actions">
        <button
          type="button"
          aria-label="Не подходит"
          aria-pressed={disliked}
          disabled={disabled}
          onClick={() => onRate(disliked ? null : 'disliked')}
          className={`${chipClass(disabled)} shrink-0`}
        >
          <X size={12} strokeWidth={1.75} />
          Не подходит
        </button>
        <button
          type="button"
          aria-label="Нравится"
          aria-pressed={liked}
          disabled={disabled}
          onClick={() => onRate(liked ? null : 'liked')}
          className={`${chipClass(disabled)} shrink-0`}
        >
          <Heart size={12} strokeWidth={1.75} className={liked ? 'fill-white' : ''} />
          Нравится
        </button>
        <input
          type="text"
          value={note || ''}
          onChange={(e) => onNoteChange?.(e.target.value)}
          placeholder="Если нужно — комментарий"
          disabled={disabled}
          aria-label={`Комментарий к сочетанию «${title}»`}
          className="vz-brief-field vz-brief-palette-note min-w-0 w-full"
        />
      </div>
    </div>
  );
};
