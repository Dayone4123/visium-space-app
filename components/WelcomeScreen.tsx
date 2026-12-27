import React, { useEffect } from 'react';
import {
  ArrowRight,
  BellRing,
  Check,
  ClipboardList,
  Clock,
  FileCheck,
  History,
  KeyRound,
  Layers,
  LayoutGrid,
  Lock,
  MessageCircle,
  Mic,
  Milestone,
} from 'lucide-react';
import { FinishStudy, InteriorStory } from './InteriorStory';
import { recordLandingView, recordStartClick } from '../services/publicSiteAnalytics';

interface WelcomeScreenProps {
  onEnter: () => void;
}

const CAPABILITIES = [
  {
    icon: Layers,
    title: 'Проект в одном месте',
    text: 'Сведения об объекте, документы и материалы в кабинете проекта.',
  },
  {
    icon: FileCheck,
    title: 'Файлы и решения',
    text: 'Клиент просматривает материалы, согласует их или просит правку.',
  },
  {
    icon: MessageCircle,
    title: 'Связь с дизайнером',
    text: 'Переписка остаётся рядом с материалами проекта.',
  },
] as const;

const PREVIEW_TABS = ['Об объекте', 'Планировки', 'Визуализации', 'Связь с дизайнером'];

const DESIGNER_FEATURES = [
  {
    icon: ClipboardList,
    title: 'Бриф для клиента',
    text: 'Пошаговая анкета: помещения, стили, цветовые сочетания. Прогресс сохраняется, из ответов формируется PDF. Можно загрузить и свою анкету.',
  },
  {
    icon: LayoutGrid,
    title: 'Альбомы по комнатам',
    text: 'Визуализации собираются по комнатам, планировки — по вариантам. Комментарии и решение клиента — в том же просмотрщике.',
  },
  {
    icon: FileCheck,
    title: 'Согласование материалов',
    text: 'Клиент утверждает материал или отправляет его на доработку с комментарием. Статус виден у файла.',
  },
  {
    icon: Milestone,
    title: 'Этапы проекта',
    text: 'Отметки от замеров до итогового проекта на странице объекта — обе стороны видят, на каком этапе работа.',
  },
  {
    icon: Mic,
    title: 'Чат с голосовыми',
    text: 'Сообщения, вложения и голосовые записи хранятся в проекте, а не теряются в личном мессенджере.',
  },
  {
    icon: BellRing,
    title: 'Уведомления в кабинете',
    text: 'Новые файлы, комментарии, решения клиента и завершённые этапы собраны в одном месте.',
  },
] as const;

const FACTS = [
  { icon: Layers, label: '12 разделов проекта' },
  { icon: History, label: 'Журнал действий по объекту' },
  { icon: KeyRound, label: 'Вход по коду из письма или паролю' },
  { icon: FileCheck, label: 'Файлы до 70 МБ и просмотр PDF' },
] as const;

const FLOW = [
  { title: 'Создайте проект', text: 'Адрес, площадь и описание — на странице «Об объекте».' },
  { title: 'Пригласите клиента', text: 'Приглашение приходит на почту, вход — по одноразовому коду.' },
  { title: 'Соберите бриф', text: 'Клиент заполняет анкету в кабинете, ответы сохраняются в проекте.' },
  { title: 'Выкладывайте материалы', text: 'Замеры, планировки, визуализации, чертежи и комплектация — по разделам.' },
  { title: 'Согласуйте результат', text: 'Решения клиента, этапы и итоговый проект — в одном месте.' },
] as const;

const Eyebrow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="flex items-center gap-3 text-[0.7rem] font-semibold uppercase tracking-[0.2em] text-brand-400">
    <span className="h-px w-8 bg-accent" aria-hidden="true" />
    {children}
  </p>
);

const Marker: React.FC<{ n: number; className?: string }> = ({ n, className = '' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex h-[1.35rem] w-[1.35rem] shrink-0 items-center justify-center rounded-full border border-accent bg-white text-[0.65rem] font-semibold tabular-nums text-brand-500 ${className}`}
  >
    {n}
  </span>
);

const PlanDrawing = () => (
  <svg viewBox="0 0 120 90" className="h-full w-full" fill="none" strokeWidth="1.4" strokeLinecap="round">
    <rect x="12" y="10" width="96" height="70" className="stroke-brand-300" />
    <path d="M56 10v28M56 52v28M12 46h30M70 46h38" className="stroke-brand-300" />
    <path d="M42 46a14 14 0 0 1 14-14" className="stroke-brand-200" strokeDasharray="2 3" />
    <rect x="76" y="56" width="22" height="14" className="stroke-accent" />
  </svg>
);

const RoomDrawing = () => (
  <svg viewBox="0 0 120 90" className="h-full w-full" fill="none" strokeWidth="1.4" strokeLinecap="round">
    <path d="M8 8l30 20h44l30-20M38 28v40M82 28v40M8 84l30-16h44l30 16" className="stroke-brand-300" />
    <rect x="50" y="36" width="20" height="16" className="stroke-brand-200" />
    <path d="M44 66h32v-7H44z" className="stroke-accent" />
  </svg>
);

const Swatches = () => (
  <div className="grid h-full w-full grid-cols-2 gap-1.5 p-3">
    <span className="rounded-[3px] bg-brand-100" />
    <span className="rounded-[3px] bg-accent/70" />
    <span className="rounded-[3px] bg-brand-400" />
    <span className="rounded-[3px] bg-brand-800" />
  </div>
);

const WorkspacePreview = () => (
  <div className="welcome-preview relative pb-12" aria-hidden="true">
    <div className="welcome-layer w-[90%] rounded-[10px] border border-brand-100 bg-brand-50 p-3 shadow-[0_18px_40px_-30px_rgba(42,33,26,0.45)] sm:p-4">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5 text-[0.7rem] font-semibold text-brand-900">
          <Layers size={14} className="text-accent" />
          Проект
        </span>
        <div className="welcome-tabs flex min-w-0 flex-1 gap-1.5 overflow-hidden">
          {PREVIEW_TABS.map((tab, index) => (
            <span
              key={tab}
              className={`whitespace-nowrap rounded-[4px] border px-2 py-1 text-[0.62rem] font-medium ${
                index === 1 ? 'border-brand-200 bg-white text-brand-900' : 'border-transparent text-brand-400'
              }`}
            >
              {tab}
            </span>
          ))}
        </div>
        <Marker n={1} />
      </div>

      <div className="relative mt-3 grid grid-cols-3 gap-2">
        <Marker n={2} className="absolute -left-2.5 -top-2.5 z-10" />
        {[
          { art: <PlanDrawing />, badge: { icon: Check, label: 'Утверждено' } },
          { art: <RoomDrawing />, badge: { icon: Clock, label: 'На рассмотрении' } },
          { art: <Swatches />, badge: null },
        ].map((tile, index) => (
          <div key={index} className="overflow-hidden rounded-[6px] border border-brand-100 bg-white">
            <div className="aspect-[4/3] bg-white">{tile.art}</div>
            <div className="space-y-1.5 border-t border-brand-100 px-2 py-2">
              <span className="block h-1.5 w-3/4 rounded-full bg-brand-100" />
              {tile.badge ? (
                <span className="inline-flex max-w-full items-center gap-1 truncate rounded-[3px] border border-brand-100 bg-brand-50 px-1.5 py-0.5 text-[0.55rem] font-semibold text-brand-500">
                  <tile.badge.icon size={10} className="shrink-0 text-accent" />
                  <span className="truncate">{tile.badge.label}</span>
                </span>
              ) : (
                <span className="block h-1.5 w-1/2 rounded-full bg-brand-100" />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>

    <div className="welcome-layer welcome-layer-late absolute bottom-0 right-0 w-[50%] min-w-[10.5rem] rounded-[8px] border border-brand-100 bg-white p-3 shadow-[0_22px_44px_-26px_rgba(42,33,26,0.5)] lg:w-[44%]">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[0.68rem] font-semibold text-brand-900">
          <MessageCircle size={13} className="text-accent" />
          Связь с дизайнером
        </span>
        <Marker n={3} />
      </div>
      <div className="mt-2.5 space-y-1.5">
        <span className="block w-[72%] space-y-1 rounded-[6px] bg-brand-50 px-2 py-1.5">
          <span className="block h-1.5 w-full rounded-full bg-brand-200" />
          <span className="block h-1.5 w-2/3 rounded-full bg-brand-200" />
        </span>
        <span className="ml-auto block w-[56%] rounded-[6px] bg-brand-900 px-2 py-1.5">
          <span className="block h-1.5 w-4/5 rounded-full bg-white/40" />
        </span>
      </div>
    </div>
  </div>
);

const EnterButton: React.FC<{ onEnter: () => void; className?: string }> = ({ onEnter, className = '' }) => (
  <button
    type="button"
    onClick={() => { recordStartClick(); onEnter(); }}
    className={`vi-enter group inline-flex items-center justify-center gap-3 rounded-full font-medium ${className}`}
  >
    Начать работу
    <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
  </button>
);

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onEnter }) => {
  useEffect(() => {
    void recordLandingView();
  }, []);

  return (
  <div className="flex flex-1 flex-col">
  <InteriorStory><EnterButton onEnter={onEnter} /></InteriorStory>
  <div className="vi-platform grid grid-cols-1 lg:grid-cols-2">
    <section className="self-center px-6 py-10 lg:px-14">
      <Eyebrow>Для дизайнера и клиента</Eyebrow>
      <h2>Кабинет проекта</h2>
      <p className="my-5 flex items-center gap-2 text-brand-500">
        <Lock size={16} aria-hidden="true" /> Доступ к проектам получают только их участники.
      </p>
      <EnterButton onEnter={onEnter} />
    </section>

    <section
      aria-label="Возможности кабинета"
      className="welcome-stage relative flex flex-col justify-center border-t border-brand-100 px-5 pb-8 pt-8 sm:px-8 lg:border-l lg:border-t-0 lg:px-12 lg:py-10 lg:[@media(max-height:800px)]:py-5"
    >
      <WorkspacePreview />
      <ol className="relative mt-6 divide-y divide-brand-100 border-y border-brand-100 bg-white/70 lg:[@media(max-height:800px)]:mt-4">
        {CAPABILITIES.map(({ icon: Icon, title, text }, index) => (
          <li key={title} className="flex items-start gap-3.5 py-3 lg:[@media(max-height:800px)]:py-2">
            <Marker n={index + 1} className="mt-px" />
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[0.85rem] font-semibold text-brand-900">
                <Icon size={14} aria-hidden="true" className="shrink-0 text-accent" />
                {title}
              </p>
              <p className="mt-0.5 text-[0.8rem] leading-snug text-brand-500">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  </div>

  <FinishStudy />

  <section
    aria-labelledby="welcome-features-title"
    className="border-t border-brand-100 px-5 py-10 sm:px-8 lg:px-12 lg:py-14 xl:px-14"
  >
    <div className="grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,2fr)] lg:gap-12">
      <div className="lg:pt-1">
        <Eyebrow>Для дизайнера</Eyebrow>
        <h2
          id="welcome-features-title"
          className="mt-4 text-balance text-[1.75rem] font-semibold leading-[1.12] tracking-[-0.025em] text-brand-900 lg:text-[2rem]"
        >
          Файлы и решения рядом
        </h2>
        <p className="mt-4 max-w-[26rem] text-pretty text-[0.92rem] leading-relaxed text-brand-500">
          У каждого файла есть раздел, статус и история. Клиент видит только свои проекты и отвечает прямо в кабинете.
        </p>
        <ul className="mt-6 space-y-2.5">
          {FACTS.map(({ icon: Icon, label }) => (
            <li key={label} className="flex items-center gap-2.5 text-[0.82rem] text-brand-700">
              <Icon size={15} aria-hidden="true" className="shrink-0 text-accent" />
              {label}
            </li>
          ))}
        </ul>
      </div>

      <ul className="vi-services grid grid-cols-1 gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
        {DESIGNER_FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-4 border-t border-brand-100 py-5 sm:block">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white">
              <Icon size={17} aria-hidden="true" className="text-accent" />
            </span>
            <div className="min-w-0">
              <h3 className="text-[0.95rem] font-semibold text-brand-900 sm:mt-4">{title}</h3>
              <p className="mt-1 text-pretty text-[0.82rem] leading-relaxed text-brand-500 sm:mt-1.5">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  </section>

  <section
    aria-labelledby="welcome-flow-title"
    className="welcome-stage border-t border-brand-100 px-5 py-10 sm:px-8 lg:px-12 lg:py-14 xl:px-14"
  >
    <Eyebrow>Как проходит проект</Eyebrow>
    <h2
      id="welcome-flow-title"
      className="mt-4 text-balance text-[1.75rem] font-semibold leading-[1.12] tracking-[-0.025em] text-brand-900 lg:text-[2rem]"
    >
      От замеров до итогового проекта
    </h2>
    <ol className="mt-8 grid grid-cols-1 gap-3 overflow-hidden sm:grid-cols-2 lg:grid-cols-5">
      {FLOW.map(({ title, text }, index) => {
        const closesRow = index === FLOW.length - 1;
        return (
        <li key={title} className={`bg-white rounded-[20px] p-4 sm:p-5 ${closesRow ? 'flex items-start gap-4 sm:col-span-2 sm:gap-5 lg:col-span-1 lg:block' : 'flex gap-4 sm:block'}`}>
          <span className={`w-8 shrink-0 text-[1.3rem] font-semibold leading-none tracking-[-0.02em] text-brand-500 tabular-nums sm:text-[1.6rem] ${closesRow ? 'lg:block lg:w-auto' : 'sm:block sm:w-auto'}`} aria-hidden="true">
            {String(index + 1).padStart(2, '0')}
          </span>
          <div className="min-w-0">
            <h3 className={`text-[0.92rem] font-semibold text-brand-900 ${closesRow ? 'lg:mt-4' : 'sm:mt-4'}`}>{title}</h3>
            <p className="mt-1 text-pretty text-[0.8rem] leading-relaxed text-brand-500 sm:mt-1.5">{text}</p>
          </div>
        </li>
        );
      })}
    </ol>

    <div className="mt-8 flex flex-col gap-5 py-5 sm:flex-row sm:items-center sm:justify-between lg:px-8">
      <div>
        <p className="text-[1.1rem] font-semibold tracking-[-0.01em] text-brand-900">Начните с первого проекта</p>
        <p className="mt-1 text-[0.85rem] text-brand-500">Регистрация — для дизайнера и для клиента. Вход по коду из письма или заранее заданному паролю.</p>
      </div>
      <EnterButton onEnter={onEnter} className="shrink-0" />
    </div>
  </section>
  </div>
  );
};
