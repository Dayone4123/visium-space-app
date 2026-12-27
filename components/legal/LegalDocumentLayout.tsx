import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SiteFooter } from '../ui/SiteFooter';
import type { LegalDocumentKey } from '../../services/legalFingerprint';
import { LegalVersionBadge } from './LegalVersionBadge';

export const legalArticleClass = "text-sm leading-7 text-brand-600 md:text-[15px] [&_a]:font-medium [&_a]:text-brand-900 [&_a]:underline [&_a]:decoration-brand-300 [&_a]:underline-offset-2 [&_h2]:mb-4 [&_h2]:font-serif [&_h2]:text-lg [&_h2]:font-bold [&_h2]:leading-snug [&_h2]:text-brand-900 [&_li]:pl-1 [&_p]:mb-3 [&_section]:scroll-mt-6 [&_strong]:font-semibold [&_strong]:text-brand-800";

interface LegalDocumentLayoutProps {
  doc: LegalDocumentKey;
  title: React.ReactNode;
  subtitle?: string;
  children: React.ReactNode;
}

export const LegalDocumentLayout: React.FC<LegalDocumentLayoutProps> = ({ doc, title, subtitle, children }) => (
  <div className="min-h-screen bg-[#f6f4f1] text-brand-900 animate-fade-in">
    <main className="legal-page-main mx-auto w-full max-w-5xl px-4 pb-24 pt-6 sm:px-6 sm:py-6 md:py-12">
      <Link to="/" className="mb-5 inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-brand-500 transition-colors hover:text-brand-900 md:mb-8">
        <ArrowLeft size={15} /> На главную
      </Link>
      <article className="overflow-hidden rounded-2xl border border-brand-100 bg-white shadow-[0_18px_60px_rgba(44,38,33,0.07)]">
        <header className="border-b border-brand-100 bg-gradient-to-br from-white to-brand-50/70 px-5 py-7 sm:px-8 md:px-14 md:py-11">
          <p className="mb-3 text-[9px] font-bold uppercase tracking-[0.24em] text-brand-400">Правовые документы · Пространство ВИЗИУМ</p>
          <h1 className="max-w-3xl font-serif text-2xl font-bold leading-tight text-brand-900 sm:text-3xl md:text-4xl">{title}</h1>
          {subtitle && <p className="mt-3 max-w-2xl text-sm leading-6 text-brand-500">{subtitle}</p>}
          <LegalVersionBadge doc={doc} className="mt-6" />
        </header>
        <div className="px-5 py-7 sm:px-8 md:px-14 md:py-12">
          <div className={legalArticleClass}>{children}</div>
        </div>
      </article>
      <SiteFooter className="mt-8 md:mt-10" legalLayout="stacked" />
    </main>
  </div>
);
