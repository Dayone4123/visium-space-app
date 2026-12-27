import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bell, CheckCheck, ClipboardCheck, FileText, MessageCircle, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabase';
import { RequiredAction, User } from '../types';
import { fetchProjectOptions } from '../services/dataService';
import { requiredActionKey, requiredActionPath } from '../services/fileReviewService';
import { useRequiredActions } from '../services/useRequiredActions';

type AppNotification = {
  id: string;
  recipient_user_id: string;
  category: string;
  title: string;
  message: string;
  project_id: string | null;
  tab: string | null;
  file_id: string | null;
  file_version_id: string | null;
  focus: string | null;
  item_names: string[];
  read_at: string | null;
  created_at: string;
};

const formatDate = (value: string) => new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
}).format(new Date(value));

const iconFor = (category: string) => {
  if (category === 'CHAT' || category === 'SUPPORT' || category === 'COMMENT') return MessageCircle;
  return FileText;
};

export const NotificationCenter: React.FC<{ user: User }> = ({ user }) => {
  const userId = user.id;
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<'actions' | 'events'>('events');
  const [projectFilter, setProjectFilter] = useState('');
  const [actionFilter, setActionFilter] = useState<RequiredAction['actionType'] | ''>('');
  const { actions, loading: actionsLoading, error: actionsError } = useRequiredActions(userId);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [projectNames, setProjectNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [eventsError, setEventsError] = useState(false);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState(false);

  const unread = useMemo(() => items.reduce((count, item) => count + (item.read_at ? 0 : 1), 0), [items]);

  useEffect(() => {
    let active = true;
    let sequence = 0;
    setProjectNames({}); setProjectsLoading(true); setProjectsError(false);
    setOpen(false); setProjectFilter(''); setActionFilter('');
    const load = async () => {
      if (!active) return;
      const request = ++sequence;
      try {
        const projects = await fetchProjectOptions(user.id, user.role, user.email, user.organizationId);
        if (active && request === sequence) {
          setProjectNames(Object.fromEntries(projects.map(project => [project.id, project.name])));
          setProjectsError(false);
        }
      } catch {
        if (active && request === sequence) { setProjectNames({}); setProjectsError(true); }
      } finally { if (active && request === sequence) setProjectsLoading(false); }
    };
    const reload = () => { void load(); };
    void load();
    const channel = supabase.channel(`attention-projects:${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, reload)
      .subscribe(status => { if (status === 'SUBSCRIBED') reload(); });
    const poll = setInterval(reload, 60000);
    window.addEventListener('focus', reload); window.addEventListener('online', reload); window.addEventListener('vizium:refresh-attention', reload);
    window.addEventListener('vizium:open-actions', reload);
    return () => {
      active = false; sequence++; clearInterval(poll);
      window.removeEventListener('focus', reload); window.removeEventListener('online', reload); window.removeEventListener('vizium:refresh-attention', reload);
      window.removeEventListener('vizium:open-actions', reload);
      void supabase.removeChannel(channel);
    };
  }, [user.id, user.role, user.email, user.organizationId]);
  useEffect(() => {
    let active = true;
    let loadSequence = 0;
    setItems([]); setLoading(true); setEventsError(false);
    const load = async () => {
      const request = ++loadSequence;
      const { data, error } = await supabase
        .from('app_notifications')
        .select('id, recipient_user_id, category, title, message, project_id, tab, file_id, file_version_id, focus, item_names, read_at, created_at')
        .eq('recipient_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!active || request !== loadSequence) return;
      if (!error && data) {
        const notifications = data as AppNotification[];
        setItems(notifications);

      }
      setEventsError(!!error);
      setLoading(false);
    };
    void load();

    const reload = () => { if (active) void load(); };
    const channel = supabase.channel(`app-notifications:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_notifications', filter: `recipient_user_id=eq.${userId}` }, reload)
      .subscribe(status => { if (status === 'SUBSCRIBED') reload(); });
    const poll = setInterval(reload, 60000);
    window.addEventListener('focus', reload); window.addEventListener('online', reload); window.addEventListener('vizium:refresh-attention', reload);
    return () => {
      active = false; loadSequence++; clearInterval(poll);
      window.removeEventListener('focus', reload); window.removeEventListener('online', reload); window.removeEventListener('vizium:refresh-attention', reload);
      void supabase.removeChannel(channel);
    };
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => {
    const showActions = (event: Event) => {
      const detail = (event as CustomEvent<{ projectId?: string }>).detail;
      setProjectFilter(detail?.projectId || ''); setActionFilter(''); setSection('actions'); setOpen(true);
    };
    window.addEventListener('vizium:open-actions', showActions);
    return () => window.removeEventListener('vizium:open-actions', showActions);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const visibleActions = actions.filter(action => (!projectFilter || action.projectId === projectFilter) && (!actionFilter || action.actionType === actionFilter));
  const visibleEvents = items.filter(item => !projectFilter || item.project_id === projectFilter);
  const actionProjects = Object.fromEntries(actions.map(action => [action.projectId, action.projectName || 'Проект']));
  const filterProjects = { ...projectNames, ...actionProjects };

  const visibleUnread = visibleEvents.filter(item => !item.read_at).length;
  const countableActions = actions.filter(action => !actionFilter || action.actionType === actionFilter);
  const projectAttentionCounts: Record<string, number> = {};
  if (section === 'actions') {
    for (const action of countableActions) projectAttentionCounts[action.projectId] = (projectAttentionCounts[action.projectId] || 0) + 1;
  } else {
    for (const item of items) if (!item.read_at && item.project_id) projectAttentionCounts[item.project_id] = (projectAttentionCounts[item.project_id] || 0) + 1;
  }
  const attentionTotal = section === 'actions' ? countableActions.length : unread;
  const countsReady = section === 'actions' ? !actionsLoading && !actionsError : !loading && !eventsError;
  const openAction = (action: RequiredAction) => { setOpen(false); navigate(requiredActionPath(action)); };

  const markRead = async (ids: string[]) => {
    if (!ids.length) return;
    const readAt = new Date().toISOString();
    const { error } = await supabase.from('app_notifications').update({ read_at: readAt }).in('id', ids).eq('recipient_user_id', userId);
    if (error) { toast.error('Не удалось отметить события прочитанными'); return; }
    setItems(current => current.map(item => ids.includes(item.id) ? { ...item, read_at: readAt } : item));
  };
  const openItem = async (item: AppNotification) => {
    if (!item.read_at) await markRead([item.id]);
    setOpen(false);
    if (!item.project_id) return;
    const params = new URLSearchParams();
    if (item.tab) params.set('tab', item.tab);
    if (item.file_id) params.set('material', item.file_id);
    if (item.file_version_id) params.set('version', item.file_version_id);
    if (item.focus) params.set('focus', item.focus);
    navigate(`/project/${item.project_id}${params.size ? `?${params.toString()}` : ''}`);
  };

  const clearAll = async () => {
    if (!items.length || clearing) return;
    setClearing(true);
    const previous = items;
    setItems([]);
    const { error } = await supabase.rpc('clear_own_app_notifications');
    if (error) {
      setItems(previous);
      toast.error('Не удалось очистить уведомления');
    }
    setClearing(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button ref={triggerRef} type="button" onClick={() => {
        if (!open) { window.dispatchEvent(new Event('vizium:refresh-attention')); setSection(actions.length ? 'actions' : 'events'); setProjectFilter(''); setActionFilter(''); }
        setOpen(value => !value);
      }} className="vz-notification-trigger relative flex h-[44px] w-[44px] items-center justify-center rounded-full border border-brand-100 text-brand-600 hover:bg-brand-50 hover:text-brand-900 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700"
        aria-label={`Центр внимания: действий ${actions.length}, непрочитанных событий ${unread}`} aria-expanded={open} title={`Действий: ${actions.length}; непрочитанных событий: ${unread}`}>
        <Bell size={17} />
        {(actions.length > 0 || unread > 0) && <span className={`absolute -right-1 -top-1 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full text-white text-[9px] font-bold flex items-center justify-center ${actions.length ? 'bg-amber-600' : 'bg-red-500'}`}>{Math.max(actions.length || unread, 0) > 99 ? '99+' : actions.length || unread}</span>}
      </button>
      {open && <div className="vz-attention-surface fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[4.25rem] sm:top-11 z-[1400] sm:w-[27rem] max-h-[calc(100dvh-6rem)] flex flex-col overflow-hidden rounded-xl border border-brand-100 bg-white shadow-2xl" role="dialog" aria-label="Центр внимания">
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-4 pb-3">
          <div><p className="text-sm font-semibold text-brand-900">Центр внимания</p><p className="mt-0.5 text-xs text-brand-500">Решения, замечания и события проектов</p></div>
          <button type="button" onClick={() => { setOpen(false); triggerRef.current?.focus(); }} className="rounded-lg p-2 text-brand-400 hover:bg-brand-50 hover:text-brand-900" aria-label="Закрыть центр внимания"><X size={17} /></button>
        </div>
        <div className="flex shrink-0 gap-1 border-b border-brand-100 px-4" role="tablist" aria-label="Раздел центра внимания">
          {(['actions', 'events'] as const).map(tab => <button key={tab} type="button" role="tab" aria-selected={section === tab} aria-controls={`attention-${tab}`} id={`attention-tab-${tab}`} onClick={() => setSection(tab)} onKeyDown={event => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault(); setSection(tab === 'actions' ? 'events' : 'actions');
              (event.currentTarget.parentElement?.querySelector(`#attention-tab-${tab === 'actions' ? 'events' : 'actions'}`) as HTMLButtonElement | null)?.focus();
            }
          }} className={`flex flex-1 items-center justify-center gap-2 border-b-2 px-2 py-3 text-sm font-medium transition-colors ${section === tab ? 'border-brand-900 text-brand-900' : 'border-transparent text-brand-400 hover:text-brand-700'}`}>
            {tab === 'actions' ? <ClipboardCheck size={15} /> : <Bell size={15} />}{tab === 'actions' ? 'Действия' : 'События'}<span className={`rounded-md px-1.5 text-[11px] ${tab === 'actions' && actions.length ? 'bg-amber-100 text-amber-800' : 'bg-brand-50 text-brand-500'}`}>{tab === 'actions' ? actions.length : unread}</span>
          </button>)}
        </div>
        <div className="shrink-0 space-y-2 border-b border-brand-100 bg-brand-50/40 px-4 py-3">
          {projectsError && <p role="alert" className="text-xs text-red-700">Не удалось загрузить список проектов. Повторим при восстановлении связи.</p>}
          <label className="block"><span className="sr-only">{section === 'actions' ? 'Проект и количество действий' : 'Проект и количество непрочитанных событий'}</span><select value={projectFilter} onChange={event => setProjectFilter(event.target.value)} className="w-full rounded-lg border border-brand-200 bg-white px-3 py-2 text-xs text-brand-700"><option value="">{projectsLoading ? 'Загружаем проекты…' : "Все проекты"}{!projectsLoading && countsReady ? " · " + attentionTotal : ''}</option>{Object.entries(filterProjects).map(([id, name]) => <option key={id} value={id}>{name}{countsReady ? " · " + (projectAttentionCounts[id] || 0) : ""}</option>)}</select></label>
          {section === 'actions' ? <>
            <label className="block"><span className="sr-only">Тип действия</span><select value={actionFilter} onChange={event => setActionFilter(event.target.value as RequiredAction['actionType'] | '')} className="w-full rounded-lg border border-brand-200 bg-white px-3 py-2 text-xs text-brand-700"><option value="">Все действия</option><option value="OPEN_REMARK">Замечания</option><option value="MATERIAL_REVIEW">Согласования</option><option value="QUESTIONNAIRE">Бриф</option></select></label>
            <p className="text-[11px] leading-relaxed text-brand-500">Исчезнут после выполнения. Открытие списка или очистка событий их не закрывает.</p>
          </> : <div className="flex items-center justify-between gap-2"><span className="text-[11px] text-brand-500">Последние 50 событий · непрочитано {visibleUnread}{projectFilter ? " · всего " + unread : ""}</span><span className="flex gap-1">
            {visibleUnread > 0 && <button type="button" onClick={() => void markRead(visibleEvents.filter(item => !item.read_at).map(item => item.id))} className="rounded p-1.5 text-brand-500 hover:bg-brand-100" title="Прочитать события в выбранном списке" aria-label="Отметить показанные события прочитанными"><CheckCheck size={16} /></button>}
            {items.length > 0 && <button type="button" disabled={clearing} onClick={() => void clearAll()} className="rounded p-1.5 text-brand-400 hover:text-red-600 disabled:opacity-50" title="Очистить все события; действия останутся" aria-label="Очистить все события"><Trash2 size={15} /></button>}
          </span></div>}
        </div>
        <div className="min-h-0 max-h-[min(60dvh,32rem)] overflow-y-auto overscroll-contain" role="tabpanel" id={`attention-${section}`} aria-labelledby={`attention-tab-${section}`}>
          {section === 'actions' ? (
            actionsLoading ? <p className="p-6 text-center text-sm text-brand-400">Проверяем действия…</p> : actionsError ? <div role="alert" className="p-6 text-sm text-brand-600">Не удалось проверить действия. <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('vizium:open-actions', { detail: { projectId: projectFilter || undefined } }))} className="underline">Повторить</button></div> : !visibleActions.length ? <div className="p-8 text-center"><ClipboardCheck size={25} className="mx-auto mb-3 text-brand-300" /><p className="text-sm font-medium text-brand-800">{actions.length ? 'По этому фильтру действий нет' : 'Обязательных действий нет'}</p><p className="mt-1 text-xs text-brand-500">События и сообщения доступны в соседней вкладке.</p></div> : visibleActions.map(action => <button key={requiredActionKey(action)} type="button" onClick={() => openAction(action)} className="flex w-full items-start gap-3 border-b border-brand-100 px-4 py-4 text-left transition-colors hover:bg-amber-50 focus-visible:bg-amber-50">
              <span className="mt-0.5 rounded-lg bg-amber-50 p-2 text-amber-700">{action.actionType === 'OPEN_REMARK' ? <MessageCircle size={16} /> : action.actionType === 'MATERIAL_REVIEW' ? <FileText size={16} /> : <ClipboardCheck size={16} />}</span>
              <span className="min-w-0 flex-1"><span className="block text-[11px] font-medium text-brand-500">{action.projectName || 'Проект'}</span><span className="mt-0.5 block text-sm font-semibold text-brand-900">{action.title}</span><span className="mt-1 block break-words text-xs leading-relaxed text-brand-600">{action.detail}</span>{action.requiredSince && <span className="mt-2 block text-[10px] text-brand-400">{formatDate(action.requiredSince)}</span>}</span><ArrowRight size={16} className="mt-1 shrink-0 text-brand-400" />
            </button>)
          ) : eventsError ? <p role="alert" className="p-6 text-sm text-brand-600">Не удалось загрузить события. Повторим проверку при восстановлении связи.</p> : loading ? <p className="p-6 text-center text-sm text-brand-400">Загрузка…</p> : !visibleEvents.length ? <div className="p-8 text-center"><Bell size={24} className="mx-auto mb-3 text-brand-200" /><p className="text-sm font-medium text-brand-700">Событий пока нет</p><p className="mt-1 text-xs text-brand-400">Здесь появятся изменения по проектам и обращениям.</p></div> : visibleEvents.map(item => {
            const Icon = iconFor(item.category);
            return <button key={item.id} type="button" onClick={() => void openItem(item)} className={`w-full border-b border-brand-50 px-4 py-3 text-left transition-colors hover:bg-brand-50 ${item.read_at ? 'bg-white' : 'bg-amber-50/50'}`}>
              <span className="flex items-start gap-3"><span className="mt-0.5 rounded-lg bg-brand-50 p-2 text-brand-600"><Icon size={15} /></span><span className="min-w-0 flex-1"><span className="flex items-start gap-2"><span className="flex-1 text-sm font-semibold leading-snug text-brand-900">{item.title}</span>{!item.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-red-500" />}</span>
                {item.project_id && projectNames[item.project_id] && <span className="mt-0.5 block truncate text-xs font-medium text-brand-700">{projectNames[item.project_id]}</span>}
                {!!item.item_names?.length && <span className="mt-0.5 block truncate text-xs text-brand-500">{item.item_names.join(', ')}</span>}{item.message && <span className="mt-0.5 block text-xs text-brand-500">{item.message}</span>}<span className="mt-2 block text-[10px] text-brand-400">{formatDate(item.created_at)}</span>
              </span></span>
            </button>;
          })}
        </div>
      </div>}
    </div>
  );
};