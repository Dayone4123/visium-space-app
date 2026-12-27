
import { ContentSkeleton } from '../ui/LoadingSkeleton';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { User, Project, TabId, FileStatus, ChatMessage, UserRole, ProjectFile, FileLifecycleStatus } from '../../types';
import { Sidebar } from '../Sidebar';
import { useCabinetTheme } from '../CabinetTheme';
import { useProjectTabScroll } from './useProjectTabScroll';
import { useAdaptiveCabinetHeader } from './useAdaptiveCabinetHeader';
import { Chat } from '../Chat';
import { FileCard } from '../FileCard';
import { ProcurementPositions } from '../ProcurementPositions';
import { FileUploader, OTHER_FILES_ACCEPT, PROJECT_FILE_MAX_MB } from '../FileUploader';
import { VisualizationBoard, UNASSIGNED_ROOM } from '../VisualizationBoard';
import { DrawingsBoard, DrawingUploadSelection } from '../DrawingsBoard';
import { classifyDrawing } from '../../services/drawingsService';
import { VisualizationViewer } from '../VisualizationViewer';
import { ApprovalModal } from '../ApprovalModal';
import { EditProjectModal } from '../EditProjectModal';
import { Modal } from '../Modal';
import { QuestionnaireTab } from '../QuestionnaireTab';
import { TABS, STATUS_COLORS, STATUS_LABELS, AlbumKind } from '../../constants';
import {
   fetchProjectDetails,
   fetchMessages,
   sendMessage,
   requestChatTelegramNotify,
   requestFileCommentTelegramNotify,
   requestFileDecisionTelegramNotify,
   uploadProjectFile,
   projectFileAtVersion,
   updateFileStatus,
   subscribeToMessages,
   applyChatRealtime,
   updateProject,
   markMessagesAsRead,
   clearFileRoomOnTab,
   requestProjectAssignedTelegramNotify,
} from '../../services/dataService';
import { handleRequestDeletion } from '../../services/fileDeletionService';
import { claimWorkspaceFileDeletion, fileDeletionUserMessage, finishWorkspaceFileDeletion } from '../../services/fileDeletionFlow';
import { canApproveDeletion, canEditProjectTab, canViewProjectJournal, canViewProjectTab, getFileDeletionMode, isPendingDeletion, isPlatformAdmin } from '../../services/orgPermissions';
import { acquireSyncLock, releaseSyncLock } from '../../services/syncSubmitLock';
import { DeletionApprovalQueue } from '../DeletionApprovalQueue';
import { ProjectActivityLog } from '../ProjectActivityLog';
import { recordClientSectionOpen } from '../../services/clientActivityService';
import { logFileViewActivity } from '../../services/activityLogService';
import { setInboxWorkspaceFocus } from '../../services/chatInboxStore';
import { Loader2, FolderOpen, Menu, AlertCircle, Download } from 'lucide-react';
import { ProjectOverview } from '../ProjectOverview';
import { ContractPrivacyNotice } from '../ContractPrivacyNotice';
import { UploadProgressWidget } from '../UploadProgressWidget';
import { RequiredActionCard } from '../RequiredActionCard';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
   startUploadBatch,
   updateUploadItem,
} from '../../services/uploadProgressStore';
import { supabase } from '../../services/supabase';
import { safeConsoleError, sanitizeLogValue } from '../../services/logSanitizer';

interface ProjectWorkspaceProps {
   projectId: string;
   currentUser: User;
   onBack: () => void;
   onLogout: () => void;
   onProjectUpdated?: (project: Project) => void;
}

const FILE_TABS = [
   TabId.MEASUREMENTS, TabId.CONTRACT,
   TabId.LAYOUTS, TabId.DRAWINGS, TabId.VISUALIZATIONS, TabId.FINAL_PROJECT, TabId.OTHER,
   TabId.PROCUREMENT
];

const albumRoomKey = (tab: TabId): 'layoutRooms' | 'drawingRooms' | 'visualizationRooms' | null => {
   if (tab === TabId.LAYOUTS) return 'layoutRooms';
   if (tab === TabId.DRAWINGS) return 'drawingRooms';
   if (tab === TabId.VISUALIZATIONS) return 'visualizationRooms';
   return null;
};

// Keep the exact edition opened by the client across background project updates.
const viewerFile = (files: ProjectFile[], item: ProjectFile): ProjectFile | undefined => {
   const live = files.find(file => file.id === item.id);
   if (!live || !item.displayedVersionId || live.displayedVersionId === item.displayedVersionId) return live;
   return live.versions?.some(v => v.id === item.displayedVersionId)
      ? projectFileAtVersion(live, item.displayedVersionId)
      : undefined;
};

export const ProjectWorkspace: React.FC<ProjectWorkspaceProps> = ({
   projectId,
   currentUser,
   onBack,
   onLogout,
   onProjectUpdated
}) => {
   const navigate = useNavigate();
   const location = useLocation();
   const [searchParams] = useSearchParams();

   const [project, setProject] = useState<Project | null>(null);
   const latestProject = useRef(project);
   latestProject.current = project;
   const [loading, setLoading] = useState(true);
   const [activeTab, setActiveTab] = useState<TabId>(TabId.ABOUT);
   const { scrollRef, rememberScroll } = useProjectTabScroll(
      JSON.stringify([currentUser.id, projectId]),
      activeTab,
      !loading && project?.id === projectId,
   );
   const changeActiveTab = (next: TabId) => {
      if (next === activeTab) return;
      // Capture the outgoing offset before its content can shrink or hide.
      rememberScroll();
      setActiveTab(next);
   };
   const [procurementExportRequest,setProcurementExportRequest]=useState(0);
   const [procurementView, setProcurementView] = useState<'positions' | 'files'>('positions');
   const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
   const [hasOlderMessages, setHasOlderMessages] = useState(false);
   const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
   const { evening, toggleTheme } = useCabinetTheme();
   const [isSidebarOpen, setIsSidebarOpen] = useState(false);

   const [pendingReview, setPendingReview] = useState<{ fileId: string; versionId: string } | null>(null);
   const statusLockRef = useRef(false);
   const [editProjectModalOpen, setEditProjectModalOpen] = useState(false);
   const [vizViewer, setVizViewer] = useState<{ files: ProjectFile[]; index: number } | null>(null);
   const onProjectUpdatedRef = useRef(onProjectUpdated);
   onProjectUpdatedRef.current = onProjectUpdated;

   const [albumRoomByTab, setAlbumRoomByTab] = useState<Partial<Record<TabId, string | null>>>({});

   // Quick Edit State
   const [quickEditField, setQuickEditField] = useState<'address' | 'area' | 'client' | null>(null);
   const [quickEditValue, setQuickEditValue] = useState('');
   const [isQuickSaving, setIsQuickSaving] = useState(false);

   useEffect(() => {
      const abortController = new AbortController();

      const loadData = async () => {
         setLoading(true);
         try {
            const projData = await fetchProjectDetails(
               projectId,
               currentUser.id,
               currentUser.role || 'CLIENT',
               currentUser.email,
               currentUser.organizationId,
            );
            if (abortController.signal.aborted) return;

            if (projData) {
               setProject(projData);
               const msgs = await fetchMessages(projectId);
               if (!abortController.signal.aborted) {
                  setChatMessages(msgs);
                  setHasOlderMessages(msgs.length === 100);
               }
            } else {
               onBack();
            }
         } catch (e) {
            if (!abortController.signal.aborted) console.error("Error loading project workspace:", e);
         } finally {
            if (!abortController.signal.aborted) setLoading(false);
         }
      };
      loadData();

      return () => {
         abortController.abort();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [projectId, currentUser.id, currentUser.role]);

   const loadOlderMessages = async () => {
      if (loadingOlderMessages || !hasOlderMessages) return;
      setLoadingOlderMessages(true);
      try {
         const older = await fetchMessages(projectId, 0, 100, chatMessages[0]?.timestamp);
         setChatMessages((current) => [...older, ...current]);
         setHasOlderMessages(older.length === 100);
      } finally {
         setLoadingOlderMessages(false);
      }
   };

   useEffect(() => {
      const tabParam = searchParams.get('tab') as TabId;
      if (tabParam && Object.values(TabId).includes(tabParam) && tabParam !== activeTab) {
         changeActiveTab(tabParam);
      }
   }, [searchParams]);


   useEffect(() => {
      if (project && canViewProjectTab(currentUser, activeTab)) recordClientSectionOpen(currentUser, project.id, activeTab);
   }, [project?.id, currentUser.id, currentUser.role, activeTab]);

   useEffect(() => {
      if (!project || !vizViewer) return;
      const file = vizViewer.files[vizViewer.index];
      if (file) logFileViewActivity(project.id, currentUser.id, file);
   }, [project?.id, currentUser.id, vizViewer?.index, vizViewer?.files]);

   useLayoutEffect(() => {
      if (activeTab === TabId.CONTACT) {
         setInboxWorkspaceFocus(projectId);
         return () => setInboxWorkspaceFocus(null);
      }
      setInboxWorkspaceFocus(null);
      return undefined;
   }, [activeTab, projectId]);

   useEffect(() => {
      if (!projectId) return;
      const sub = subscribeToMessages(projectId, (payload) => {
         if (payload.eventType === 'INSERT' && payload.new) {
            const newMsg = payload.new;
            const fromModerator = newMsg.sender?.role === UserRole.ADMIN || newMsg.senderId === 'admin';
            if (fromModerator && !isPlatformAdmin(currentUser)) return;
            setChatMessages((prev) => applyChatRealtime(prev, payload));
            if (activeTab === TabId.CONTACT && newMsg.senderId !== currentUser.id && !fromModerator) {
               markMessagesAsRead(projectId, currentUser.id);
            }
            return;
         }
         setChatMessages((prev) => applyChatRealtime(prev, payload));
      });
      return () => sub.unsubscribe();
   }, [projectId, activeTab, currentUser.id, currentUser.role]);

   useEffect(() => {
      if (!projectId) return;
      let active = true;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const refreshProject = () => {
         if (timer) clearTimeout(timer);
         timer = setTimeout(async () => {
            const next = await fetchProjectDetails(
               projectId,
               currentUser.id,
               currentUser.role || 'CLIENT',
               currentUser.email,
               currentUser.organizationId,
            );
            if (!active || !next) return;
            setProject(next);
            onProjectUpdatedRef.current?.(next);
            setVizViewer((current) => {
               if (!current) return current;
               const visible = current.files
                  .map((item) => viewerFile(next.files, item))
                  .filter((item): item is ProjectFile => Boolean(item));
               return visible.length ? { files: visible, index: Math.min(current.index, visible.length - 1) } : null;
            });
         }, 180);
      };

      const channel = supabase
         .channel(`project-live:${projectId}`)
         .on('postgres_changes', { event: '*', schema: 'public', table: 'files', filter: `project_id=eq.${projectId}` }, refreshProject)
         .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'projects', filter: `id=eq.${projectId}` }, refreshProject)
         .on('postgres_changes', { event: '*', schema: 'public', table: 'file_remarks', filter: `project_id=eq.${projectId}` }, refreshProject);

      if (project?.designerId) {
         channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${project.designerId}` }, refreshProject);
      }
      if (project?.clientId && project.clientId !== project.designerId) {
         channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${project.clientId}` }, refreshProject);
      }
      channel.subscribe();

      const onVisible = () => {
         if (document.visibilityState === 'visible') refreshProject();
      };
      window.addEventListener('focus', onVisible);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
         active = false;
         if (timer) clearTimeout(timer);
         supabase.removeChannel(channel);
         window.removeEventListener('focus', onVisible);
         document.removeEventListener('visibilitychange', onVisible);
      };
   }, [projectId, project?.designerId, project?.clientId, currentUser.id, currentUser.role, currentUser.email, currentUser.organizationId]);

   useEffect(() => {
      if (!project) return;
      const materialId = searchParams.get('material');
      const versionId = searchParams.get('version');
      if (!materialId) return;
      const found = project.files.find((file) => file.id === materialId);
      if (!found) {
         setVizViewer(null);
         toast.error('Материал по этой ссылке недоступен.');
         return;
      }
      if (found.materialKind === 'PROCUREMENT') {
         changeActiveTab(TabId.PROCUREMENT);
         setProcurementView('positions');
         setVizViewer(null);
         return;
      }
      if (versionId && !found.versions?.some(version => version.id === versionId)) {
         setVizViewer(null);
         toast.error('Версия по этой ссылке недоступна. Выберите материал в проекте.');
         return;
      }
      const selected = versionId ? projectFileAtVersion(found, versionId) : found;
      if (found.tabId === TabId.FINAL_PROJECT || found.tabId === TabId.OTHER) {
         // A section/deep link opens its standard page, never replaces it with
         // an automatic PDF overlay. The requested version remains on its card.
         changeActiveTab(found.tabId);
         setVizViewer(null);
         if (selected.displayedVersionId !== found.displayedVersionId) {
            setProject(current => current ? { ...current, files: current.files.map(file => file.id === found.id ? selected : file) } : current);
         }
         return;
      }
      setVizViewer({ files: [selected], index: 0 });
   }, [project?.id, searchParams]);

   // Mark as read when entering Chat tab
   useEffect(() => {
      if (activeTab === TabId.CONTACT && project) {
         markMessagesAsRead(project.id, currentUser.id);
      }
   }, [activeTab, project, currentUser.id]);

   useEffect(() => {
      if (!canViewProjectTab(currentUser, activeTab)) {
         changeActiveTab(TabId.ABOUT);
      }
   }, [activeTab, currentUser]);

   const handleTabSwitch = (newTab: TabId) => {
      if (!canViewProjectTab(currentUser, newTab)) return;
      changeActiveTab(newTab);
      navigate(`${location.pathname}?tab=${newTab}`, { replace: true });
   };

   const handleSendMessage = async (text: string, attachmentUrl?: string | null, attachmentName?: string) => {
      if (!currentUser || !project) return;
      if (isPlatformAdmin(currentUser)) return;
      try {
         const realMsg = await sendMessage(project.id, currentUser.id, text, attachmentUrl);
         const localMsg: ChatMessage = realMsg.sender
            ? realMsg
            : {
               ...realMsg,
               sender: {
                  name: currentUser.name,
                  role: currentUser.role,
                  avatarUrl: currentUser.avatarUrl,
               },
            };
         setChatMessages((prev) => {
            if (prev.some((m) => m.id === localMsg.id)) return prev;
            return [...prev, localMsg];
         });
         requestChatTelegramNotify(realMsg.id);
      } catch (e) {
         console.error("Send message error", e);
         throw e;
      }
   };

   const handleDeleteMessage = async (msgId: string) => {
      setChatMessages(prev => prev.filter(m => m.id !== msgId));
   };

   const handleFileUpload = async (
      files: File[],
      onProgress?: (current: number, total: number, fileName: string) => void,
      drawingSelection?: DrawingUploadSelection
   ) => {
      if (!project) return;

      const isAlbumTab = activeTab === TabId.VISUALIZATIONS || activeTab === TabId.LAYOUTS || activeTab === TabId.DRAWINGS;
      const albumRoom = albumRoomByTab[activeTab];
      const needsRoom = activeTab === TabId.VISUALIZATIONS;
      const selectedRoom = isAlbumTab
         && activeTab !== TabId.DRAWINGS
         && albumRoom
         && albumRoom !== UNASSIGNED_ROOM
         ? albumRoom
         : undefined;

      if (needsRoom && !selectedRoom) {
         toast.error('Сначала выберите или создайте комнату');
         return;
      }

      const queued = files;
      const uploadedFileNames: string[] = [];
      const failed: string[] = [];
      const failureReasons: string[] = [];
      startUploadBatch(queued);

      for (let i = 0; i < queued.length; i++) {
         const file = queued[i];
         onProgress?.(i + 1, queued.length, file.name);
         updateUploadItem(i, { status: 'uploading', loaded: 0 });
         try {
            const newFile = await uploadProjectFile(
               project.id,
               file,
               activeTab,
               currentUser,
               selectedRoom,
               (loaded, total) => {
                  updateUploadItem(i, {
                     status: 'uploading',
                     loaded,
                     size: total || file.size,
                  });
               }
            );
            updateUploadItem(i, { status: 'done', loaded: newFile.size || file.size, size: newFile.size || file.size });
            setProject(prev => prev ? ({
               ...prev,
               files: [newFile, ...prev.files]
            }) : null);
            if (activeTab === TabId.DRAWINGS && drawingSelection) {
               try {
                  await classifyDrawing(newFile.id, drawingSelection.typeKey, drawingSelection.roomIds, drawingSelection.floorLabel);
               } catch {
                  toast.error(`«${file.name}» сохранён. Не удалось назначить тип: используйте «Классификация» у файла.`, { duration: 8000 });
               }
            }
            uploadedFileNames.push(file.name);
         } catch (e: unknown) {
            safeConsoleError('Project upload failed', e);
            updateUploadItem(i, { status: 'error' });
            const rawMessage = e instanceof Error ? e.message
               : e && typeof e === 'object' && 'message' in e ? String(e.message) : '';
            const reason = String(sanitizeLogValue(rawMessage)).slice(0, 180);
            failed.push(file.name);
            failureReasons.push(reason);
         }
         await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }

      if (failed.length === 1 && uploadedFileNames.length === 0) {
         toast.error(`Не удалось загрузить «${failed[0]}»${failureReasons[0] ? `: ${failureReasons[0]}` : ''}`, { duration: 10000 });
      } else if (failed.length > 1 && uploadedFileNames.length === 0) {
         toast.error(`Не удалось загрузить ${failed.length} файлов`);
      } else if (failed.length > 0) {
         toast.error(`Загружено ${uploadedFileNames.length}, не удалось: ${failed.length}`);
      } else if (uploadedFileNames.length > 0) {
         toast.success(activeTab === TabId.FINAL_PROJECT || activeTab === TabId.OTHER || activeTab === TabId.MEASUREMENTS
            ? 'Файлы сохранены и доступны участникам проекта.'
            : 'Загружен черновик. Откройте материал и нажмите «На согласование», чтобы показать его клиенту.', { duration: 8000 });
      }
      if (failed.length > 0) throw new Error('Не все файлы удалось загрузить');

   };

   const handleDeleteFile = async (fileId: string) => {
      if (!project || getFileDeletionMode(currentUser) === 'hidden') return;
      const target = project.files.find((f) => f.id === fileId);
      if (!target || !claimWorkspaceFileDeletion(fileId, target.lifecycleStatus)) return;

      let succeeded = false;
      try {
         await handleRequestDeletion(fileId, project.id);
         succeeded = true;
         setProject((prev) => prev ? ({
            ...prev,
            files: prev.files.map((f) => f.id === fileId
               ? { ...f, lifecycleStatus: FileLifecycleStatus.PENDING_DELETION, deletionRequestedBy: currentUser.id }
               : f)
         }) : null);
         setVizViewer((prev) => prev ? ({
            ...prev,
            files: prev.files.map((f) => f.id === fileId
               ? { ...f, lifecycleStatus: FileLifecycleStatus.PENDING_DELETION, deletionRequestedBy: currentUser.id }
               : f),
         }) : prev);
         toast.success('Запрос на удаление отправлен');
      } catch (error) {
         toast.error(await fileDeletionUserMessage(error, 'request'));
      } finally {
         finishWorkspaceFileDeletion(fileId, succeeded);
      }
   };

   const fileDeleteHandler = getFileDeletionMode(currentUser) === 'hidden' ? undefined : handleDeleteFile;

   const handleAddVizRoom = async (name: string) => {
      if (!project) return;
      const label = name.trim();
      if (!label) return;
      const key = albumRoomKey(activeTab);
      if (!key) return;
      const current = [...new Set([...(project[key] || [])])];
      if (!current.includes(label)) {
         const next = [...current, label];
         try {
            await updateProject(project.id, { [key]: next });
            setProject((prev) => prev ? { ...prev, [key]: next } : prev);
         } catch (e) {
            console.error(e);
            alert('Не удалось сохранить комнату');
            return;
         }
      }
      setAlbumRoomByTab((prev) => ({ ...prev, [activeTab]: label }));
   };

   const handleRemoveVizRoom = async (name: string) => {
      if (!project) return;
      const key = albumRoomKey(activeTab);
      if (!key) return;
      if (!confirm(`Удалить комнату «${name}»? Файлы из неё перейдут в «Без комнаты».`)) return;
      try {
         await clearFileRoomOnTab(project.id, activeTab, name);
         const next = (project[key] || []).filter((r) => r !== name);
         await updateProject(project.id, { [key]: next });
         setProject((prev) => prev ? ({
            ...prev,
            [key]: next,
            files: prev.files.map((f) => f.tabId === activeTab && f.room === name ? { ...f, room: undefined } : f),
         }) : prev);
         setAlbumRoomByTab((prev) => prev[activeTab] === name ? { ...prev, [activeTab]: null } : prev);
      } catch (e) {
         console.error(e);
         alert('Не удалось удалить комнату');
      }
   };

   const handleStatusChange = async (
      fileId: string, status: FileStatus, commentTrigger?: string, displayedId?: string,
   ): Promise<boolean> => {
      if (!project || currentUser.role !== UserRole.CLIENT) return false;
      const file = project.files.find(item => item.id === fileId);
      const versionId = displayedId ?? file?.displayedVersionId;
      if (!file || !versionId || versionId !== file.reviewVersionId || isPendingDeletion(file)
         || !file.versions?.some(v => v.id === versionId && v.reviewState === 'SUBMITTED')) {
         toast.error('Эта версия недоступна для согласования. Проверьте актуальную версию.');
         return false;
      }
      if (commentTrigger === 'OPEN_MODAL' && !displayedId) {
         setPendingReview({ fileId, versionId });
         return false;
      }
      if (!acquireSyncLock(statusLockRef)) return false;
      const comment = commentTrigger?.trim() || undefined;
      try {
         const decision = await updateFileStatus(fileId, status, comment, versionId);
         setProject(current => current?.id === project.id ? {
            ...current,
            files: current.files.map(item => {
               if (item.id !== fileId || item.reviewVersionId !== versionId) return item;
               const versions = item.versions?.map(v => v.id === versionId && v.reviewState === 'SUBMITTED'
                  ? { ...v, reviewState: 'DECIDED' as const, decisionStatus: decision, decisionComment: comment }
                  : v);
               const updated = { ...item, versions };
               return item.displayedVersionId === versionId ? projectFileAtVersion(updated, versionId) : updated;
            }),
         } : current);
         window.dispatchEvent(new Event('vizium:refresh-attention'));
         void requestFileDecisionTelegramNotify(fileId).then(confirmed => {
            if (!confirmed) toast.error('Решение сохранено. Отправка уведомления дизайнеру не подтверждена.');
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Не удалось сохранить решение по файлу');
         return false;
      } finally {
         releaseSyncLock(statusLockRef);
      }
   };

   const handleApprovalSubmit = async (comment: string) => {
      if (!pendingReview || !project) throw new Error('Файл для правок не выбран');
      const { fileId, versionId } = pendingReview;
      const file = project.files.find(item => item.id === fileId);
      // The version RPC creates the remark and its history in the decision transaction.
      if (!await handleStatusChange(fileId, FileStatus.REVISION, comment, versionId)) {
         throw new Error('Правки не подтверждены');
      }
      const actionText = `Отправлен на доработку файл: "${file?.name || 'Без названия'}"\n\nКомментарий клиента:\n${comment}`;
      try {
         await sendMessage(project.id, currentUser.id, actionText);
         toast.success('Правки отправлены');
      } catch {
         toast.error('Правки сохранены, но сообщение в чат не отправилось');
      }
   };

   const refreshProjectVersions = async (preferredVersionId?: string) => {
      const next = await fetchProjectDetails(
         projectId,
         currentUser.id,
         currentUser.role || 'CLIENT',
         currentUser.email,
         currentUser.organizationId,
      );
      if (!next) return;
      if (preferredVersionId) {
         next.files = next.files.map((file) => file.versions?.some((version) => version.id === preferredVersionId)
            ? projectFileAtVersion(file, preferredVersionId)
            : file);
      }
      setProject(next);
      onProjectUpdatedRef.current?.(next);
      setVizViewer((current) => {
         if (!current) return current;
         const visible = current.files
            .map((item) => next.files.find((candidate) => candidate.id === item.id))
            .filter((item): item is ProjectFile => Boolean(item));
         return visible.length ? { files: visible, index: Math.min(current.index, visible.length - 1) } : null;
      });
   };

   const selectFileVersion = (fileId: string, versionId: string) => {
      setVizViewer(current => current ? {
         ...current,
         files: current.files.map(file => file.id === fileId ? projectFileAtVersion(file, versionId) : file),
      } : current);
   };
   const handleProjectUpdated = (updatedProj: Project) => {
      const current = latestProject.current;
      if (!current || current.id !== updatedProj.id || (current.version ?? 0) > (updatedProj.version ?? 0)) return;
      // Metadata responses do not include the current material list.
      const nextProject = { ...current, ...updatedProj, files: current.files, designer: current.designer };
      setProject(nextProject);
      onProjectUpdatedRef.current?.(nextProject);
   };

   // --- Quick Edit Handlers ---
   const openQuickEdit = (field: 'address' | 'area' | 'client') => {
      if (!project) return;
      setQuickEditField(field);
      if (field === 'address') setQuickEditValue(project.address || '');
      if (field === 'area') setQuickEditValue(project.area || '');
      if (field === 'client') setQuickEditValue(project.clientEmail || '');
   };

   const handleQuickSave = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!project || !quickEditField) return;

      setIsQuickSaving(true);
      try {
         const updates: any = {};
         if (quickEditField === 'address') updates.address = quickEditValue;
         if (quickEditField === 'area') updates.area = quickEditValue;
         if (quickEditField === 'client') updates.clientEmail = quickEditValue;
         updates.version = project.version; // Optimistic locking

         const previousEmail = (project.clientEmail || '').trim().toLowerCase();
         const updatedProj = await updateProject(project.id, updates);
         handleProjectUpdated(updatedProj);
         if (quickEditField === 'client') {
            const nextEmail = (quickEditValue || '').trim().toLowerCase();
            if (nextEmail && nextEmail !== previousEmail) {
               if (updatedProj.invitationDelivery === 'accepted') {
                  toast.success('Клиент изменён. Приглашение отправлено.');
               } else {
                  toast.error('Клиент изменён, но приглашение отправить не удалось. Новый клиент может войти на сайте со своей почтой.');
               }
               requestProjectAssignedTelegramNotify(project.id);
            }
         }
         setQuickEditField(null);
      } catch (err: any) {
         console.error(err);
         // Alert directly if it's an optimistic lock error
         if (err.message?.includes('OptimisticLockError')) {
            alert(err.message);
         } else {
            alert('Ошибка при сохранении. Проверьте данные.');
         }
      } finally {
         setIsQuickSaving(false);
      }
   };

   useAdaptiveCabinetHeader(
      !loading && project?.id === projectId && currentUser.role === UserRole.DESIGNER &&
      ([TabId.ABOUT, TabId.MEASUREMENTS, TabId.LAYOUTS, TabId.VISUALIZATIONS, TabId.DRAWINGS, TabId.PROCUREMENT, TabId.ACTIVITY_LOG].includes(activeTab)),
      projectId + ':' + activeTab,
      'project',
      isSidebarOpen || !!pendingReview || !!vizViewer || editProjectModalOpen || !!quickEditField,
   );

   if (loading) return <div className="vz-skeleton-screen w-full h-full overflow-hidden p-4 md:p-6"><ContentSkeleton kind="project" label="Загрузка проекта"/></div>;
   if (!project) return null;

   const viewerFiles = vizViewer?.files.map(item => viewerFile(project.files, item))
      .filter((item): item is ProjectFile => Boolean(item)) ?? [];
   const isFilesTab = FILE_TABS.includes(activeTab);
   const isAboutTab = activeTab === TabId.ABOUT;
   const isChatTab = activeTab === TabId.CONTACT;
   const isQuestionnaireTab = activeTab === TabId.QUESTIONNAIRE;
   const isJournalTab = activeTab === TabId.ACTIVITY_LOG;
   const isAlbumTab = activeTab === TabId.VISUALIZATIONS || activeTab === TabId.LAYOUTS || activeTab === TabId.DRAWINGS;
   const albumKind: AlbumKind = activeTab === TabId.LAYOUTS
      ? 'layouts'
      : activeTab === TabId.DRAWINGS
         ? 'drawings'
         : 'visualizations';
   const activeRoom = albumRoomByTab[activeTab] ?? null;
   const canEditActiveTab = canEditProjectTab(currentUser, activeTab);

   return (
      <div className="w-full h-full flex overflow-hidden">
         {/* Global Project Modals */}
         <EditProjectModal
            isOpen={editProjectModalOpen}
            onClose={() => setEditProjectModalOpen(false)}
            project={project}
            onProjectUpdated={handleProjectUpdated}
            currentUser={currentUser}
         />
         {pendingReview && <ApprovalModal
            key={pendingReview.versionId}
            isOpen
            onClose={() => setPendingReview(null)}
            onSubmit={handleApprovalSubmit}
         />}
         {vizViewer && viewerFiles.length > 0 && (
            <VisualizationViewer
               files={viewerFiles}
               index={Math.min(vizViewer.index, viewerFiles.length - 1)}
               onIndexChange={(i) => setVizViewer((prev) => prev ? { ...prev, index: i } : prev)}
               onClose={() => setVizViewer(null)}
               currentUser={currentUser}
               onStatusChange={handleStatusChange}
               onVersionsChanged={refreshProjectVersions}
               onVersionSelect={selectFileVersion}
               onCommentSent={(_text, _file, commentId) => {
                  if (currentUser.role === UserRole.CLIENT) return;
                  requestFileCommentTelegramNotify(commentId);
               }}
               kind={
                  vizViewer.files[0]?.tabId === TabId.LAYOUTS
                     ? 'layouts'
                     : vizViewer.files[0]?.tabId === TabId.DRAWINGS
                        ? 'drawings'
                        : 'visualizations'
               }
               onDelete={fileDeleteHandler}
            />
         )}

         {/* Quick Edit Modal */}
         <Modal
            isOpen={!!quickEditField}
            onClose={() => setQuickEditField(null)}
            title={
               quickEditField === 'address' ? 'Изменить адрес' :
                  quickEditField === 'area' ? 'Изменить площадь' : 'Изменить данные клиента'
            }
            maxWidth="max-w-md"
         >
            <form onSubmit={handleQuickSave} className="space-y-4">
               <div>
                  <label className="block text-[10px] uppercase tracking-wider text-brand-400 mb-2 font-bold">
                     {quickEditField === 'address' ? 'Адрес объекта' : quickEditField === 'area' ? 'Площадь (м²)' : 'Почта клиента'}
                  </label>
                  <input
                     autoFocus
                     className="w-full p-3 bg-brand-50 border border-brand-100 rounded-sm focus:border-brand-900 outline-none text-sm transition-colors"
                     value={quickEditValue}
                     onChange={(e) => setQuickEditValue(e.target.value)}
                     placeholder={quickEditField === 'client' ? 'client@example.com' : ''}
                  />
                  {quickEditField === 'client' && (
                     <p className="text-[10px] text-brand-400 mt-2">
                        Изменение почты приведёт к смене привязки проекта к аккаунту клиента.
                     </p>
                  )}
               </div>
               <div className="flex justify-end gap-3 pt-2">
                  <button type="button" onClick={() => setQuickEditField(null)} className="px-4 py-2 text-xs font-bold uppercase tracking-widest text-brand-400 hover:text-brand-900">Отмена</button>
                  <button type="submit" disabled={isQuickSaving} className="px-6 py-2 bg-brand-900 text-white rounded-sm text-xs font-bold uppercase tracking-widest hover:bg-black flex items-center gap-2">
                     {isQuickSaving && <Loader2 size={14} className="animate-spin" />}
                     Сохранить
                  </button>
               </div>
            </form>
         </Modal>

         <div className="h-full flex-shrink-0 hidden lg:block">
            <Sidebar
               evening={evening} onTheme={toggleTheme}
               activeTab={activeTab}
               onTabChange={handleTabSwitch}
               onLogout={onLogout}
               isOpen={isSidebarOpen}
               onClose={() => setIsSidebarOpen(false)}
               userRole={currentUser.role || UserRole.CLIENT}
               user={currentUser}
               projectId={project.id} // Pass Project ID to activate UnreadBadge
            />
         </div>

         <div className="lg:hidden">
            <Sidebar
               evening={evening} onTheme={toggleTheme}
               activeTab={activeTab}
               onTabChange={handleTabSwitch}
               onLogout={onLogout}
               isOpen={isSidebarOpen}
               onClose={() => setIsSidebarOpen(false)}
               userRole={currentUser.role || UserRole.CLIENT}
               user={currentUser}
               projectId={project.id} // Pass Project ID to activate UnreadBadge
            />
         </div>

         <main ref={scrollRef} onScroll={rememberScroll} data-project-scroll-container className={`flex-1 w-full max-w-full overflow-x-hidden relative flex flex-col bg-brand-50 overflow-y-auto motion-safe:animate-fade-in-up ${isAboutTab ? 'vz-overview-scroll' : 'motion-safe:scroll-smooth'}`}>

            <div className="vz-project-mobile-bar lg:hidden px-4 py-1 flex justify-between items-center bg-white/95 backdrop-blur-md flex-shrink-0 sticky top-0 z-30">
               <div className="flex min-w-0 items-center gap-2">
                  <button aria-label="Открыть меню" onClick={() => setIsSidebarOpen(true)} className="p-2.5 -ml-2 text-brand-600">
                     <Menu size={24} />
                  </button>
                  <span className="font-bold text-brand-900 truncate">{project.name}</span>
               </div>
            </div>

               <div className={`${isChatTab ? 'hidden' : 'block'} pb-[max(1.75rem,var(--vz-safe-bottom))] ${isAboutTab ? 'vz-summary shrink-0' : 'shrink-0 px-6 pt-6 lg:px-10 lg:pt-10'}`}>

               {!isChatTab && (
                  <RequiredActionCard key={currentUser.id + project.id} projectId={project.id} userId={currentUser.id} client={currentUser.role === UserRole.CLIENT} />
               )}
               <div className={isAboutTab ? 'block motion-safe:animate-fade-in' : 'hidden'}>
                  <ProjectOverview
                     project={project}
                     currentUser={currentUser}
                     onEdit={() => setEditProjectModalOpen(true)}
                     onOpenChat={() => handleTabSwitch(TabId.CONTACT)}
                     onProjectUpdated={handleProjectUpdated}
                  />
               </div>

               <div className={isFilesTab ? 'block animate-fade-in' : 'hidden'}>
                  {/* Updated Header with Description */}
                  <div className={`vz-project-section-heading border-b border-subtle ${activeTab === TabId.PROCUREMENT ? "mb-3 pb-2" : "mb-8 pb-4"}`}>
                     <h2 className="vz-project-section-title mb-1">
                        {TABS.find(t => t.id === activeTab)?.label}
                     </h2>
                     <p className="text-sm text-brand-500 leading-relaxed">
                        {TABS.find(t => t.id === activeTab)?.description}
                     </p>
                  </div>

                  {activeTab === TabId.PROCUREMENT && <>
                     <div className="vz-material-switch grid grid-cols-2 gap-1 mb-2 sm:max-w-sm" role="tablist" aria-label="Комплектация">
                        <button role="tab" aria-selected={procurementView === 'positions'} className="vz-material-segment min-h-[44px] px-4 py-2" onClick={() => setProcurementView('positions')}>Позиции</button>
                        <button role="tab" aria-selected={procurementView === 'files'} className="vz-material-segment min-h-[44px] px-4 py-2" onClick={() => setProcurementView('files')}>Файлы</button>
                     </div>
                     <div className="vz-procurement-tools mb-2"><details className="vz-material-help text-xs min-w-0 flex-1"><summary className="flex gap-1.5 items-center cursor-pointer min-h-[44px]"><AlertCircle size={15} aria-hidden="true" className="shrink-0 mt-0.5"/><span>Как устроена комплектация</span></summary><p className="mt-1 text-brand-500">Позиции — подбор предметов с количеством, ценами и согласованиями. Файлы — готовые таблицы и документы. Загруженный Excel хранится как документ; его строки не импортируются автоматически.</p>{procurementView === 'files' && canEditActiveTab && currentUser.role !== UserRole.CLIENT && project.files.filter(f=>f.tabId===TabId.PROCUREMENT&&f.filePurpose==='PRODUCT_PHOTO').length>0 && <div className="mt-2 space-y-1 text-brand-500"><p>Связанные фото сохранены в карточках. Если изображение было самостоятельным документом, верните его в список:</p>{project.files.filter(f=>f.tabId===TabId.PROCUREMENT&&f.filePurpose==='PRODUCT_PHOTO').map(f=><button key={f.id} type="button" className="block min-h-[44px] text-left underline" onClick={async()=>{const {error}=await supabase.rpc('procurement_photo_as_document',{p_file_id:f.id});if(error){toast.error('Не удалось вернуть документ');return;}setProject(prev=>prev?{...prev,files:prev.files.map(x=>x.id===f.id?{...x,filePurpose:'DOCUMENT'}:x)}:prev);}}>{f.name} — показать в Файлах</button>)}</div>}</details>
                     {procurementView === 'positions' && <div className="shrink-0"><button type="button" aria-label="Скачать Excel" className="vz-secondary-action vz-compact-action inline-flex items-center gap-1.5 px-3" onClick={()=>setProcurementExportRequest(n=>n+1)}><Download size={15}/>Excel</button></div>}</div>
                     {<div className={procurementView === 'positions' ? '' : 'hidden'}><ProcurementPositions project={project} currentUser={currentUser} canEdit={canEditActiveTab} targetFileId={project.files.find(f=>f.id===searchParams.get('material'))?.materialKind==='PROCUREMENT'?searchParams.get('material'):null} targetVersionId={searchParams.get('version')} exportRequest={procurementExportRequest} onFileAdded={file=>setProject(prev=>prev?{...prev,files:[...prev.files.filter(f=>f.id!==file.id),file]}:prev)} /></div>}
                  </>}
                  <div className={activeTab === TabId.PROCUREMENT && procurementView === 'positions' ? 'hidden' : ''}>
                  {activeTab === TabId.CONTRACT && (currentUser.role === UserRole.DESIGNER || currentUser.role === UserRole.ADMIN) && (
                     <ContractPrivacyNotice />
                  )}

                  {canApproveDeletion(currentUser) && (
                     <DeletionApprovalQueue
                        projectId={project.id}
                        files={project.files}
                        onApproved={(fileId) => {
                           setProject((prev) => prev ? ({
                              ...prev,
                              files: prev.files.filter((f) => f.id !== fileId)
                           }) : null);
                           setVizViewer((prev) => {
                              if (!prev) return prev;
                              const nextFiles = prev.files.filter((f) => f.id !== fileId);
                              if (nextFiles.length === 0) return null;
                              return { files: nextFiles, index: Math.min(prev.index, nextFiles.length - 1) };
                           });
                        }}
                        onRejected={(fileId) => {
                           setProject((prev) => prev ? ({
                              ...prev,
                              files: prev.files.map((f) => f.id === fileId
                                 ? { ...f, lifecycleStatus: FileLifecycleStatus.ACTIVE, deletionRequestedBy: null }
                                 : f)
                           }) : null);
                        }}
                     />
                  )}

                  {canEditActiveTab && currentUser.role !== UserRole.CLIENT && !isAlbumTab && (
                     <div className="mb-8">
                        <FileUploader
                           onUpload={handleFileUpload}
                           accept={activeTab === TabId.OTHER ? OTHER_FILES_ACCEPT : undefined}
                           hint={
                              activeTab === TabId.OTHER
                                 ? `PDF, изображения, документы и видео (MP4, MOV, WebM) до ${PROJECT_FILE_MAX_MB} МБ`
                                 : undefined
                           }
                        />
                     </div>
                  )}

                  {activeTab === TabId.DRAWINGS ? <DrawingsBoard
                     project={project} currentUser={currentUser}
                     canEdit={canEditActiveTab && currentUser.role !== UserRole.CLIENT}
                     onUpload={(files, selection) => handleFileUpload(files, undefined, selection)}
                     onOpen={file => setVizViewer({ files: [file], index: 0 })}
                     onDelete={fileDeleteHandler}
                  /> : isAlbumTab ? (
                     <VisualizationBoard
                        kind={albumKind}
                        files={project.files.filter((f) => f.tabId === activeTab)}
                        rooms={[...new Set([
                           ...((project[albumRoomKey(activeTab) || 'visualizationRooms'] || [])),
                           ...project.files.filter((f) => f.tabId === activeTab && f.room).map((f) => f.room as string),
                        ])]}
                        activeRoom={activeRoom}
                        currentUser={currentUser}
                        canUpload={canEditActiveTab && currentUser.role !== UserRole.CLIENT}
                        onSelectRoom={(room) => setAlbumRoomByTab((prev) => ({ ...prev, [activeTab]: room }))}
                        onAddRoom={handleAddVizRoom}
                        onRemoveRoom={handleRemoveVizRoom}
                        onUpload={handleFileUpload}
                        onViewImages={(images, startIndex) => setVizViewer({ files: images, index: startIndex })}
                        onViewPdf={(file) => setVizViewer({ files: [file], index: 0 })}
                        onStatusChange={handleStatusChange}
                        onDelete={fileDeleteHandler}
                     />
                  ) : (() => {
                     const currentFiles = project.files.filter(f => f.tabId === activeTab && f.materialKind !== 'PROCUREMENT' && (activeTab !== TabId.PROCUREMENT || f.filePurpose !== 'PRODUCT_PHOTO'));

                     return currentFiles.length === 0 ? (
                              <div className="text-center py-16 text-brand-400 bg-white/50 border border-subtle rounded-xl backdrop-blur-sm">
                                 <FolderOpen className="mx-auto mb-3 opacity-20 w-16 h-16 text-brand-300" />
                                 <p className="text-lg font-sans text-brand-500">
                                    В этом разделе пока нет файлов
                                 </p>
                                 <p className="text-sm mt-1 text-brand-400">Документы появятся здесь после загрузки</p>
                              </div>
                           ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 w-full">
                                 {currentFiles.map(file => (
                                    <FileCard
                                       key={file.id}
                                       file={file}
                                       userRole={currentUser.role || UserRole.CLIENT}
                                       onStatusChange={handleStatusChange}
                                       onView={(f) => setVizViewer({ files: [f], index: 0 })}
                                       onDelete={fileDeleteHandler}
                                       currentUser={currentUser}
                                    />
                                 ))}
                              </div>
                     );
                  })()}
                  </div>
               </div>
               <div className={isQuestionnaireTab ? 'vz-project-brief block animate-fade-in' : 'hidden'}>
                  <div className="vz-project-brief-intro mb-4">
                     <h2 className="vz-project-section-title mb-1">
                        {TABS.find(t => t.id === TabId.QUESTIONNAIRE)?.label}
                     </h2>
                     <p className="text-sm text-brand-500">
                        {TABS.find(t => t.id === TabId.QUESTIONNAIRE)?.description}
                     </p>
                  </div>
                  <QuestionnaireTab
                     projectId={project.id}
                     currentUser={currentUser}
                     canManage={canEditProjectTab(currentUser, TabId.QUESTIONNAIRE)}
                     designerId={project.designerId}
                     clientId={project.clientId}
                     projectInfo={{
                        projectName: project.name || '',
                        clientName: project.client?.name || '',
                        designerName: project.designer?.name || '',
                     }}
                  />
               </div>
               {isJournalTab && canViewProjectJournal(currentUser) && (
                  <ProjectActivityLog projectId={project.id} project={project} />
               )}
            </div>

            <div className={`flex-1 min-h-0 w-full ${isChatTab ? 'flex flex-col' : 'hidden'}`}>
               <div className="w-full h-full flex flex-col min-h-0 lg:p-3 bg-brand-50 animate-fade-in-up">
                  <div className="h-full w-full flex flex-col min-h-0">
                     <div className="flex-1 min-h-0 lg:border lg:border-subtle lg:rounded-xl bg-white lg:shadow-sm overflow-hidden flex flex-col">
                        <Chat
                           currentUser={currentUser}
                           messages={chatMessages}
                           onSendMessage={handleSendMessage}
                           onDeleteMessage={handleDeleteMessage}
                           projectId={project.id}
                           hasOlderMessages={hasOlderMessages}
                           loadingOlderMessages={loadingOlderMessages}
                           onLoadOlderMessages={loadOlderMessages}
                           isVisible={isChatTab}
                           readOnly={isPlatformAdmin(currentUser) || !canEditProjectTab(currentUser, TabId.CONTACT)}
                        />
                     </div>
                  </div>
               </div>
            </div>
         </main>
         <UploadProgressWidget />
      </div>
   );
};
