import React from 'react';
import { Mail } from 'lucide-react';
import { BRAND_EMAIL } from '../../constants';

interface SupportMailtoLinkProps {
  className?: string;
  role?: React.AriaRole;
  onNavigate?: () => void;
  compact?: boolean;
}

export const SupportMailtoLink: React.FC<SupportMailtoLinkProps> = ({
  className = '',
  role,
  onNavigate,
  compact = false,
}) => (
  <a
    href={`mailto:${BRAND_EMAIL}`}
    role={role}
    className={`focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 ${className}`}
    onMouseDown={(event) => event.stopPropagation()}
    onClick={onNavigate}
  >
    <Mail size={compact ? 16 : 15} className="text-brand-400 shrink-0" aria-hidden="true" />
    <span className="min-w-0">
      <span className="block text-[13px] font-medium tracking-normal normal-case text-brand-500">
        Написать на почту
      </span>
      <span className="block text-[11px] font-medium tracking-normal normal-case text-brand-700 underline underline-offset-2 mt-0.5 break-all">
        {BRAND_EMAIL}
      </span>
    </span>
  </a>
);
