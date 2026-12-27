import React from 'react';
import { BRAND_NAME } from '../constants';

interface LogoProps {
  className?: string;
  iconOnly?: boolean;
  betaFromMd?: boolean;
}

interface BetaBadgeProps {
  className?: string;
  size?: 'sm' | 'md';
  fromMd?: boolean;
}

export const BetaBadge: React.FC<BetaBadgeProps> = () => null;

const BrandMark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 100 100"
    className={`shrink-0 ${className}`}
    role="img"
    aria-label={BRAND_NAME}
  >
    {/* Зеркало: серый слева, тёмный справа */}
    <path d="M0 0 L50 100 L50 20 Z" fill="#8A8A8A" />
    <path d="M100 0 L50 100 L50 20 Z" fill="#0E0C0A" />
  </svg>
);

export const Logo: React.FC<LogoProps> = ({
  className = 'h-12 w-auto',
  iconOnly = false,
}) => {
  if (iconOnly) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <BrandMark className={className} />
      </span>
    );
  }

  return (
    <span className="inline-flex items-start gap-1.5 max-w-full">
      <img
        src="/brand-label.png"
        alt={BRAND_NAME}
        className={`block select-none object-contain object-left min-w-0 ${className}`}
      />
    </span>
  );
};
