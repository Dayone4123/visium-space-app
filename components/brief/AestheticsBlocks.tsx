import React from 'react';
import { MetalChip } from './MetalChip';
import { ColorCombinationCard, MoodRating } from './ColorCombinationCard';
import { StyleCardGrid } from './StyleCardGrid';
import { METAL_OPTIONS, COLOR_MOODBOARDS } from '../../data/briefAesthetics';

interface MetalChipGridProps {
  selected: string[];
  note: string;
  disabled?: boolean;
  onChange: (next: string[]) => void;
  onNoteChange: (note: string) => void;
}

export const MetalChipGrid: React.FC<MetalChipGridProps> = ({
  selected,
  note,
  disabled,
  onChange,
  onNoteChange,
}) => {
  const toggle = (id: string) => {
    if (disabled) return;
    if (selected.includes(id)) onChange(selected.filter((v) => v !== id));
    else onChange([...selected, id]);
  };

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {METAL_OPTIONS.map((metal) => (
          <MetalChip
            key={metal.id}
            label={metal.label}
            hex={metal.hex}
            designerChoice={metal.designerChoice}
            selected={selected.includes(metal.id)}
            disabled={disabled}
            onClick={() => toggle(metal.id)}
          />
        ))}
      </div>
      <input
        type="text"
        value={note}
        onChange={(e) => onNoteChange(e.target.value)}
        placeholder="Где и какой металл хотелось бы видеть"
        disabled={disabled}
        className="vz-brief-field mt-2 w-full"
      />
    </div>
  );
};

interface MoodboardGridProps {
  ratings: Record<string, MoodRating>;
  notes?: Record<string, string>;
  disabled?: boolean;
  onRate: (id: string, next: MoodRating) => void;
  onNoteChange?: (id: string, note: string) => void;
}

export const MoodboardGrid: React.FC<MoodboardGridProps> = ({
  ratings,
  notes = {},
  disabled,
  onRate,
  onNoteChange,
}) => (
  <div className="vz-brief-palette-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
    {COLOR_MOODBOARDS.map((board) => (
      <ColorCombinationCard
        key={board.id}
        title={board.title}
        palette={board.palette}
        rating={ratings[board.id] ?? null}
        note={notes[board.id] || ''}
        disabled={disabled}
        onRate={(next) => onRate(board.id, next)}
        onNoteChange={(note) => onNoteChange?.(board.id, note)}
      />
    ))}
  </div>
);

export { StyleCardGrid };
export type { MoodRating };
