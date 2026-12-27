import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from './Logo';
import { openCookieSettings } from './StrictCookieConsent';
import { BRAND_EMAIL, BRAND_INN, BRAND_OPERATOR, BRAND_OPERATOR_FORM } from '../constants';

export type ShellView = 'welcome' | 'auth';
export type ShellDocument = 'privacy' | 'terms' | 'personalData' | 'dataTransfer' | 'marketing';

interface AuthShellProps {
  view: ShellView;
  actions: React.ReactNode;
  children: React.ReactNode;
  overlays?: React.ReactNode;
  onOpenDocument?: (doc: ShellDocument) => void;
  onBrandHome?: () => void;
}

type FooterLink = { doc: ShellDocument; to: string; label: string };

const DOCUMENTS: FooterLink[] = [
  { doc: 'privacy', to: '/privacy', label: 'Политика в отношении обработки персональных данных' },
  { doc: 'terms', to: '/terms', label: 'Пользовательское соглашение (публичная оферта)' },
];

const CONSENTS: FooterLink[] = [
  { doc: 'personalData', to: '/personal-data-consent', label: 'Согласие на обработку персональных данных' },
  { doc: 'dataTransfer', to: '/data-transfer-consent', label: 'Согласие на передачу данных участнику проекта' },
  { doc: 'marketing', to: '/marketing-consent', label: 'Согласие на рекламные сообщения' },
];

const linkClass = 'rounded-sm text-brand-500 underline decoration-brand-200 underline-offset-4 transition-colors duration-150 hover:text-brand-900 hover:decoration-brand-900';
const columnClass = 'min-w-0 lg:border-l lg:border-brand-100 lg:pl-8';

export const AuthShell: React.FC<AuthShellProps> = ({ view, actions, children, overlays, onOpenDocument, onBrandHome }) => {
  const mainRef = useRef<HTMLElement>(null);
  const firstView = useRef(view);

  useEffect(() => {
    if (view === firstView.current) return;
    firstView.current = view;
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [view]);

  const openInPlace = (event: React.MouseEvent<HTMLAnchorElement>, doc: ShellDocument) => {
    if (!onOpenDocument || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onOpenDocument(doc);
  };

  return (
    <div
      data-auth-shell={view}
      data-welcome-screen={view === 'welcome' ? 'true' : undefined}
      data-auth-screen={view === 'auth' ? 'true' : undefined}
      className="auth-shell relative flex min-h-[100dvh] w-full flex-col overflow-x-clip bg-brand-50 px-3 pb-24 pt-3 font-sans text-brand-900 sm:px-5 sm:pb-14 sm:pt-5 lg:px-8 lg:pb-16 lg:pt-7 lg:[@media(max-height:800px)]:pb-14 lg:[@media(max-height:800px)]:pt-4"
    >
      <div className="auth-shell-backdrop pointer-events-none absolute inset-0" aria-hidden="true" />

      <div className="auth-window relative mx-auto flex w-full max-w-[78rem] flex-1 flex-col rounded-[14px] border border-brand-100 bg-white">
        <header className="relative z-20 flex flex-nowrap items-center justify-between gap-1.5 border-b border-brand-100 px-2.5 py-2 sm:gap-3 sm:px-6 sm:py-3 lg:px-10 lg:py-4 lg:[@media(max-height:800px)]:py-2.5">
          <div className="shrink-0">
            {onBrandHome ? (
              <button
                type="button"
                onClick={onBrandHome}
                aria-label="На стартовый экран"
                className="block shrink-0 rounded-sm"
              >
                <Logo betaFromMd className="h-[3.692rem] w-[6.923rem] max-w-none shrink-0 min-[390px]:h-[4.923rem] min-[390px]:w-[9.308rem] md:h-[4.4rem] md:w-auto lg:h-[4.6rem]" />
              </button>
            ) : (
              <Logo betaFromMd className="h-[3.692rem] w-[6.923rem] max-w-none shrink-0 min-[390px]:h-[4.923rem] min-[390px]:w-[9.308rem] md:h-[4.4rem] md:w-auto lg:h-[4.6rem]" />
            )}
          </div>
          <div className="flex min-w-0 flex-row flex-nowrap items-center justify-end gap-1 sm:gap-2">{actions}</div>
        </header>

        <main ref={mainRef} key={view} tabIndex={-1} className="auth-window-swap relative z-10 flex flex-1 flex-col">
          {children}
        </main>

        {/* ЗоЗПП ст. 8–10 и 152-ФЗ: исполнитель, рабочая почта и политика видны рядом с формой сбора ПДн. */}
        {view === 'auth' ? (
          <footer className="vz-auth-footer relative z-10 px-4 py-3 text-center text-[0.75rem] leading-snug text-brand-500 sm:px-6 sm:text-left">
            <p>
              <span className="text-brand-800">{BRAND_OPERATOR}</span>
              <span className="mx-1.5 text-brand-200" aria-hidden="true">·</span>
              <span className="inline-block first-letter:uppercase">{BRAND_OPERATOR_FORM}</span>
              <span className="mx-1.5 text-brand-200" aria-hidden="true">·</span>
              <span className="whitespace-nowrap">ИНН <span className="tabular-nums text-brand-800">{BRAND_INN}</span></span>
              <span className="mx-1.5 text-brand-200" aria-hidden="true">·</span>
              <a href={`mailto:${BRAND_EMAIL}`} className={`${linkClass} whitespace-nowrap`}>{BRAND_EMAIL}</a>
            </p>
            <nav aria-label="Правовые документы" className="mt-1">
              <ul className="flex flex-wrap justify-center gap-x-3 gap-y-0.5 sm:justify-start">
                {DOCUMENTS.map(({ doc, to, label }) => (
                  <li key={doc} className="max-w-full">
                    <Link to={to} onClick={(event) => openInPlace(event, doc)} className={`${linkClass} inline-block max-w-full py-0.5`}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <button type="button" className="vz-auth-cookie-link" onClick={openCookieSettings}>Настройки cookie</button>
          </footer>
        ) : (
        <footer className="relative z-10 border-t border-brand-100 px-4 py-2.5 text-[0.8rem] leading-snug text-brand-500 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] lg:gap-x-8 lg:px-10 lg:py-4 lg:text-[0.75rem] lg:leading-[1.65]">
          <div className="text-center sm:text-left lg:hidden">
            <p>
              Оператор сервиса — <span className="text-brand-800">{BRAND_OPERATOR}</span>
              <span className="mx-1.5 text-brand-200" aria-hidden="true">·</span>
              <span className="inline-block first-letter:uppercase">{BRAND_OPERATOR_FORM}</span>
              <span className="mx-1.5 text-brand-200" aria-hidden="true">·</span>
              <span className="whitespace-nowrap">ИНН <span className="tabular-nums text-brand-800">{BRAND_INN}</span></span>
              <span className="mx-1.5 text-brand-200" aria-hidden="true">·</span>
              <a href={`mailto:${BRAND_EMAIL}`} className={`${linkClass} whitespace-nowrap`}>{BRAND_EMAIL}</a>
            </p>
            <div className="mt-1.5 flex flex-col gap-1">
              {[
                { label: 'Правовые документы', links: DOCUMENTS },
                { label: 'Согласия', links: CONSENTS },
              ].map((group) => (
                <nav key={group.label} aria-label={group.label}>
                  <ul className="flex flex-wrap justify-center gap-x-3 gap-y-1 sm:justify-start">
                    {group.links.map(({ doc, to, label }) => (
                      <li key={doc} className="max-w-full">
                        <Link to={to} onClick={(event) => openInPlace(event, doc)} className={`${linkClass} inline-block max-w-full py-1`}>
                          {label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              ))}
            </div>
          </div>
          <div className="hidden min-w-0 lg:block">
            <p>
              Оператор сервиса — <span className="text-brand-800">{BRAND_OPERATOR}</span>
            </p>
            <p>
              <span className="inline-block first-letter:uppercase">{BRAND_OPERATOR_FORM}</span>
              <span className="mx-1.5 text-brand-200" aria-hidden="true">·</span>
              <span className="whitespace-nowrap">ИНН <span className="tabular-nums text-brand-800">{BRAND_INN}</span></span>
            </p>
            <p>
              Почта поддержки:{' '}
              <a href={`mailto:${BRAND_EMAIL}`} className={`${linkClass} whitespace-nowrap`}>{BRAND_EMAIL}</a>
            </p>
          </div>
          {[
            { label: 'Правовые документы', links: DOCUMENTS },
            { label: 'Согласия', links: CONSENTS },
          ].map((group) => (
            <nav key={group.label} aria-label={group.label} className={`hidden lg:block ${columnClass}`}>
              <ul>
                {group.links.map(({ doc, to, label }) => (
                  <li key={doc}>
                    <Link to={to} onClick={(event) => openInPlace(event, doc)} className={linkClass}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </footer>
        )}
      </div>

      {overlays}
    </div>
  );
};
