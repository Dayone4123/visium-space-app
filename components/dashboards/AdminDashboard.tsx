
import { ContentSkeleton } from '../ui/LoadingSkeleton';
import React, { useState, useEffect, useRef } from 'react';
import { User, Project, UserRole, ChatMessage, DeletionRequest, DeletionArchive } from '../../types';
import {
   fetchProjects,
   fetchUsersByRole,
   fetchMessages,
   subscribeToMessages,
   applyChatRealtime,
   fetchSupportThreads,
   blockUser,
   fetchSupportMessages,
   subscribeToSupportMessages,
   sendSupportMessage,
   fetchDeletionRequests,
   updateDeletionRequestStatus,
   archiveAndExecuteDeletion,
   archiveAndExecuteAdminDeletion,
   fetchDeletionArchives,
   fetchUnreadSupportCounts,
   acknowledgeAdminSupportThread,
   SupportThreadInfo,
   deleteSupportThread,
   logAdminAudit,
   requestSupportTelegramNotify,
   requestDeletionRequestResolvedTelegramNotify,
   dismissOwnBetaNotice,
} from '../../services/dataService';
import { claimDeletionAttempt, deletionSourceMissingNote, describeDeletionArchiveOutcome } from '../../services/userDeletionResume';
import { executeProjectDeletion, listProjectDeletionJobs } from '../../services/projectDeletionService';
import {
   ProjectDeletionClientError,
   ProjectDeletionJob,
   errorLabel,
   isActivePollStatus,
   isFinalSuccess,
   projectRemovedFromWorkspace,
   statusLabel,
} from '../../services/projectDeletionFlow';
import { ProjectDeletionJobs } from '../admin/ProjectDeletionJobs';
import { WorkspaceAnalytics } from '../analytics/WorkspaceAnalytics';
import { Modal } from '../Modal';
import { DesignerBetaNotice } from '../DesignerBetaNotice';
import { HScrollTabs } from '../HScrollTabs';
import { MobileServiceMenu } from '../AppHeader';
import { useAdaptiveCabinetHeader } from './useAdaptiveCabinetHeader';
import { DeletionArchivePanel } from '../DeletionArchivePanel';
import { ProjectWorkspace } from './ProjectWorkspace';
import { ProjectCard } from '../ProjectCard';
import { Chat } from '../Chat';
import { Avatar } from '../Avatar';
import { LegalConsentTable } from '../admin/LegalConsentTable';
import { CreateProjectModal } from '../CreateProjectModal';
import { supabase } from '../../services/supabase';
import { ArrowLeft, Mail, Phone, MapPin, ChevronRight, X, LifeBuoy, MessageCircle, Trash2, Calendar, User as UserIcon, ShieldCheck, Plus, UserMinus, Ban, Users, FolderOpen, Menu, BarChart3 } from 'lucide-react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { matchesSearch, SearchInput } from '../SearchInput';

interface AdminDashboardProps {
   currentUser: User;
   onLogout: () => void;
   onOpenProfile: () => void;
   onOpenSupport: () => void;
   onOpenKnowledge: (docId?: number) => void;
}

type AdminTab = 'ANALYTICS' | 'DESIGNERS' | 'CLIENTS' | 'PROJECTS' | 'SUPPORT' | 'LEGAL' | 'DELETION_REQUESTS';
type AdminSort = 'AREA_ASC' | 'AREA_DESC' | 'NAME' | 'NEWEST' | 'OLDEST';
const ADMIN_TABS = [
   { id:'DESIGNERS', label:'Дизайнеры', Icon:UserIcon },
   { id:'CLIENTS', label:'Клиенты', Icon:Users },
   { id:'PROJECTS', label:'Проекты', Icon:FolderOpen },
   { id:'SUPPORT', label:'Поддержка', Icon:MessageCircle },
   { id:'LEGAL', label:'Реестр согласий', Icon:ShieldCheck },
   { id:'DELETION_REQUESTS', label:'Удаления', Icon:Trash2 },
   { id:'ANALYTICS', label:'Аналитика', Icon:BarChart3 },
] as const;
const adminRoleLabel = (role?: string) => role === UserRole.DESIGNER ? 'Дизайнер' : role === UserRole.CLIENT ? 'Клиент' : role === UserRole.ADMIN ? 'Администратор' : role || '—';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ currentUser, onLogout, onOpenProfile, onOpenSupport, onOpenKnowledge }) => {
   const navigate = useNavigate();
   const location = useLocation();
   const [searchParams] = useSearchParams();

   // Data
   const [projectsList, setProjectsList] = useState<Project[]>([]);
   const [designers, setDesigners] = useState<User[]>([]);
   const [clients, setClients] = useState<User[]>([]);
   const [supportThreads, setSupportThreads] = useState<SupportThreadInfo[]>([]);
   const [guestUsers, setGuestUsers] = useState<User[]>([]);
   const [deletionRequests, setDeletionRequests] = useState<DeletionRequest[]>([]);
   const [deletionJobs, setDeletionJobs] = useState<ProjectDeletionJob[]>([]);
   const [deletionJobsError, setDeletionJobsError] = useState(false);
   const [runningJobId, setRunningJobId] = useState<string | null>(null);
   const [projectConfirm, setProjectConfirm] = useState<null | { kind: 'direct'; project: Project } | { kind: 'request'; request: DeletionRequest }>(null);
   const deletionAbort = useRef<AbortController | null>(null);
   const deletionInFlight = useRef(false);
   const [deletionArchives, setDeletionArchives] = useState<DeletionArchive[]>([]);
   const [openArchiveKey, setOpenArchiveKey] = useState<string | null>(null);
   const [betaHidden, setBetaHidden] = useState(currentUser.betaNoticeOptOut === true);
   const [supportReadError, setSupportReadError] = useState(false);
   const [supportRefreshError, setSupportRefreshError] = useState(false);
   const [unreadSupportCounts, setUnreadSupportCounts] = useState<Record<string, number>>({});

   useEffect(() => {
      if (currentUser.betaNoticeOptOut) setBetaHidden(true);
   }, [currentUser.betaNoticeOptOut]);

   const dismissBetaNotice = async (permanently: boolean) => {
      setBetaHidden(true);
      if (!permanently) return;
      try {
         await dismissOwnBetaNotice();
      } catch {
         toast.error('Не удалось сохранить настройку');
      }
   };

   // View State
   const [adminTab, setAdminTab] = useState<AdminTab>('DESIGNERS');
   const [moreOpen,setMoreOpen] = useState(false);
   const scrollRef = useRef<HTMLDivElement>(null);
   useEffect(()=>{const mq=window.matchMedia('(min-width:768px)');const sync=()=>{if(mq.matches)setMoreOpen(false);};mq.addEventListener('change',sync);return()=>mq.removeEventListener('change',sync);},[]);
   useEffect(()=>{if(scrollRef.current)scrollRef.current.scrollTop=0;},[adminTab]);
   const [adminSort, setAdminSort] = useState<AdminSort>('NEWEST');
   const [searchQueries, setSearchQueries] = useState<Record<'DESIGNERS' | 'CLIENTS' | 'PROJECTS', string>>({ DESIGNERS: '', CLIENTS: '', PROJECTS: '' });
   const [deletionHistoryQuery, setDeletionHistoryQuery] = useState('');
   const [deletionHistoryType, setDeletionHistoryType] = useState<'ALL' | 'PROJECT' | 'CLIENT' | 'DESIGNER'>('ALL');
   const [deletionBusyKey, setDeletionBusyKey] = useState<string | null>(null);
   const [selectedUser, setSelectedUser] = useState<User | null>(null);
   const [userViewMode, setUserViewMode] = useState<'PROJECTS' | 'CHAT_SELECT'>('PROJECTS');

   // Chat specifics
   const [adminChatProjectId, setAdminChatProjectId] = useState<string | null>(null);
   const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
   const [hasOlderProjectMessages, setHasOlderProjectMessages] = useState(false);
   const [loadingOlderProjectMessages, setLoadingOlderProjectMessages] = useState(false);

   // Support Tab State (Browser-like tabs)
   const [openSupportTabs, setOpenSupportTabs] = useState<User[]>([]);
   const [activeSupportTabId, setActiveSupportTabId] = useState<string | null>(null);

   // Create Project Modal
   const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);

   const urlProjectId = location.pathname.startsWith('/project/') ? location.pathname.split('/')[2] : null;

   const [refreshKey, setRefreshKey] = useState(0);
   const [listStatus, setListStatus] = useState<'loading' | 'ready' | 'error'>('loading');
   useEffect(() => {
      let disposed = false;
      setListStatus('loading');
      void fetchProjects(currentUser.id, UserRole.ADMIN).then(projects => {
         if (disposed) return;
         setProjectsList(projects);
         setListStatus('ready');
      }, () => {
         if (disposed) return;
         setProjectsList([]);
         setListStatus('error');
      });
      return () => { disposed = true; };
   }, [currentUser.id, refreshKey]);

   useEffect(() => {
      const loadData = async () => {
         const d = await fetchUsersByRole(UserRole.DESIGNER);
         setDesigners(d);
         const c = await fetchUsersByRole(UserRole.CLIENT);
         setClients(c);

         const threads = await fetchSupportThreads();
         setSupportThreads(threads);

         const guests: User[] = threads.filter(t => t.isGuest).map(t => ({
            id: t.id,
            email: t.contactInfo || 'Обращение гостя',
            name: t.contactInfo || 'Гость (Форма)',
            role: UserRole.CLIENT,
            avatarUrl: undefined,
            phone: undefined
         }));
         setGuestUsers(guests);

         const reqs = await fetchDeletionRequests();
         setDeletionRequests(reqs);
         try {
            const jobs = await listProjectDeletionJobs();
            setDeletionJobs(jobs);
            setDeletionJobsError(false);
         } catch {
            setDeletionJobsError(true);
         }
         const archives = await fetchDeletionArchives();
         setDeletionArchives(archives);

         const supportUnread = await fetchUnreadSupportCounts();
         setUnreadSupportCounts(supportUnread);
      };
      loadData();
   }, [currentUser.id]);

   useEffect(() => () => { deletionAbort.current?.abort(); }, []);

   useEffect(() => {
      const active = deletionJobs.some((job) => isActivePollStatus(job.status));
      if (!active) return;
      let stopped = false;
      const tick = () => {
         if (stopped || document.visibilityState === 'hidden') return;
         void refreshDeletionJobs();
      };
      const timer = window.setInterval(tick, 5000);
      document.addEventListener('visibilitychange', tick);
      return () => {
         stopped = true;
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', tick);
      };
   }, [deletionJobs]);

   // Refresh new and unread threads even while another admin section is open.
   useEffect(() => {
      let live = true;
      let busy = false;
      const refresh = async () => {
         if (!live || busy || document.visibilityState === 'hidden') return;
         busy = true;
         try {
            const [threads, counts, nextDesigners, nextClients] = await Promise.all([fetchSupportThreads(), fetchUnreadSupportCounts(), fetchUsersByRole(UserRole.DESIGNER), fetchUsersByRole(UserRole.CLIENT)]);
            if (!live) return;
            setSupportThreads(threads);
            setDesigners(nextDesigners); setClients(nextClients);
            setGuestUsers(threads.filter(t => t.isGuest).map(t => ({ id: t.id, name: t.contactInfo || 'Гость (Форма)', email: t.contactInfo || 'Обращение гостя', role: UserRole.CLIENT })));
            setUnreadSupportCounts(counts);
            setSupportRefreshError(false);
         } catch { if (live) setSupportRefreshError(true); }
         finally { busy = false; }
      };
      const reload = () => { void refresh(); };
      reload();
      const channel = supabase.channel('admin-support-inbox:' + currentUser.id)
         .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, reload).subscribe();
      const timer = window.setInterval(reload, 15000);
      window.addEventListener('focus', reload);
      document.addEventListener('visibilitychange', reload);
      window.addEventListener('vizium:support-read', reload);
      return () => { live = false; clearInterval(timer); void supabase.removeChannel(channel);
         window.removeEventListener('focus', reload); document.removeEventListener('visibilitychange', reload);
         window.removeEventListener('vizium:support-read', reload); };
   }, [currentUser.id]);

   const activeSupportIsGuest = supportThreads.some(t => t.id === activeSupportTabId && t.isGuest);
   useEffect(() => {
      if (adminTab !== 'SUPPORT' || !activeSupportTabId) return;
      let live = true;
      let busy = false;
      setChatMessages([]);
      const load = async () => {
         if (!live || busy || document.visibilityState === 'hidden') return;
         busy = true;
         try {
            const messages = await fetchSupportMessages(activeSupportTabId, activeSupportIsGuest ? 'guest' : 'user', true);
            if (!live) return;
            setChatMessages(messages);
            await acknowledgeAdminSupportThread(activeSupportTabId, activeSupportIsGuest, messages, currentUser.id);
            if (live) {
               window.dispatchEvent(new Event('vizium:support-read'));
               setSupportReadError(false);
            }
         } catch { if (live) setSupportReadError(true); }
         finally { busy = false; }
      };
      const reload = () => { void load(); };
      reload();
      const sub = subscribeToSupportMessages(activeSupportTabId, activeSupportIsGuest ? 'guest' : 'user', reload);
      const timer = window.setInterval(reload, 15000);
      window.addEventListener('focus', reload);
      document.addEventListener('visibilitychange', reload);
      return () => { live = false; clearInterval(timer); sub.unsubscribe(); window.removeEventListener('focus', reload); document.removeEventListener('visibilitychange', reload); };
   }, [adminTab, activeSupportTabId, activeSupportIsGuest, currentUser.id]);

   const handleOpenSupportTab = (user: User) => {
      if (!openSupportTabs.find(t => t.id === user.id)) {
         setOpenSupportTabs([...openSupportTabs, user]);
      }
      setActiveSupportTabId(user.id);
   };

   const handleCloseSupportTab = (e: React.MouseEvent, userId: string) => {
      e.stopPropagation();
      const newTabs = openSupportTabs.filter(t => t.id !== userId);
      setOpenSupportTabs(newTabs);
      if (activeSupportTabId === userId) {
         setActiveSupportTabId(newTabs.length > 0 ? newTabs[newTabs.length - 1].id : null);
      }
   };

   // --- FIXED: Use Effect for Subscription instead of Click Handler ---
   // Previously this was inside handleAdminViewChat, causing leaks.
   useEffect(() => {
      if (!adminChatProjectId) return;

      // 1. Initial Load
      const load = async () => {
         const msgs = await fetchMessages(adminChatProjectId);
         setChatMessages(msgs);
         setHasOlderProjectMessages(msgs.length === 100);
      };
      load();

      // 2. Subscription
      const sub = subscribeToMessages(adminChatProjectId, (payload) => {
         setChatMessages((prev) => applyChatRealtime(prev, payload));
      });

      // 3. Cleanup
      return () => {
         console.log(`Unsubscribing from project chat: ${adminChatProjectId}`);
         sub.unsubscribe();
      };
   }, [adminChatProjectId]);

   const loadOlderProjectMessages = async () => {
      if (!adminChatProjectId || loadingOlderProjectMessages || !hasOlderProjectMessages) return;
      setLoadingOlderProjectMessages(true);
      try {
         const older = await fetchMessages(adminChatProjectId, 0, 100, chatMessages[0]?.timestamp);
         setChatMessages((current) => [...older, ...current]);
         setHasOlderProjectMessages(older.length === 100);
      } finally {
         setLoadingOlderProjectMessages(false);
      }
   };

   const handleAdminViewChat = (pid: string) => {
      setAdminChatProjectId(pid);
   };

   const handleDeleteProject = (project: Project, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (deletionBusyKey || deletionInFlight.current) return;
      setProjectConfirm({ kind: 'direct', project });
   };

   const refreshDeletionJobs = async () => {
      try {
         const jobs = await listProjectDeletionJobs();
         setDeletionJobs(jobs);
         setDeletionJobsError(false);
         setProjectsList((prev) => prev.filter((project) => !jobs.some((job) => job.projectId === project.id && projectRemovedFromWorkspace(job.status))));
      } catch {
         setDeletionJobsError(true);
      }
   };

   const rememberJob = (job: ProjectDeletionJob) => {
      setRunningJobId(job.jobId);
      setDeletionJobs((prev) => [job, ...prev.filter((item) => item.jobId !== job.jobId)]);
      if (projectRemovedFromWorkspace(job.status)) {
         setProjectsList((prev) => prev.filter((project) => project.id !== job.projectId));
      }
   };

   const runProjectJob = async (mode: { requestId: string } | { projectId: string } | { jobId: string }, busyKey: string) => {
      if (deletionBusyKey || deletionInFlight.current) return;
      deletionInFlight.current = true;
      const controller = new AbortController();
      deletionAbort.current = controller;
      setDeletionBusyKey(busyKey);
      try {
         const job = await executeProjectDeletion(mode, controller.signal, rememberJob);
         rememberJob(job);
         if (isFinalSuccess(job.status)) toast.success('Удаление завершено');
         else if (job.errorCode && job.errorCode !== 'continue_required') toast.error(errorLabel(job.errorCode) || 'Проверьте текущий этап операции');
         else if (job.status === 'failed_manual_review') toast.error(errorLabel(job.errorCode) || 'Требуется проверка');
         else toast(statusLabel(job.status));
         setDeletionRequests(await fetchDeletionRequests());
         await refreshDeletionJobs();
         setProjectConfirm(null);
      } catch (error) {
         if (!(error instanceof ProjectDeletionClientError) || error.code !== 'aborted') {
            const code = error instanceof ProjectDeletionClientError ? error.code : 'internal_error';
            toast.error(errorLabel(code) || 'Сервер не подтвердил результат. Проверьте текущий этап операции');
            try { await refreshDeletionJobs(); } catch { setDeletionJobsError(true); }
         }
      } finally {
         deletionInFlight.current = false;
         setDeletionBusyKey(null);
         setRunningJobId(null);
      }
   };

   const handleDeleteChatMessage = async (msgId: string) => {
      setChatMessages(prev => prev.filter(m => m.id !== msgId));
   };

   const handleBlockUser = async (e: React.MouseEvent, userId: string, userName: string, blocked: boolean) => {
      e.stopPropagation();
      const ok = window.confirm(
        blocked
          ? `Заблокировать ${userName}? Сессии сбросятся, доступ по старому JWT закроется.`
          : `Разблокировать ${userName}?`
      );
      if (!ok) return;
      try {
         await logAdminAudit(blocked ? 'UPDATE' : 'UPDATE', userId, { userName, blocked });
         await blockUser(userId, blocked);
         const patch = (u: User) => (u.id === userId ? { ...u, blockedAt: blocked ? new Date().toISOString() : null } : u);
         setDesigners((prev) => prev.map(patch));
         setClients((prev) => prev.map(patch));
         if (selectedUser?.id === userId) setSelectedUser(patch(selectedUser));
         toast.success(blocked ? 'Пользователь заблокирован' : 'Пользователь разблокирован');
      } catch (err: any) {
         toast.error(err?.message || 'Не удалось изменить блокировку');
      }
   };

   const handleDeleteUser = async (e: React.MouseEvent, userId: string, userName: string, role?: UserRole) => {
      e.stopPropagation();
      if (deletionBusyKey || !claimDeletionAttempt(deletionInFlight)) return;
      try {
         if (!window.confirm(`Удалить пользователя ${userName}?`)) return;
         setDeletionBusyKey(`user:${userId}`);
         await logAdminAudit('DELETE', userId, { userName });
         const archived = await archiveAndExecuteAdminDeletion({
            entityType: role === UserRole.DESIGNER ? 'DESIGNER' : 'CLIENT',
            entityId: userId,
            displayName: userName,
            performedBy: currentUser,
         });
         setDeletionArchives(prev => [archived, ...prev.filter((item) => item.id !== archived.id)]);
         setDesigners(prev => prev.filter(u => u.id !== userId));
         setClients(prev => prev.filter(u => u.id !== userId));
         if (selectedUser?.id === userId) setSelectedUser(null);
         toast.success(deletionSourceMissingNote(archived.snapshot?.source_missing_count) ?? 'Удалено. Копия в архиве');
      } catch (err) { alert('Ошибка'); }
      finally {
         deletionInFlight.current = false;
         setDeletionBusyKey(null);
      }
   };

   const deletionTargetLabel = (req: DeletionRequest) => {
      if (req.request_kind === 'designer_project') {
         return projectsList.find((p) => p.id === req.target_project_id)?.name || req.user?.name || 'проект';
      }
      return req.user?.name || 'пользователя';
   };

   const handleApproveDeletion = async (req: DeletionRequest) => {
      if (deletionBusyKey || deletionInFlight.current) return;
      if (req.request_kind === 'designer_project') {
         if (!req.target_project_id) {
            toast.error('Запрос отклонён');
            return;
         }
         setProjectConfirm({ kind: 'request', request: req });
         return;
      }
      if (!claimDeletionAttempt(deletionInFlight)) return;
      const label = deletionTargetLabel(req);
      try {
         if (!window.confirm(`Удалить из рабочей базы «${label}»? Копия уйдёт в архив.`)) return;
         setDeletionBusyKey(`request:${req.id}`);
         await logAdminAudit('DELETE', req.user_id, { source: 'deletion_request', requestId: req.id, kind: req.request_kind });
         const archived = await archiveAndExecuteDeletion(req, {
            performedBy: currentUser,
         });
         if (archived.status === 'FAILED') {
            await logAdminAudit('DELETE', req.user_id, {
               source: 'deletion_request',
               requestId: req.id,
               kind: req.request_kind,
               outcome: 'completed',
               archive_status: 'FAILED',
               prior_attempt: true,
            });
         }
         requestDeletionRequestResolvedTelegramNotify(req.id);
         setDeletionArchives((prev) => [archived, ...prev.filter((item) => item.id !== archived.id)]);
         setDeletionRequests((prev) => prev.map((r) => r.id === req.id ? { ...r, status: 'approved' } : r));
         setDesigners((prev) => prev.filter((u) => u.id !== req.user_id));
         setClients((prev) => prev.filter((u) => u.id !== req.user_id));
         setProjectsList((prev) => prev.filter((p) => p.clientId !== req.user_id && p.designerId !== req.user_id));
         toast.success(deletionSourceMissingNote(archived.snapshot?.source_missing_count) ?? 'Удалено. Копия в архиве');
      } catch (err: any) {
         console.error('Delete Request Error');
         toast.error('Ошибка при удалении');
      } finally {
         deletionInFlight.current = false;
         setDeletionBusyKey(null);
      }
   };

   const handleRejectDeletion = async (req: DeletionRequest) => {
      if (!window.confirm('Отклонить запрос на удаление?')) return;

      try {
         await updateDeletionRequestStatus(req.id, 'rejected');
         setDeletionRequests((prev) => prev.map((r) => r.id === req.id ? { ...r, status: 'rejected' } : r));
         requestDeletionRequestResolvedTelegramNotify(req.id);
      } catch (err: any) {
         toast.error(err?.message || 'Ошибка при отклонении запроса');
      }
   };

   const handleDeleteSupportThread = async (threadId: string) => {
      const isGuest = supportThreads.find(t => t.id === threadId)?.isGuest;
      const userName = openSupportTabs.find(u => u.id === threadId)?.name || 'Пользователя';
      if (!window.confirm(`Вы уверены, что хотите полностью удалить диалог с ${userName}? Данное действие удалит все сообщения без возможности восстановления.`)) return;

      try {
         await deleteSupportThread(isGuest ? null : threadId, isGuest ? threadId : null);

         const newTabs = openSupportTabs.filter(t => t.id !== threadId);
         setOpenSupportTabs(newTabs);
         setSupportThreads(prev => prev.filter(t => t.id !== threadId));
         if (activeSupportTabId === threadId) {
            setActiveSupportTabId(newTabs.length > 0 ? newTabs[newTabs.length - 1].id : null);
         }
      } catch (err) {
         console.error("Delete support thread error", err);
         alert("Ошибка при удалении диалога");
      }
   };

   const getSortedProjects = (projects: Project[]) => {
      const areaNum = (raw: unknown) => {
         const text = String(raw ?? '').split('|')[0].replace(',', '.').replace(/[^0-9.]/g, '');
         return parseFloat(text) || 0;
      };
      return [...projects].sort((a, b) => {
         const areaA = areaNum(a.area);
         const areaB = areaNum(b.area);
         switch (adminSort) {
            case 'AREA_DESC': return areaB - areaA;
            case 'AREA_ASC': return areaA - areaB;
            case 'NAME': return String(a.name || '').localeCompare(String(b.name || ''));
            case 'NEWEST': return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
            default: return 0;
         }
      });
   };

   const setTabSearch = (tab: 'DESIGNERS' | 'CLIENTS' | 'PROJECTS', value: string) => {
      setSearchQueries((current) => ({ ...current, [tab]: value }));
   };
   const visibleDesigners = designers.filter((user) => matchesSearch(searchQueries.DESIGNERS, [
      user.name, user.email, user.phone, user.organizationId,
   ]));
   const visibleClients = clients.filter((user) => matchesSearch(searchQueries.CLIENTS, [
      user.name, user.email, user.phone,
   ]));
   const visibleProjects = getSortedProjects(projectsList.filter((project) => {
      const linkedClient = clients.find((client) => client.id === project.clientId);
      return matchesSearch(searchQueries.PROJECTS, [
         project.name,
         linkedClient?.name,
         project.client?.name,
         project.clientEmail,
         project.designer?.name,
         project.address,
      ]);
   }));
   const archiveMetadata = (archive: DeletionArchive) => {
      const snapshot = archive.snapshot as any;
      const project = Array.isArray(snapshot.projects)
         ? snapshot.projects.find((item: any) => item.id === archive.targetProjectId) || snapshot.projects[0]
         : null;
      const inferredType = archive.kind.includes('project')
         ? 'PROJECT'
         : snapshot.profile?.role === UserRole.DESIGNER ? 'DESIGNER' : 'CLIENT';
      return {
         entityType: archive.entityType || inferredType,
         entityId: archive.entityId || archive.targetProjectId || archive.targetUserId || '—',
         displayName: archive.displayName || project?.name || snapshot.profile?.name || snapshot.profile?.email || 'Удалённая запись',
         performedByName: archive.performedByName || 'Не зафиксирован (старая запись)',
         reason: archive.reason || snapshot.reason || 'Не указана',
         status: archive.status || 'COMPLETED',
      };
   };
   const visibleDeletionArchives = deletionArchives.filter((archive) => {
      const metadata = archiveMetadata(archive);
      return (deletionHistoryType === 'ALL' || metadata.entityType === deletionHistoryType)
         && matchesSearch(deletionHistoryQuery, [metadata.displayName, metadata.entityId]);
   });

   useAdaptiveCabinetHeader(!urlProjectId && !selectedUser && adminTab !== 'SUPPORT', adminTab, 'cabinet', moreOpen);
   const unreadSupport = (Object.values(unreadSupportCounts) as number[]).reduce((sum,n)=>sum+n,0);
   const pendingDeletions = deletionRequests.filter(r=>r.status==='pending').length;
   const selectTab = (tab:AdminTab) => {setMoreOpen(false);setAdminTab(tab);};
   const tabCount = (tab:AdminTab) => tab==='SUPPORT'?unreadSupport:tab==='DELETION_REQUESTS'?pendingDeletions:0;
   const renderPeople = (users:User[]) => <div className="vz-admin-panel vz-admin-people">
      {users.length===0 && <p className="vz-admin-empty">Ничего не найдено</p>}
      {users.map(u=><div key={u.id} className="vz-admin-person-row">
         <button type="button" className="vz-admin-person-open" onClick={()=>{setSelectedUser(u);logAdminAudit('VIEW',u.id);}}>
            <Avatar url={u.avatarUrl} name={u.name} ownerId={u.id} size="md" />
            <div className="min-w-0 flex-1 text-left"><div className="vz-admin-person-name">{u.name}</div><div className="vz-admin-meta break-all">{u.email}</div>{u.blockedAt&&<span className="vz-admin-pill bg-red-100 text-red-700">Заблокирован</span>}</div>
            <ChevronRight size={17} className="vz-admin-chevron shrink-0" aria-hidden="true" />
         </button>
         <button type="button" className="vz-admin-icon-action vz-admin-delete" disabled={deletionBusyKey!==null} onClick={e=>handleDeleteUser(e,u.id,u.name,u.role)} aria-label={'Удалить '+u.name} title="Удалить пользователя"><Trash2 size={17}/></button>
      </div>)}
   </div>;

   const projectDeleteModal = (
         <Modal
            isOpen={projectConfirm !== null}
            onClose={() => { if (!deletionBusyKey) setProjectConfirm(null); }}
            title="Удалить проект"
            panelClassName="vz-admin-dialog"
         >
            <p className="text-sm text-slate-700">Удалить выбранный проект из рабочей базы? Сначала будет подготовлен архив.</p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
               <button type="button" disabled={deletionBusyKey !== null} onClick={() => setProjectConfirm(null)} className="vz-secondary-action px-4 py-2 disabled:opacity-50">Отмена</button>
               <button
                  type="button"
                  disabled={deletionBusyKey !== null}
                  aria-disabled={deletionBusyKey !== null}
                  onClick={() => {
                     if (!projectConfirm || deletionBusyKey || deletionInFlight.current) return;
                     if (projectConfirm.kind === 'direct') {
                        void runProjectJob({ projectId: projectConfirm.project.id }, `project:${projectConfirm.project.id}`);
                     } else if (projectConfirm.request.target_project_id) {
                        void runProjectJob({ requestId: projectConfirm.request.id }, `request:${projectConfirm.request.id}`);
                     }
                  }}
                  className="vz-admin-control vz-admin-danger-solid disabled:cursor-not-allowed disabled:opacity-50"
               >
                  {deletionBusyKey ? 'Выполняется' : 'Удалить проект'}
               </button>
            </div>
         </Modal>
   );

   if (urlProjectId) {
      return (
         <ProjectWorkspace
            projectId={urlProjectId}
            currentUser={currentUser}
            onBack={() => navigate('/')}
            onLogout={onLogout}
         />
      );
   }

   if (selectedUser) {
      return (
         <>
         {projectDeleteModal}
         <div className="vz-dashboard vz-admin h-full w-full overflow-y-auto bg-brand-50">
            <div className="p-4 md:p-6 w-full mx-auto animate-fade-in pb-24">
               <button onClick={() => { setSelectedUser(null); setUserViewMode('PROJECTS'); setAdminChatProjectId(null); }} className="vz-secondary-action flex items-center gap-2 px-4 mb-4"><ArrowLeft size={16} /> Назад</button>
               <div className="vz-admin-panel p-4 md:p-6 mb-4 flex flex-wrap gap-4 items-start">
                  <div className="flex flex-wrap gap-2 w-full order-last">
                    <button
                      onClick={(e) => handleBlockUser(e, selectedUser.id, selectedUser.name, !selectedUser.blockedAt)}
                      className="vz-admin-control vz-admin-warning flex items-center gap-2"
                    >
                      <Ban size={16} />
                      <span className="text-xs font-medium">{selectedUser.blockedAt ? 'Разблокировать' : 'Заблокировать'}</span>
                    </button>
                    <button disabled={deletionBusyKey !== null} onClick={(e) => handleDeleteUser(e, selectedUser.id, selectedUser.name, selectedUser.role)} className="vz-admin-control vz-admin-danger flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                      <Trash2 size={16} /> <span className="text-xs font-medium">Удалить</span>
                    </button>
                  </div>
                  <Avatar url={selectedUser.avatarUrl} name={selectedUser.name} ownerId={selectedUser.id} size="2xl" />
                  <div className="flex-1 min-w-0 space-y-3">
                     <div>
                        <h2 className="vz-dashboard-title">{selectedUser.name}</h2>
                        <span className="vz-admin-pill bg-slate-100 text-slate-600 mt-1">{adminRoleLabel(selectedUser.role)}</span>
                        {selectedUser.blockedAt && (
                          <span className="vz-admin-pill bg-red-100 text-red-700 mt-1 ml-2">Заблокирован</span>
                        )}
                     </div>
                     <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm text-slate-600">
                        <div className="flex min-w-0 items-center gap-2"><Mail size={16} className="text-slate-400 shrink-0" /><span className="break-all">{selectedUser.email}</span></div>
                        <div className="flex items-center gap-2"><Phone size={16} className="text-slate-400" /> {selectedUser.phone || '—'}</div>
                        <div className="flex items-center gap-2"><MapPin size={16} className="text-slate-400" /> {selectedUser.city || '—'}</div>
                     </div>
                  </div>
               </div>
               <div className="flex gap-2 mb-4">
                  <button onClick={() => setUserViewMode('PROJECTS')} data-active={userViewMode === 'PROJECTS'} className="vz-dashboard-tab cursor-pointer">Проекты</button>
                  <button onClick={() => setUserViewMode('CHAT_SELECT')} data-active={userViewMode === 'CHAT_SELECT'} className="vz-dashboard-tab cursor-pointer">Чаты</button>
               </div>
               {userViewMode === 'PROJECTS' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 gap-6">
                     {projectsList.filter(p => p.designerId === selectedUser.id || p.clientId === selectedUser.id || p.clientEmail === selectedUser.email).map(p => (
                        <ProjectCard key={p.id} project={p} currentUserRole={UserRole.ADMIN} onClick={() => navigate(`/project/${p.id}`)} onDelete={deletionBusyKey ? undefined : (proj) => handleDeleteProject(proj)} />
                     ))}
                  </div>
               ) : (
                  <div className="flex flex-col md:flex-row gap-3 md:gap-6 min-h-[480px] md:h-[600px]">
                     <div className="vz-admin-panel w-full md:w-1/3 max-h-52 md:max-h-none overflow-y-auto">
                        {projectsList.filter(p => p.designerId === selectedUser.id || p.clientId === selectedUser.id || p.clientEmail === selectedUser.email).map(p => (
                           <div key={p.id} onClick={() => handleAdminViewChat(p.id)} className={`p-4 cursor-pointer border-b border-gray-50 hover:bg-brand-50 ${adminChatProjectId === p.id ? 'bg-brand-50 border-l-4 border-l-gray-900' : ''}`}><div className="font-bold text-sm text-brand-800">{p.name}</div></div>
                        ))}
                     </div>
                     <div className="vz-admin-panel flex-1 min-h-80 flex flex-col overflow-hidden">
                        {adminChatProjectId ? (
                           <Chat currentUser={currentUser} messages={chatMessages} onSendMessage={() => { }} onDeleteMessage={handleDeleteChatMessage} projectId={adminChatProjectId} readOnly={true} hasOlderMessages={hasOlderProjectMessages} loadingOlderMessages={loadingOlderProjectMessages} onLoadOlderMessages={loadOlderProjectMessages} />
                        ) : (<div className="flex items-center justify-center h-full text-brand-400 text-sm italic">Выберите проект из списка слева</div>)}
                     </div>
                  </div>
               )}
            </div>
         </div>
         </>
      );
   }

   return (
      <>
         {projectDeleteModal}
         <div className="vz-dashboard vz-admin relative h-full w-full flex flex-col overflow-hidden" data-admin-tab={adminTab}>
               <div className="vz-dashboard-bar hidden md:block p-4 md:p-6 pb-0 shrink-0">
                  <div className="vz-dashboard-navigation">
                  <HScrollTabs activeKey={adminTab}>
                     {ADMIN_TABS.map(({id,label})=><button key={id} type="button" className="vz-dashboard-tab whitespace-nowrap flex-shrink-0 flex items-center gap-2" data-active={adminTab===id} aria-current={adminTab===id?'page':undefined} onClick={()=>selectTab(id)}>
                        {label}{tabCount(id)>0&&<span className="vz-admin-count">{tabCount(id)}</span>}
                     </button>)}
                  </HScrollTabs>
                  </div>
               </div>

            <div className="vz-dashboard-content flex-1 min-h-0 overflow-hidden relative">
             <div ref={scrollRef} className={`vz-cabinet-section vz-admin-scroll h-full w-full p-4 md:p-6 ${adminTab === 'SUPPORT' ? 'overflow-hidden flex flex-col' : 'overflow-y-auto'}`}>
               <div className={`w-full min-w-0 ${adminTab === 'SUPPORT' ? 'flex-1 flex flex-col min-h-0' : ''}`}>
               <div className={`w-full min-w-0 ${adminTab === 'SUPPORT' ? 'flex-1 min-h-0 flex flex-col' : ''}`}>
                  {adminTab === 'ANALYTICS' && <div className="vz-cabinet-analytics"><WorkspaceAnalytics role={UserRole.ADMIN} /></div>}
                  {adminTab === 'LEGAL' && <LegalConsentTable supabase={supabase} />}
                  {adminTab === 'DESIGNERS' && (
                     <div className="space-y-4">
                       <header><h2 className="vz-dashboard-title">Дизайнеры</h2><p className="vz-cabinet-description mt-2">Управление аккаунтами и проектами дизайнеров.</p></header>
                       <SearchInput value={searchQueries.DESIGNERS} onChange={(value) => setTabSearch('DESIGNERS', value)} placeholder="Поиск дизайнеров" className="vz-cabinet-search"/>
                       {renderPeople(visibleDesigners)}
                     </div>
                  )}

                  {adminTab === 'CLIENTS' && (
                     <div className="space-y-4">
                       <header><h2 className="vz-dashboard-title">Клиенты</h2><p className="vz-cabinet-description mt-2">Контакты, проекты и управление доступом заказчиков.</p></header>
                       <SearchInput value={searchQueries.CLIENTS} onChange={(value) => setTabSearch('CLIENTS', value)} placeholder="Поиск клиентов" className="vz-cabinet-search"/>
                       {renderPeople(visibleClients)}
                     </div>
                  )}

                  {adminTab === 'PROJECTS' && (
                     <div className="w-full space-y-4">
                        <header>
                          <div className="flex items-center justify-between gap-2"><h2 className="vz-dashboard-title min-w-0">Все проекты</h2><button type="button" onClick={()=>setIsCreateProjectOpen(true)} className="vz-primary-action flex items-center gap-1 px-4 shrink-0"><Plus size={16}/> Создать</button></div>
                          <p className="vz-cabinet-description mt-2">Проекты всех дизайнеров и студий.</p>
                        </header>
                        <div className="vz-admin-segments" aria-label="Сортировка проектов">
                           <button type="button" aria-pressed={adminSort==='NEWEST'} onClick={()=>setAdminSort('NEWEST')}>Новые</button>
                           <button type="button" aria-pressed={adminSort==='AREA_DESC'} onClick={()=>setAdminSort('AREA_DESC')}>По площади</button>
                        </div>
                        <SearchInput value={searchQueries.PROJECTS} onChange={(value) => setTabSearch('PROJECTS', value)} placeholder="Поиск проектов" className="vz-cabinet-search"/>

                        {listStatus === 'loading' ? <ContentSkeleton kind="projects" label="Загрузка проектов"/> : listStatus === 'error' ? (
                           <div role="alert" className="p-6 text-center text-sm text-brand-700">
               Не удалось загрузить проекты. <button type="button" className="p-2 font-semibold underline" onClick={() => setRefreshKey(key => key + 1)}>Повторить</button>
            </div>
                        ) : visibleProjects.length === 0 ? (
                           <div className="vz-admin-panel vz-admin-empty">
                              {searchQueries.PROJECTS.trim() ? 'Ничего не найдено' : 'Проектов пока нет. Создайте первый через кнопку выше.'}
                           </div>
                        ) : (
                           <div className="vz-admin-projects grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-6">
                              {visibleProjects.map(p=>{
                                 const client=p.client || clients.find(c=>c.id===p.clientId);
                                 return <ProjectCard key={p.id} project={client?{...p,client}:p} currentUserRole={UserRole.ADMIN} onClick={()=>navigate(`/project/${p.id}`)} onDelete={deletionBusyKey?undefined:proj=>handleDeleteProject(proj)} />;
                              })}
                           </div>
                        )}
                     </div>
                  )}

                  {adminTab === 'SUPPORT' && (
                     <div className="flex flex-col md:flex-row gap-3 md:gap-6 flex-1 min-h-0">
                        {/* Sidebar: Users list — always visible on mobile */}
                        <div className="vz-admin-panel w-full md:w-80 flex flex-col flex-1 md:flex-none min-h-0 flex-shrink-0 overflow-hidden">
                           <div className="vz-admin-panel-heading p-4 flex-shrink-0">
                              <h2 className="vz-dashboard-title">Поддержка</h2><p className="vz-cabinet-description mt-2">Обращения пользователей и гостей.</p>
                              {(supportRefreshError || supportReadError) && <p role="alert" className="mt-2 text-xs text-red-700">Не удалось обновить обращения или отметить прочтение. Повторяем проверку; счётчики могут быть устаревшими.</p>}
                           </div>
                           <div className="flex-1 min-h-0 overflow-y-auto">
                              {[...designers, ...clients, ...guestUsers].filter(u => supportThreads.some(t => t.id === u.id)).map(u => (
                                 <div
                                    key={u.id}
                                    onClick={() => handleOpenSupportTab(u)}
                                    className="vz-admin-support-row p-4 flex items-center gap-3 hover:bg-brand-50 cursor-pointer transition-colors" data-active={activeSupportTabId===u.id}
                                 >
                                    <Avatar url={u.avatarUrl} name={u.name} ownerId={u.id} size="md" />
                                    <div className="min-w-0">
                                       <div className="text-sm font-bold text-brand-800 truncate">{u.name}</div>
                                       <div className="text-[10px] text-brand-400">{u.role === UserRole.CLIENT && supportThreads.find(t => t.id === u.id)?.isGuest ? 'Гость' : adminRoleLabel(u.role)}</div>
                                    </div>
                                    {unreadSupportCounts[u.id] > 0 ? (
                                       <div className="ml-auto bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full font-bold">
                                          {unreadSupportCounts[u.id]}
                                       </div>
                                    ) : (
                                       <MessageCircle size={16} className="ml-auto text-brand-300" />
                                    )}
                                 </div>
                              ))}
                              {supportThreads.length === 0 && (
                                 <div className="p-4 text-center text-brand-400 text-xs">Нет активных диалогов</div>
                              )}
                           </div>
                        </div>

                        {/* Main Area: DESKTOP ONLY */}
                        <div className="vz-admin-panel hidden md:flex flex-1 min-h-0 flex-col overflow-hidden">
                           {/* Desktop Browser-like Tabs Bar */}
                           <div className="vz-admin-support-tabs flex items-center gap-1 p-2 overflow-x-auto no-scrollbar flex-shrink-0">
                              {openSupportTabs.map(user => (
                                 <div
                                    key={user.id}
                                    onClick={() => setActiveSupportTabId(user.id)}
                                    className="vz-dashboard-tab flex items-center gap-2 cursor-pointer min-w-[150px] max-w-[200px] select-none group" data-active={activeSupportTabId===user.id}
                                 >
                                    <span className="truncate flex-1">{user.name}</span>
                                    <button
                                       onClick={(e) => handleCloseSupportTab(e, user.id)}
                                       className="text-brand-400 hover:text-red-500 hover:bg-gray-200 rounded-full p-0.5 transition-colors opacity-0 group-hover:opacity-100"
                                    >
                                       <X size={12} />
                                    </button>
                                 </div>
                              ))}
                              {activeSupportTabId && (
                                <button
                                  onClick={() => handleDeleteSupportThread(activeSupportTabId)}
                                  className="ml-auto p-3 text-brand-400 hover:text-red-500"
                                  title="Удалить диалог"
                                  aria-label="Удалить диалог"
                                >
                                  <Trash2 size={16} />
                                </button>
                              )}
                              {openSupportTabs.length === 0 && (
                                 <div className="px-6 py-3 text-xs text-brand-400 italic">Выберите пользователя слева для начала чата</div>
                              )}
                           </div>

                           {/* Chat Content */}
                           <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                              {activeSupportTabId ? (
                                 <>
                                    <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                                       <Chat hideHeader
                                          currentUser={currentUser}
                                          messages={chatMessages}
                                          onSendMessage={async (text, attachmentUrl, attachmentName) => {
                                             try {
                                                const isGuest = supportThreads.find(t => t.id === activeSupportTabId)?.isGuest;
                                                const newMsg = await sendSupportMessage(
                                                   isGuest ? null : activeSupportTabId,
                                                   isGuest ? activeSupportTabId : null,
                                                   text,
                                                   'admin',
                                                   attachmentUrl
                                                );
                                                if (!isGuest) requestSupportTelegramNotify(newMsg.id);
                                                setChatMessages(prev => {
                                                   if (prev.some(m => m.id === newMsg.id)) return prev;
                                                   return [...prev, newMsg];
                                                });
                                             } catch (e) { console.error(e) }
                                          }}
                                          onDeleteMessage={handleDeleteChatMessage}
                                          projectId={`support-${activeSupportTabId}`}
                                       />
                                    </div>
                                 </>
                              ) : (
                                 <div className="flex flex-col items-center justify-center h-full text-brand-400">
                                    <LifeBuoy size={48} className="mb-4 opacity-20" />
                                    <p className="text-sm">Выберите или откройте вкладку поддержки</p>
                                 </div>
                              )}
                           </div>
                        </div>
                     </div>
                  )}

                  {adminTab === 'DELETION_REQUESTS' && (
                     <div className="space-y-4">
                     <header><h2 className="vz-dashboard-title">Удаления</h2><p className="vz-cabinet-description mt-2">Запросы, ход операций и архивы удалённых данных.</p></header>
                     <ProjectDeletionJobs
                        jobs={deletionJobs}
                        loadError={deletionJobsError}
                        busyJobId={runningJobId || (deletionBusyKey ? 'pending' : null)}
                        onContinue={(job) => { void runProjectJob(job.status === 'failed_manual_review' && job.itemCount === 0 ? (job.requestId ? { requestId: job.requestId } : { projectId: job.projectId }) : { jobId: job.jobId }, `job:${job.jobId}`); }}
                     />
                     <div className="vz-admin-panel overflow-hidden">
                        <div className="vz-admin-panel-heading p-4 flex items-center justify-between">
                           <h3 className="vz-admin-section-title">Реестр запросов на удаление</h3>
                           <div className="text-[10px] text-brand-500 font-medium">Всего: {deletionRequests.length}</div>
                        </div>
                        <div className="divide-y divide-brand-100">
                           {deletionRequests.length === 0 ? (
                              <div className="p-12 text-center flex flex-col items-center">
                                 <ShieldCheck size={48} className="text-brand-200 mb-4" />
                                 <p className="text-sm font-medium text-brand-600">Запросов на удаление нет</p>
                                 <p className="text-xs text-brand-400 mt-2 max-w-sm">Здесь появляются заявки пользователей на удаление своего кабинета и запросы дизайнеров на удаление клиента или проекта.</p>
                              </div>
                           ) : (
                              deletionRequests.map(req => {
                                 const kindLabel = req.request_kind === 'designer_client'
                                    ? 'Дизайнер → клиент'
                                    : req.request_kind === 'designer_project'
                                       ? 'Дизайнер → проект'
                                       : 'Сам пользователь';
                                 const archive = deletionArchives.find((a) => a.requestId === req.id);
                                 const archiveKey = `request:${req.id}:${archive?.id || ''}`;
                                 const archiveOutcome = archive
                                    ? describeDeletionArchiveOutcome({
                                       archiveStatus: archive.status,
                                       linkedRequestStatus: req.status,
                                       sourceMissingCount: archive.snapshot?.source_missing_count,
                                    })
                                    : null;
                                 const persistedMissingNote = archive && (archive.status === 'COMPLETED' || archiveOutcome?.priorAttemptCompleted)
                                    ? deletionSourceMissingNote(archive.snapshot?.source_missing_count)
                                    : null;
                                 return (
                                 <div key={req.id} data-deletion-request={req.id} className="p-5 flex flex-col gap-4 hover:bg-brand-50/50 transition-colors">
                                    <div className="flex flex-col md:flex-row gap-5">
                                    <div className="flex-1">
                                       <div className="flex items-center gap-3 mb-3">
                                          <Avatar url={req.user?.avatar_url} name={req.user?.name || 'Удаленный'} ownerId={req.user_id} size="md" />
                                          <div>
                                             <div className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                                                {req.user?.name || 'Пользователь не найден'}
                                                <span className={`vz-admin-pill ${req.status === 'pending' ? 'bg-orange-100 text-orange-700' :
                                                   req.status === 'approved' ? 'bg-green-100 text-green-700' :
                                                      'bg-slate-100 text-slate-600'
                                                   }`}>
                                                   {req.status === 'pending' ? 'Ожидает' : req.status === 'approved' ? 'Одобрен' : 'Отклонен'}
                                                </span>
                                                {archiveOutcome?.priorAttemptCompleted && (
                                                   <span className="vz-admin-pill bg-amber-100 text-amber-800">
                                                      {archiveOutcome.note}
                                                   </span>
                                                )}
                                                <span className="vz-admin-pill bg-brand-50 text-brand-600">
                                                   {kindLabel}
                                                </span>
                                             </div>
                                             <div className="text-xs text-slate-500">{req.user?.email || '—'} • <span>{adminRoleLabel(req.user?.role)}</span></div>
                                             {req.requester?.name && req.request_kind !== 'self' && (
                                                <div className="text-[11px] text-brand-500 mt-0.5">Запросил: {req.requester.name}{req.requester.email ? ` · ${req.requester.email}` : ''}</div>
                                             )}
                                          </div>
                                       </div>
                                       <div className="vz-admin-note text-xs p-3">
                                          <span className="font-bold mr-1 not-italic">Причина:</span> {req.reason}
                                       </div>
                                       <div className="text-[10px] text-brand-400 mt-3 flex items-center gap-1 font-medium">
                                          <Calendar size={12} /> Создано: {new Date(req.created_at).toLocaleString('ru-RU')}
                                       </div>
                                       {persistedMissingNote && (
                                          <div className="mt-2 text-[11px] font-medium text-amber-800">{persistedMissingNote}</div>
                                       )}
                                    </div>
                                    {req.status === 'pending' && (
                                       <div className="flex flex-col gap-2 shrink-0 md:w-48 justify-center">
                                          <button
                                             disabled={deletionBusyKey !== null}
                                             onClick={() => handleApproveDeletion(req)}
                                             className="vz-admin-control vz-admin-danger-solid w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                          >
                                             <UserMinus size={14} /> Выполнить
                                          </button>
                                          <button
                                             onClick={() => handleRejectDeletion(req)}
                                             className="vz-secondary-action w-full py-2 flex items-center justify-center gap-2"
                                          >
                                             Отклонить
                                          </button>
                                       </div>
                                    )}
                                    </div>
                                    {archive && (
                                       <div className="vz-admin-note p-3">
                                          <button
                                             type="button"
                                             onClick={() => setOpenArchiveKey(openArchiveKey === archiveKey ? null : archiveKey)}
                                             className="vz-secondary-action px-4 w-full sm:w-auto" aria-expanded={openArchiveKey === archiveKey}
                                          >
                                             {openArchiveKey === archiveKey ? 'Скрыть архив' : 'Открыть архив'}
                                          </button>
                                          {openArchiveKey === archiveKey && <DeletionArchivePanel archive={archive} />}
                                       </div>
                                    )}
                                 </div>
                                 );
                              })
                           )}
                        </div>
                     </div>
                     <div className="vz-admin-panel overflow-hidden">
                        <div className="vz-admin-panel-heading p-4">
                           <div className="flex items-center justify-between gap-3 mb-4">
                              <h3 className="vz-admin-section-title">История выполненных удалений</h3>
                              <div className="text-[10px] text-brand-500 font-medium">Всего: {visibleDeletionArchives.length}</div>
                           </div>
                           <div className="flex flex-col sm:flex-row gap-3">
                              <SearchInput value={deletionHistoryQuery} onChange={setDeletionHistoryQuery} placeholder="Поиск по имени или ID" className="vz-cabinet-search sm:flex-1" />
                              <select
                                 value={deletionHistoryType}
                                 onChange={(event) => setDeletionHistoryType(event.target.value as typeof deletionHistoryType)}
                                 className="vz-admin-field"
                              >
                                 <option value="ALL">Все типы</option>
                                 <option value="PROJECT">Проекты</option>
                                 <option value="CLIENT">Клиенты</option>
                                 <option value="DESIGNER">Дизайнеры</option>
                              </select>
                           </div>
                        </div>
                        <div className="divide-y divide-brand-100">
                           {visibleDeletionArchives.length === 0 ? (
                              <div className="px-6 py-14 text-center text-sm text-slate-500">
                                 {deletionHistoryQuery.trim() || deletionHistoryType !== 'ALL' ? 'Ничего не найдено' : 'История удалений пока пуста'}
                              </div>
                           ) : visibleDeletionArchives.map((archive) => {
                              const metadata = archiveMetadata(archive);
                              const archiveKey = `history:${archive.id}`;
                              const linkedRequestStatus = deletionRequests.find((req) => req.id === archive.requestId)?.status;
                              const outcome = describeDeletionArchiveOutcome({
                                 archiveStatus: metadata.status,
                                 linkedRequestStatus,
                                 sourceMissingCount: archive.snapshot?.source_missing_count,
                              });
                              const persistedMissingNote = metadata.status === 'COMPLETED' || outcome.priorAttemptCompleted
                                 ? deletionSourceMissingNote(archive.snapshot?.source_missing_count)
                                 : null;
                              const typeLabel = metadata.entityType === 'PROJECT' ? 'Проект' : metadata.entityType === 'DESIGNER' ? 'Дизайнер' : 'Клиент';
                              return (
                                 <div key={archive.id} data-deletion-history={archive.id} className="p-5 hover:bg-brand-50/40 transition-colors">
                                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                                       <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-2">
                                             <span className="font-bold text-sm text-slate-900">{metadata.displayName}</span>
                                             <span className="vz-admin-pill bg-brand-100 text-brand-700">{typeLabel}</span>
                                             <span className={`vz-admin-pill ${outcome.priorAttemptCompleted ? 'bg-amber-100 text-amber-800' : metadata.status === 'COMPLETED' ? 'bg-green-100 text-green-700' : metadata.status === 'FAILED' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                                                {outcome.badge}
                                             </span>
                                          </div>
                                          {outcome.note && outcome.note !== persistedMissingNote && (
                                             <div className="mt-1 text-[11px] font-medium text-amber-800">{outcome.note}</div>
                                          )}
                                          {persistedMissingNote && (
                                             <div className="mt-1 text-[11px] font-medium text-amber-800">{persistedMissingNote}</div>
                                          )}
                                          <div className="mt-1 break-all font-mono text-[10px] text-slate-400">ID: {metadata.entityId}</div>
                                          <div className="mt-2 text-xs text-slate-600">Причина: {metadata.reason}</div>
                                          <div className="mt-1 text-[11px] text-slate-500">Выполнил: {metadata.performedByName}</div>
                                       </div>
                                       <div className="shrink-0 text-[11px] text-slate-500">{new Date(archive.createdAt).toLocaleString('ru-RU')}</div>
                                    </div>
                                    <button
                                       type="button"
                                       onClick={() => setOpenArchiveKey(openArchiveKey === archiveKey ? null : archiveKey)}
                                       className="vz-secondary-action mt-3 px-4 w-full sm:w-auto" aria-expanded={openArchiveKey === archiveKey}
                                    >
                                       {openArchiveKey === archiveKey ? 'Скрыть архив' : 'Открыть архив'}
                                    </button>
                                    {openArchiveKey === archiveKey && <DeletionArchivePanel archive={archive} />}
                                 </div>
                              );
                           })}
                        </div>
                     </div>
                     </div>
                  )}
               </div>
               </div>
             </div>
            </div>
            <nav className="vz-mobile-nav md:hidden shrink-0" aria-label="Основные разделы администратора">
               <div className="vz-mobile-nav-inner">
                  {ADMIN_TABS.slice(0,4).map(({id,label,Icon})=><button key={id} type="button" className="vz-mobile-tab" data-active={adminTab===id} aria-current={adminTab===id?'page':undefined} onClick={()=>selectTab(id)}>
                    <span className="vz-mobile-tab-icon"><Icon size={21} strokeWidth={1.8} aria-hidden="true"/>{tabCount(id)>0&&<span className="vz-mobile-unread">{tabCount(id)>99?'99+':tabCount(id)}</span>}</span><span>{label}</span>
                  </button>)}
                  <button type="button" className="vz-mobile-tab" data-active={moreOpen||ADMIN_TABS.slice(4).some(t=>t.id===adminTab)} aria-haspopup="dialog" aria-expanded={moreOpen} onClick={()=>setMoreOpen(true)}>
                    <span className="vz-mobile-tab-icon"><Menu size={21} strokeWidth={1.8} aria-hidden="true"/>{pendingDeletions>0&&<span className="vz-mobile-unread">{pendingDeletions>99?'99+':pendingDeletions}</span>}</span><span>Ещё</span>
                  </button>
               </div>
            </nav>
            <Modal isOpen={moreOpen} onClose={()=>setMoreOpen(false)} title="Кабинет администратора" maxWidth="max-w-lg" panelClassName="vz-more-sheet" animationClass="vz-more-enter" placement="bottom" followVisualViewport>
               <p className="vz-more-label">Управление сервисом</p>
               {ADMIN_TABS.slice(4).map(({id,label,Icon})=><button key={id} type="button" className="vz-more-row" data-active={adminTab===id} onClick={()=>selectTab(id)}><Icon size={20} aria-hidden="true"/><span>{label}</span>{tabCount(id)>0&&<span className="vz-admin-count">{tabCount(id)}</span>}<ChevronRight size={16} aria-hidden="true"/></button>)}
               <button type="button" className="vz-more-row" onClick={()=>{setMoreOpen(false);onOpenProfile();}}><UserIcon size={20} aria-hidden="true"/><span>Личный кабинет</span><ChevronRight size={16} aria-hidden="true"/></button>
               <p className="vz-more-label vz-more-service-label">Сервис</p>
               <MobileServiceMenu onClose={()=>setMoreOpen(false)} onOpenSupportChat={onOpenSupport} onOpenKnowledge={onOpenKnowledge}/>
            </Modal>
         </div>
         {/* Mobile full-screen chat overlay — bypasses all flex-chain height issues */}
         {adminTab === 'SUPPORT' && activeSupportTabId && (
            <div className="vz-admin vz-admin-chat-overlay md:hidden absolute inset-0 z-50 flex flex-col bg-white">
               <div className="vz-admin-panel-heading p-3 flex items-center gap-3 flex-shrink-0">
                  <button onClick={() => setActiveSupportTabId(null)} className="vz-admin-icon-action" aria-label="К обращениям">
                     <ArrowLeft size={20} />
                  </button>
                  <Avatar
                     url={openSupportTabs.find(u => u.id === activeSupportTabId)?.avatarUrl}
                     name={openSupportTabs.find(u => u.id === activeSupportTabId)?.name}
                     ownerId={activeSupportTabId}
                     size="sm"
                  />
                  <span className="font-bold text-sm text-brand-800 truncate flex-1">
                     {openSupportTabs.find(u => u.id === activeSupportTabId)?.name || 'Пользователь'}
                  </span>
                  <button
                     onClick={() => handleDeleteSupportThread(activeSupportTabId)}
                     className="vz-admin-icon-action vz-admin-delete"
                     title="Удалить диалог"
                  >
                     <Trash2 size={18} />
                  </button>
               </div>
               <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                  <Chat hideHeader
                     currentUser={currentUser}
                     messages={chatMessages}
                     onSendMessage={async (text, attachmentUrl, attachmentName) => {
                        try {
                           const isGuest = supportThreads.find(t => t.id === activeSupportTabId)?.isGuest;
                           const newMsg = await sendSupportMessage(
                              isGuest ? null : activeSupportTabId,
                              isGuest ? activeSupportTabId : null,
                              text,
                              'admin',
                              attachmentUrl
                           );
                           if (!isGuest) requestSupportTelegramNotify(newMsg.id);
                           setChatMessages(prev => {
                              if (prev.some(m => m.id === newMsg.id)) return prev;
                              return [...prev, newMsg];
                           });
                        } catch (e) { console.error(e) }
                     }}
                     onDeleteMessage={handleDeleteChatMessage}
                     projectId={`support-${activeSupportTabId}`}
                  />
               </div>
            </div>
         )}
         <CreateProjectModal
            isOpen={isCreateProjectOpen}
            onClose={() => setIsCreateProjectOpen(false)}
            designerId=""
            designers={designers}
            onProjectCreated={(newProject) => {
               setProjectsList(prev => [newProject, ...prev]);
               setIsCreateProjectOpen(false);
            }}
         />
      </>
   );
};
