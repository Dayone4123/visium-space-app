import React from 'react';
import { Link } from 'react-router-dom';
import {
  BRAND_EMAIL,
  BRAND_INN,
  BRAND_NAME,
  BRAND_OPERATOR,
  BRAND_OPERATOR_FORM,
} from '../../constants';
import { BetaBadge } from '../Logo';

/* Названия документов длинные: в узком контейнере они идут в столбик, чтобы не рваться посередине. */
type LegalLayout = 'inline' | 'stacked' | 'stacked-narrow';

interface SiteFooterProps {
  className?: string;
  compact?: boolean;
  legalLayout?: LegalLayout;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
}

const LEGAL_LINK_LAYOUT: Record<LegalLayout, string> = {
  inline: 'whitespace-nowrap',
  stacked: 'block max-w-full whitespace-normal',
  'stacked-narrow': 'mx-auto block w-fit lg:mx-0 lg:inline lg:w-auto lg:whitespace-nowrap',
};

const openIfCallback = (event: React.MouseEvent<HTMLAnchorElement>, open?: () => void) => {
  if (!open || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return;
  }
  event.preventDefault();
  open();
};

/* ЗоЗПП ст. 8–10 и 152-ФЗ: кто оказывает услугу, рабочая почта, политика с любой формы сбора ПДн. */
export const SiteFooter: React.FC<SiteFooterProps> = ({
  className = '',
  compact = false,
  legalLayout = 'inline',
  onOpenPrivacy,
  onOpenTerms,
}) => (
  <footer className={`text-[10px] lg:text-xs leading-relaxed text-brand-400 ${className}`}>
    {!compact && (
      <p className="text-brand-700 font-medium inline-flex items-center gap-1.5">
        {BRAND_NAME}
        <BetaBadge size="sm" />
      </p>
    )}
    <p>
      {BRAND_OPERATOR}, {BRAND_OPERATOR_FORM}
      <span className="mx-1.5" aria-hidden="true">
        ·
      </span>
      ИНН <span className="text-brand-700">{BRAND_INN}</span>
    </p>
    <p className={compact ? 'mt-0.5' : 'mt-1'}>
      <a
        href={`mailto:${BRAND_EMAIL}`}
        className="whitespace-nowrap text-brand-900 underline underline-offset-2 hover:text-black"
      >
        {BRAND_EMAIL}
      </a>
    </p>
    <nav
      className={`${compact ? 'mt-0.5' : 'mt-1'} ${legalLayout === 'inline' ? '' : 'space-y-0.5'}`}
      aria-label="Правовые документы"
    >
      <Link
        to="/privacy"
        onClick={(event) => openIfCallback(event, onOpenPrivacy)}
        className={`text-brand-900 underline underline-offset-2 hover:text-black ${LEGAL_LINK_LAYOUT[legalLayout]}`}
      >
        Политика в отношении обработки персональных данных
      </Link>
      {legalLayout !== 'stacked' && (
        <span
          className={`mx-1.5 ${legalLayout === 'stacked-narrow' ? 'hidden lg:inline' : ''}`}
          aria-hidden="true"
        >
          ·
        </span>
      )}
      <Link
        to="/terms"
        onClick={(event) => openIfCallback(event, onOpenTerms)}
        className={`text-brand-900 underline underline-offset-2 hover:text-black ${LEGAL_LINK_LAYOUT[legalLayout]}`}
      >
        Пользовательское соглашение
      </Link>
    </nav>
  </footer>
);
