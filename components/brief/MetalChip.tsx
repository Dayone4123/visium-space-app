import React from 'react';
import { Check, Heart } from 'lucide-react';

interface MetalChipProps {
  label: string;
  hex?: string;
  designerChoice?: boolean;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export const MetalChip: React.FC<MetalChipProps> = ({
  label,
  hex,
  designerChoice,
  selected,
  disabled,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-pressed={selected}
    className="vz-brief-metal w-full h-full"
  >
    {designerChoice ? (
      <span
        className={`w-3.5 h-3.5 rounded-sm border-2 flex items-center justify-center flex-shrink-0 ${
          selected ? 'bg-brand-400 border-brand-400' : 'border-brand-300'
        }`}
      >
        {selected ? <Check size={9} className="text-white" /> : <Heart size={9} className="text-brand-800" strokeWidth={2} />}
      </span>
    ) : (
      <span
        className={`relative w-3.5 h-3.5 rounded-sm border flex-shrink-0 overflow-hidden ${
          selected ? 'border-brand-800' : 'border-black/10'
        }`}
        style={{ backgroundColor: hex }}
        aria-hidden
      >
        {selected && (
          <span className="absolute inset-0 bg-brand-400/55 flex items-center justify-center">
            <Check size={9} className="text-white" />
          </span>
        )}
      </span>
    )}
    <span>{label}</span>
  </button>
);
