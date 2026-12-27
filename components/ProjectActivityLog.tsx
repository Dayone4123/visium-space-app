import { ContentSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useMemo, useState, useRef } from 'react';
import { Download, History, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { ActivityLog, Project } from '../types';
import { supabase } from '../services/supabase';
import { buildActivityLogCsv } from '../services/activityLogExport';
import { Avatar } from './Avatar';
import { fetchProjectActivityLogs } from '../services/activityLogService';
import { openFileApprovalCertificate } from '../services/fileApprovalCertificate';
import {
  ActivityEventFilter,
  activityDotClass,
  describeActivity,
  formatActivityTime,
  matchesEventFilter,
} from '../services/activityLogLabels';

interface ProjectActivityLogProps {
  projectId: string;
  project?: Project;
}

const actorFallback = 'Участник';

export const ProjectActivityLog: React.FC<ProjectActivityLogProps> = ({ projectId, project }) => {
  const activeProject = useRef(projectId);
  activeProject.current = projectId;
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState('all');
  const [eventFilter, setEventFilter] = useState<ActivityEventFilter>('all');
  const [certificateLoading, setCertificateLoading] = useState<string | null>(null);

  const downloadCertificate = async (row: ActivityLog) => {
    const version = Number(row.details.approvalVersion);
    if (!row.entityId || !Number.isSafeInteger(version) || version < 1) return;
    setCertificateLoading(row.id);
    try {
      await openFileApprovalCertificate(row.entityId, version);
    } catch {
      toast.error('Не удалось сформировать PDF-подтверждение');
    } finally {
      setCertificateLoading(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    let sequence = 0;
    const load = async (initial = false) => {
      const request = ++sequence;
      if (initial) { setLoading(true); setLogs([]); }
      try {
        const rows = await fetchProjectActivityLogs(projectId);
        if (!cancelled && request === sequence) {
          setLogs(current => initial ? rows : [...new Map([...current, ...rows].map(row => [row.id, row])).values()].sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)));
          if (initial) setHasOlder(rows.length === 1000);
          setError(null);
        }
      } catch {
        if (!cancelled && request === sequence) setError('Не удалось обновить журнал. Повторим загрузку автоматически.');
      } finally {
        if (!cancelled && request === sequence) setLoading(false);
      }
    };
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    void load(true);
    const channel = supabase.channel(`project-journal:${projectId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity_logs', filter: `project_id=eq.${projectId}` }, refresh)
      .subscribe();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      void supabase.removeChannel(channel);
    };
  }, [projectId]);

  const loadOlder = async () => {
    if (loadingOlder || !logs.length) return;
    setLoadingOlder(true);
    const scope = projectId;
    try {
      const older = await fetchProjectActivityLogs(scope, logs[logs.length - 1]);
      if (activeProject.current !== scope) return;
      setLogs(current => [...new Map([...current, ...older].map(row => [row.id, row])).values()].sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)));
      setHasOlder(older.length === 1000);
    } catch { toast.error('Не удалось загрузить более ранние записи'); }
    finally { setLoadingOlder(false); }
  };
  const exportJournal = async () => {
    if (exporting) return;
    setExporting(true);
    const scope = projectId;
    try {
      const all: ActivityLog[] = [];
      let cursor: ActivityLog | undefined;
      while (true) {
        const page = await fetchProjectActivityLogs(scope, cursor);
        if (activeProject.current !== scope) return;
        all.push(...page);
        if (page.length < 1000) break;
        cursor = page[page.length - 1];
      }
      const blob = new Blob([buildActivityLogCsv(all)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = 'Журнал-проекта.csv';
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error('Не удалось выгрузить журнал'); }
    finally { setExporting(false); }
  };

  const timeline = useMemo(() => {
    const hasCreate = logs.some((row) => row.action === 'CREATE_PROJECT');
    if (hasCreate || !project?.createdAt) return logs;
    const created: ActivityLog = {
      id: `created:${project.id}`,
      organizationId: project.organizationId,
      projectId: project.id,
      userId: project.designerId,
      action: 'CREATE_PROJECT',
      entityType: 'PROJECT',
      entityId: project.id,
      details: { name: project.name },
      createdAt: project.createdAt,
      actor: project.designer
        ? {
            id: project.designer.id || project.designerId,
            name: project.designer.name || actorFallback,
            avatarUrl: project.designer.avatarUrl,
          }
        : { id: project.designerId, name: actorFallback },
    };
    return [...logs, created].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [logs, project]);

  const people = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of timeline) {
      if (row.userId) map.set(row.userId, row.actor?.name || actorFallback);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'ru'));
  }, [timeline]);

  const visible = timeline.filter((row) => {
    if (userId !== 'all' && row.userId !== userId) return false;
    return matchesEventFilter(row.action, eventFilter);
  });

  return (
    <div className="animate-fade-in">
      <div className="mb-8 border-b border-subtle pb-4">
        <h2 className="vz-project-section-title mb-1">Журнал работы</h2>
        <p className="text-sm text-brand-500">
          Бриф, этапы, загрузки, открытия файлов, утверждения, корректировки и удаления. От новых к старым.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-8">
        <label className="flex-1 min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">Участник</span>
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="w-full bg-white border border-brand-200 rounded-lg p-2.5 text-sm text-brand-900 outline-none focus:ring-1 focus:ring-brand-900"
          >
            <option value="all">Все участники</option>
            {people.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </label>
        <label className="flex-1 min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-widest text-brand-400 mb-1.5">События</span>
          <select
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value as ActivityEventFilter)}
            className="w-full bg-white border border-brand-200 rounded-lg p-2.5 text-sm text-brand-900 outline-none focus:ring-1 focus:ring-brand-900"
          >
            <option value="all">Все события</option>
            <option value="project">Проект и разделы</option>
            <option value="communication">Сообщения и замечания</option>
            <option value="stages">Этапы работы</option>
            <option value="brief">Бриф</option>
            <option value="uploads">Загрузки</option>
            <option value="decisions">Утверждения и правки</option>
            <option value="views">Файлы и ознакомление</option>
            <option value="deletions">Удаления</option>
          </select>
        </label>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void exportJournal()} disabled={exporting} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-brand-200 px-3 text-sm disabled:opacity-50"><Download size={16} />{exporting ? 'Выгружаем…' : 'Выгрузить полный журнал CSV'}</button>
        <p className="text-xs text-brand-500 max-w-2xl">Время регистрации хранится на сервере. Открытие и показ страницы не доказывают прочтение; ознакомление и решения фиксируются отдельно. CSV содержит весь доступный журнал без выбранных фильтров.</p>
      </div>
      {error && <p className="mb-4 text-sm text-red-700">{error}</p>}
      {loading ? (
        <ContentSkeleton kind="rows" label="Загрузка журнала" count={3}/>
      ) : visible.length === 0 ? (
        <div className="text-center py-16 text-brand-400 bg-white/50 border border-subtle rounded-xl">
          <History className="mx-auto mb-3 opacity-20" size={40} />
          <p className="text-sm">Пока нет записей с такими фильтрами.</p>
        </div>
      ) : (
        <ol className="relative border-l border-brand-200 ml-3 space-y-2">
          {visible.map((row) => {
            const copy = describeActivity(row.action, row.entityType, row.details);
            return (
              <li key={row.id} className="ml-6">
                <span className={`absolute -left-[4px] mt-3 h-2 w-2 rounded-full ring-4 ring-[#f9f8f7] ${activityDotClass(row.action)}`} />
                <div className="bg-white border border-subtle rounded-lg px-3 py-2">
                  <div className="flex items-start gap-2.5">
                    <Avatar url={row.actor?.avatarUrl} name={row.actor?.name} ownerId={row.actor?.id || row.userId} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="text-sm font-medium text-brand-900 truncate">{row.actor?.name || (row.userId ? actorFallback : 'Система')}</p>
                        <p className="text-[11px] text-brand-400 shrink-0 tabular-nums">
                          {formatActivityTime(row.createdAt)}
                        </p>
                      </div>
                      <p className="text-sm text-brand-700 leading-snug">{copy.title}</p>
                      {copy.detail && (
                        <p className="text-xs text-brand-400 break-words leading-snug">{copy.detail}</p>
                      )}
                      {row.entityType === 'FILE' && Number(row.details.approvalVersion) > 0 && (
                        <button type="button" onClick={() => void downloadCertificate(row)}
                          disabled={certificateLoading === row.id}
                          className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-900 disabled:opacity-50">
                          {certificateLoading === row.id ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                          PDF-подтверждение
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {hasOlder && <button type="button" disabled={loadingOlder} onClick={() => void loadOlder()} className="mt-5 min-h-11 rounded-lg border border-brand-200 px-4 text-sm disabled:opacity-50">{loadingOlder ? 'Загружаем…' : 'Загрузить более ранние записи'}</button>}
    </div>
  );
};
