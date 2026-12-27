import { ContentSkeleton } from '../ui/LoadingSkeleton';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BellRing,
  CheckCircle2,
  UserCircle,
  FolderKanban,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { UserRole } from '../../types';
import {
  AnalyticsBreakdownItem,
  AnalyticsTrendPoint,
  fetchWorkspaceAnalytics,
  WorkspaceAnalyticsData,
} from '../../services/analyticsService';

interface WorkspaceAnalyticsProps {
  role: UserRole.ADMIN | UserRole.DESIGNER;
}

const numberFormat = new Intl.NumberFormat('ru-RU');
const percentFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const timeFormat = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
const monthNames = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

const formatNumber = (value: number) => numberFormat.format(value || 0);

const monthLabel = (month: string) => {
  const monthNumber = Number(month.split('-')[1]);
  return monthNames[monthNumber - 1] || month;
};

const stageColors = ['#826F57', '#A18A6A', '#BAA27C', '#C9B78F', '#789087', '#607D78', '#536D79', '#445865', '#334155'];
const decisionColors: Record<string, string> = {
  pending: '#C4A870',
  approved: '#668578',
  edits: '#C87955',
  rejected: '#9A5C5C',
};

const MetricCard: React.FC<{
  label: string;
  value: number;
  note: string;
  icon: React.ReactNode;
  tone?: 'ink' | 'sage' | 'sand' | 'clay';
}> = ({ label, value, note, icon, tone = 'ink' }) => {
  const tones = {
    ink: 'bg-[#26343B] text-white border-[#26343B]',
    sage: 'bg-[#E9EFEB] text-[#314B43] border-[#D5E2DA]',
    sand: 'bg-[#F3ECDD] text-[#5E4E34] border-[#E8DCC4]',
    clay: 'bg-[#F4E7E0] text-[#754B3D] border-[#E9D2C6]',
  };

  return (
    <article className={`min-h-36 rounded-2xl border p-5 flex flex-col justify-between ${tones[tone]}`}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.17em] opacity-75">{label}</p>
        <span className="opacity-70" aria-hidden="true">{icon}</span>
      </div>
      <div>
        <p className="text-4xl font-sans font-semibold tabular-nums leading-none">{formatNumber(value)}</p>
        <p className="mt-2 text-xs leading-relaxed opacity-70">{note}</p>
      </div>
    </article>
  );
};

const StageChart: React.FC<{ stages: AnalyticsBreakdownItem[] }> = ({ stages }) => {
  const max = Math.max(...stages.map((stage) => stage.count), 1);
  const total = stages.reduce((sum, stage) => sum + stage.count, 0);

  return (
    <section className="bg-white rounded-2xl border border-subtle shadow-sm p-5 md:p-6" aria-labelledby="analytics-stages-title">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-400">Структура портфеля</p>
          <h2 id="analytics-stages-title" className="mt-1 vz-section-title text-brand-900">Проекты по текущему этапу</h2>
        </div>
        <span className="text-xs text-brand-400 tabular-nums">{formatNumber(total)} всего</span>
      </div>
      <div className="space-y-3.5">
        {stages.map((stage, index) => (
          <div key={stage.id} className="grid grid-cols-[minmax(90px,150px)_1fr_32px] items-center gap-3">
            <span className="text-xs font-medium text-brand-700 truncate" title={stage.label}>{stage.label}</span>
            <div className="h-2.5 rounded-full bg-brand-50 overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{ width: `${stage.count === 0 ? 0 : Math.max(5, (stage.count / max) * 100)}%`, backgroundColor: stageColors[index % stageColors.length] }}
              />
            </div>
            <span className="text-sm font-semibold text-brand-900 text-right tabular-nums">{stage.count}</span>
          </div>
        ))}
      </div>
    </section>
  );
};

const ConnectionChart: React.FC<{ data: WorkspaceAnalyticsData }> = ({ data }) => {
  const { connectedProjects, awaitingProjects, withoutClientProjects } = data.connection;
  const total = connectedProjects + awaitingProjects + withoutClientProjects;
  const connectedPercent = total > 0 ? (connectedProjects / total) * 100 : 0;
  const awaitingPercent = total > 0 ? (awaitingProjects / total) * 100 : 0;
  const ring = `conic-gradient(#58776C 0 ${connectedPercent}%, #C4A870 ${connectedPercent}% ${connectedPercent + awaitingPercent}%, #E5DED4 ${connectedPercent + awaitingPercent}% 100%)`;

  const legend = [
    { label: 'Клиент подключён', value: connectedProjects, color: '#58776C' },
    { label: 'Приглашение отправлено', value: awaitingProjects, color: '#C4A870' },
    { label: 'Клиент не указан', value: withoutClientProjects, color: '#E5DED4' },
  ];

  return (
    <section className="bg-white rounded-2xl border border-subtle shadow-sm p-5 md:p-6" aria-labelledby="analytics-connections-title">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-400">Подключение</p>
      <h2 id="analytics-connections-title" className="mt-1 vz-section-title text-brand-900">Клиенты в проектах</h2>
      <div className="mt-6 flex flex-col sm:flex-row items-center gap-7">
        <div
          className="relative h-40 w-40 shrink-0 rounded-full"
          style={{ background: ring }}
          role="img"
          aria-label={`Подключены клиенты в ${percentFormat.format(connectedPercent)} процентах проектов`}
        >
          <div className="absolute inset-[18px] rounded-full bg-white flex flex-col items-center justify-center">
            <strong className="text-3xl font-sans text-brand-900 tabular-nums">{percentFormat.format(connectedPercent)}%</strong>
            <span className="mt-1 text-[10px] uppercase tracking-wider text-brand-400">подключено</span>
          </div>
        </div>
        <div className="w-full space-y-3">
          {legend.map((item) => (
            <div key={item.label} className="flex items-center justify-between gap-4 text-sm">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2.5 w-2.5 rounded-full shrink-0 border border-black/5" style={{ backgroundColor: item.color }} />
                <span className="text-brand-600 truncate">{item.label}</span>
              </div>
              <strong className="text-brand-900 tabular-nums">{item.value}</strong>
            </div>
          ))}
          <div className="pt-3 border-t border-subtle flex justify-between text-xs text-brand-400">
            <span>Уникальных клиентов</span>
            <strong className="text-brand-700 tabular-nums">{data.connection.uniqueClients}</strong>
          </div>
        </div>
      </div>
    </section>
  );
};

const TrendChart: React.FC<{
  points: AnalyticsTrendPoint[];
  role: UserRole.ADMIN | UserRole.DESIGNER;
  period: 6 | 12;
  onPeriodChange: (period: 6 | 12) => void;
}> = ({ points, role, period, onPeriodChange }) => {
  const visible = points.slice(-period);
  const max = Math.max(...visible.flatMap((point) => role === UserRole.ADMIN ? [point.projects, point.registrations] : [point.projects]), 1);
  const pointPosition = (value: number, index: number) => {
    const x = visible.length === 1 ? 50 : (index / (visible.length - 1)) * 100;
    const y = 88 - (value / max) * 70;
    return { x, y };
  };
  const buildPoints = (key: 'projects' | 'registrations') => visible
    .map((point, index) => {
      const { x, y } = pointPosition(point[key], index);
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <section className="bg-white rounded-2xl border border-subtle shadow-sm p-5 md:p-6" aria-labelledby="analytics-trend-title">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-400">Динамика</p>
          <h2 id="analytics-trend-title" className="mt-1 vz-section-title text-brand-900">Новые проекты{role === UserRole.ADMIN ? ' и пользователи' : ''}</h2>
        </div>
        <div className="inline-flex self-start rounded-lg bg-brand-50 p-1" aria-label="Период графика">
          {([6, 12] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onPeriodChange(value)}
              className={`px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors ${period === value ? 'bg-white text-brand-900 shadow-sm' : 'text-brand-400 hover:text-brand-700'}`}
            >
              {value} мес.
            </button>
          ))}
        </div>
      </div>
      <div className="mt-5 flex h-44 sm:h-48" role="img" aria-label="График динамики по месяцам">
        <div className="relative w-7 shrink-0 text-[9px] tabular-nums text-brand-300" aria-hidden="true">
          <span className="absolute left-0 top-[18%] -translate-y-1/2">{max}</span>
          <span className="absolute left-0 top-[88%] -translate-y-1/2">0</span>
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="absolute inset-0 flex flex-col justify-between pointer-events-none" aria-hidden="true">
            {[0, 1, 2, 3].map((line) => <span key={line} className="block border-t border-dashed border-brand-100" />)}
          </div>
          <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={buildPoints('projects')} fill="none" stroke="#3F5B61" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
            {role === UserRole.ADMIN && (
              <polyline points={buildPoints('registrations')} fill="none" stroke="#C4A870" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
            )}
          </svg>
          {visible.map((point, index) => {
            const project = pointPosition(point.projects, index);
            const registration = pointPosition(point.registrations, index);
            return (
              <React.Fragment key={point.month}>
                <span
                  className="absolute h-2.5 w-2.5 rounded-full border-2 border-white bg-[#3F5B61] shadow-sm -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${project.x}%`, top: `${project.y}%` }}
                  title={`${monthLabel(point.month)}: ${point.projects} проектов`}
                  aria-hidden="true"
                />
                {point.projects > 0 && (
                  <span
                    className="absolute -translate-x-1/2 -translate-y-full pb-2 text-[10px] font-bold tabular-nums text-[#3F5B61]"
                    style={{ left: `${project.x}%`, top: `${project.y}%` }}
                    aria-hidden="true"
                  >
                    {point.projects}
                  </span>
                )}
                {role === UserRole.ADMIN && (
                  <span
                    className="absolute h-2.5 w-2.5 rounded-full border-2 border-white bg-[#C4A870] shadow-sm -translate-x-1/2 -translate-y-1/2"
                    style={{ left: `${registration.x}%`, top: `${registration.y}%` }}
                    title={`${monthLabel(point.month)}: ${point.registrations} регистраций`}
                    aria-hidden="true"
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex">
        <span className="w-7 shrink-0" aria-hidden="true" />
        <div className="grid min-w-0 flex-1 gap-1" style={{ gridTemplateColumns: `repeat(${Math.max(visible.length, 1)}, minmax(0, 1fr))` }}>
          {visible.map((point, index) => (
            <span key={point.month} className={`text-[9px] sm:text-[10px] text-brand-400 ${index === 0 ? 'text-left' : index === visible.length - 1 ? 'text-right' : 'text-center'}`}>
              {monthLabel(point.month)}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-brand-500">
        <span className="flex items-center gap-2"><i className="h-0.5 w-5 bg-[#3F5B61]" /> Проекты</span>
        {role === UserRole.ADMIN && <span className="flex items-center gap-2"><i className="h-0.5 w-5 bg-[#C4A870]" /> Пользователи</span>}
      </div>
      <div className="sr-only">
        {visible.map((point) => `${monthLabel(point.month)}: ${point.projects} проектов${role === UserRole.ADMIN ? `, ${point.registrations} регистраций` : ''}. `)}
      </div>
    </section>
  );
};

const DecisionsChart: React.FC<{ decisions: AnalyticsBreakdownItem[] }> = ({ decisions }) => {
  const total = decisions.reduce((sum, item) => sum + item.count, 0);
  return (
    <section className="bg-white rounded-2xl border border-subtle shadow-sm p-5 md:p-6" aria-labelledby="analytics-decisions-title">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-400">Согласования</p>
      <h2 id="analytics-decisions-title" className="mt-1 vz-section-title text-brand-900">Статусы файлов</h2>
      <div className="mt-7 flex h-3 rounded-full overflow-hidden bg-brand-50" aria-hidden="true">
        {decisions.map((item) => (
          <span key={item.id} style={{ width: `${total > 0 ? (item.count / total) * 100 : 0}%`, backgroundColor: decisionColors[item.id] || '#94A3B8' }} />
        ))}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4">
        {decisions.map((item) => (
          <div key={item.id}>
            <div className="flex items-center gap-2 text-[11px] text-brand-500">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: decisionColors[item.id] || '#94A3B8' }} />
              <span>{item.label}</span>
            </div>
            <strong className="block mt-1 text-2xl font-sans text-brand-900 tabular-nums">{formatNumber(item.count)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
};

export const WorkspaceAnalytics: React.FC<WorkspaceAnalyticsProps> = ({ role }) => {
  const navigate = useNavigate();
  const [data, setData] = useState<WorkspaceAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<6 | 12>(12);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const next = await fetchWorkspaceAnalytics();
      if (next.role !== role) throw new Error('Роль аналитики не совпадает с текущим кабинетом.');
      setData(next);
    } catch (loadError) {
      console.error('Analytics load failed:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Не удалось загрузить аналитику.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [role]);

  useEffect(() => { void load(); }, [load]);

  const stageLabels = useMemo(
    () => new Map((data?.stages || []).map((stage) => [stage.id, stage.label])),
    [data?.stages],
  );

  if (loading) {
    return (
      <ContentSkeleton kind="analytics" label="Загрузка аналитики" heading/>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-[45vh] flex items-center justify-center">
        <div className="max-w-md w-full bg-white border border-red-100 rounded-2xl p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto text-red-500" size={34} />
          <h2 className="mt-4 vz-section-title text-brand-900">Аналитика временно недоступна</h2>
          <p className="mt-2 text-sm text-brand-500">{error}</p>
          <button type="button" onClick={() => void load()} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-brand-800 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-brand-700">
            <RefreshCw size={14} /> Повторить
          </button>
        </div>
      </div>
    );
  }

  const completedShare = data.summary.totalProjects > 0
    ? (data.summary.completedProjects / data.summary.totalProjects) * 100
    : 0;

  return (
    <div className="mx-auto max-w-[1580px] space-y-5 md:space-y-6 animate-fade-in">
      <header className="rounded-2xl border border-[#30434A] bg-[#26343B] px-5 py-6 text-white md:px-7 md:py-7 overflow-hidden relative">
        <div className="absolute -right-20 -top-28 h-72 w-72 rounded-full border border-white/10" aria-hidden="true" />
        <div className="absolute -right-4 -top-10 h-44 w-44 rounded-full border border-white/10" aria-hidden="true" />
        <div className="relative flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div>
            <div className="flex items-center gap-2 text-[#D7C59E]">
              <BarChart3 size={15} />
              <span className="text-[10px] font-bold uppercase tracking-[0.22em]">{data.scopeLabel}</span>
            </div>
            <h1 className="vz-dashboard-title vz-analytics-title mt-3">Аналитика рабочего пространства</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/65">
              {role === UserRole.ADMIN
                ? 'Сводка по проектам, пользователям и операционным задачам сервиса.'
                : 'Состояние проектов, загрузка по этапам и точки, которые требуют внимания.'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-white/50">Обновлено в {timeFormat.format(new Date(data.generatedAt))}</span>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing}
              className="h-10 w-10 rounded-full border border-white/20 flex items-center justify-center text-white/75 hover:text-white hover:border-white/40 transition-colors disabled:opacity-50"
              title="Обновить аналитику"
              aria-label="Обновить аналитику"
            >
              <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </header>

      <div className={`grid gap-4 ${role === UserRole.ADMIN ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        <MetricCard label="Проекты в работе" value={data.summary.activeProjects} note={`из ${formatNumber(data.summary.totalProjects)} проектов`} icon={<FolderKanban size={20} />} tone="ink" />
        <MetricCard label="Завершено" value={data.summary.completedProjects} note={`${percentFormat.format(completedShare)}% портфеля`} icon={<CheckCircle2 size={20} />} tone="sage" />
        <MetricCard
          label={role === UserRole.ADMIN ? 'Дизайнеры' : 'Клиенты'}
          value={role === UserRole.ADMIN ? data.summary.designers : data.connection.uniqueClients}
          note={role === UserRole.ADMIN ? 'аккаунтов в сервисе' : 'подключены к проектам'}
          icon={<Users size={20} />}
          tone="sand"
        />
        <MetricCard
          label={role === UserRole.ADMIN ? 'Клиенты' : 'Ждут решения'}
          value={role === UserRole.ADMIN ? data.summary.clients : (data.decisions.find((item) => item.id === 'pending')?.count || 0)}
          note={role === UserRole.ADMIN ? `${formatNumber(data.connection.maxLinkedUsers)} пользователей подключили MAX` : 'файлов на согласовании'}
          icon={role === UserRole.ADMIN ? <UserCircle size={20} /> : <BellRing size={20} />}
          tone="clay"
        />
      </div>

      {role === UserRole.ADMIN && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-subtle bg-white px-5 py-4 flex items-center gap-4">
            <span className="h-10 w-10 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center"><ShieldAlert size={18} /></span>
            <div><strong className="text-2xl font-sans text-brand-900 tabular-nums">{data.operations.pendingDeletionRequests}</strong><p className="text-xs text-brand-400">запросов на удаление</p></div>
          </div>
          <div className="rounded-xl border border-subtle bg-white px-5 py-4 flex items-center gap-4">
            <span className="h-10 w-10 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center"><MessageCircle size={18} /></span>
            <div><strong className="text-2xl font-sans text-brand-900 tabular-nums">{data.operations.unreadSupportMessages}</strong><p className="text-xs text-brand-400">непрочитанных в поддержке</p></div>
          </div>
          <div className="rounded-xl border border-subtle bg-white px-5 py-4 flex items-center gap-4">
            <span className="h-10 w-10 rounded-full bg-red-50 text-red-700 flex items-center justify-center"><AlertCircle size={18} /></span>
            <div><strong className="text-2xl font-sans text-brand-900 tabular-nums">{data.summary.blockedProfiles}</strong><p className="text-xs text-brand-400">заблокированных аккаунтов</p></div>
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.75fr)]">
        <StageChart stages={data.stages} />
        <ConnectionChart data={data} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(380px,0.85fr)]">
        <TrendChart points={data.trend} role={role} period={period} onPeriodChange={setPeriod} />
        <DecisionsChart decisions={data.decisions} />
      </div>

      <div className={`grid gap-5 ${role === UserRole.ADMIN ? 'xl:grid-cols-[1.2fr_0.8fr]' : ''}`}>
        <section className="bg-white rounded-2xl border border-subtle shadow-sm overflow-hidden" aria-labelledby="analytics-attention-title">
          <div className="px-5 py-5 md:px-6 border-b border-subtle">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-400">Фокус</p>
            <h2 id="analytics-attention-title" className="mt-1 vz-section-title text-brand-900">Проекты, требующие внимания</h2>
          </div>
          {data.attentionProjects.length === 0 ? (
            <div className="p-10 text-center text-sm text-brand-400">Активных проектов пока нет.</div>
          ) : (
            <div className="divide-y divide-brand-100">
              {data.attentionProjects.map((project) => (
                <button
                  key={project.id}
                  type="button"
                  onClick={() => navigate(`/project/${project.id}`)}
                  className="w-full px-5 py-4 md:px-6 text-left hover:bg-brand-50/70 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <strong className="block text-sm text-brand-900 truncate group-hover:text-brand-700">{project.name}</strong>
                      <span className="mt-1 block text-xs text-brand-400">{stageLabels.get(project.stageId) || project.stageId} · {project.clientConnected ? 'клиент подключён' : 'клиент не подключён'}</span>
                    </div>
                    <div className="text-right shrink-0">
                      <strong className="text-sm text-brand-900 tabular-nums">{project.progress}%</strong>
                      {project.pendingDecisions > 0 && <span className="block mt-1 text-[10px] font-semibold text-amber-700">{project.pendingDecisions} ждут решения</span>}
                    </div>
                  </div>
                  <div className="mt-3 h-1.5 rounded-full bg-brand-100 overflow-hidden"><span className="block h-full rounded-full bg-[#789087]" style={{ width: `${project.progress}%` }} /></div>
                </button>
              ))}
            </div>
          )}
        </section>

        {role === UserRole.ADMIN && (
          <section className="bg-white rounded-2xl border border-subtle shadow-sm overflow-hidden" aria-labelledby="analytics-designers-title">
            <div className="px-5 py-5 md:px-6 border-b border-subtle">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-400">Команда</p>
              <h2 id="analytics-designers-title" className="mt-1 vz-section-title text-brand-900">Загрузка дизайнеров</h2>
            </div>
            {data.topDesigners.length === 0 ? (
              <div className="p-10 text-center text-sm text-brand-400">Дизайнеров пока нет.</div>
            ) : (
              <div className="divide-y divide-brand-100">
                {data.topDesigners.map((designer) => (
                  <div key={designer.id} className="px-5 py-4 md:px-6 flex items-center justify-between gap-4">
                    <div className="min-w-0"><strong className="block text-sm text-brand-900 truncate">{designer.name}</strong><span className="text-xs text-brand-400">{designer.completedProjects} завершено · {designer.connectedProjects} с клиентом</span></div>
                    <div className="text-right shrink-0"><strong className="text-xl font-sans text-brand-900 tabular-nums">{designer.activeProjects}</strong><span className="block text-[10px] text-brand-400 uppercase tracking-wider">в работе</span></div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
