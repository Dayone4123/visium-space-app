
import { ContentSkeleton } from '../ui/LoadingSkeleton';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { User, Project, ProjectStatus, UserRole, TabId, ChatMessage, OrgRole } from '../../types';
import {
    fetchProjects,
    fetchDesignerClients,
    fetchDesignerChats,
    ChatSummary,
    fetchMessages,
    sendMessage,
    markMessagesAsRead,
    subscribeToMessages,
    applyChatRealtime,
    fetchSupportMessages,
    subscribeToSupportMessages,
    sendSupportMessage,
    markSupportMessagesAsRead,
    submitDesignerDeletionRequest,
    fetchMyPendingDeletionMarks,
    requestChatTelegramNotify,
    requestSupportTelegramNotify,
    requestDeletionRequestFiledTelegramNotify,
    dismissOwnBetaNotice,
} from '../../services/dataService';
import { VOICE_MESSAGE_TEXT } from '../../services/voiceMessage';
import { clientIdsWithPendingDeletion, projectIdsWithPendingDeletion } from '../../services/publicGate';
import {
    beginInboxSeed,
    seedChatInbox,
    setInboxMessengerFocus,
    startDesignerInbox,
    useChatInbox,
} from '../../services/chatInboxStore';
import { ProjectWorkspace } from './ProjectWorkspace';
import { CreateProjectModal } from '../CreateProjectModal';
import { ProjectCard } from '../ProjectCard';
import { Chat } from '../Chat';
import { Avatar } from '../Avatar';
import { DesignerBetaNotice } from '../DesignerBetaNotice';
import { HScrollTabs } from '../HScrollTabs';
import { DesignerMobileNav } from './DesignerMobileNav';
import { useAdaptiveCabinetHeader } from './useAdaptiveCabinetHeader';
import { matchesSearch, SearchInput } from '../SearchInput';
import { DeletionRequestModal, DesignerDeletionKind } from '../DeletionRequestModal';
import { EmployeesPanel } from '../employees/EmployeesPanel';
import { WorkspaceAnalytics } from '../analytics/WorkspaceAnalytics';
import { ProductLibraryPage } from '../ProductLibraryPage';
import { Plus, FolderOpen, MessageCircle, Mail, Phone, MapPin, Trash2, ArrowLeft, ChevronRight, LifeBuoy, User as UserIcon } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'react-hot-toast';

interface DesignerDashboardProps {
    currentUser: User;
    onLogout: () => void;
    onOpenSupport: () => void;
    onOpenProfile: () => void;
    onOpenKnowledge: (docId?: number) => void;
    onUserUpdate: (user: User) => void;
}

export type DesignerTab = 'PROJECTS' | 'ANALYTICS' | 'CLIENTS' | 'CHATS' | 'EMPLOYEES' | 'LIBRARY';

export const DesignerDashboard: React.FC<DesignerDashboardProps> = ({ currentUser, onLogout, onOpenSupport, onOpenProfile, onOpenKnowledge, onUserUpdate }) => {
    const navigate = useNavigate();
    const location = useLocation();

    const [activeTab, setActiveTab] = useState<DesignerTab>('PROJECTS');
    const [projectsList, setProjectsList] = useState<Project[]>([]);
    const [clientsList, setClientsList] = useState<User[]>([]);
    const [pendingDeletionClientIds, setPendingDeletionClientIds] = useState<string[] | null>(null);
    const [pendingDeletionProjectIds, setPendingDeletionProjectIds] = useState<string[] | null>(null);
    const [chatsList, setChatsList] = useState<ChatSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [betaHidden, setBetaHidden] = useState(currentUser.betaNoticeOptOut === true);
    const [deletionBusy, setDeletionBusy] = useState(false);
    const [deletionTarget, setDeletionTarget] = useState<null | {
        kind: DesignerDeletionKind;
        name: string;
        userId: string;
        projectId?: string;
        email?: string;
    }>(null);

    // Messenger State
    const [viewingClientProjects, setViewingClientProjects] = useState<User | null>(null);
    const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
    const [activeChatMessages, setActiveChatMessages] = useState<ChatMessage[]>([]);
    const [hasOlderMessages, setHasOlderMessages] = useState(false);
    const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
    const [chatSearchQuery, setChatSearchQuery] = useState('');
    const [projectSearchQuery, setProjectSearchQuery] = useState('');
    const [clientSearchQuery, setClientSearchQuery] = useState('');

    const visibleProjects = projectsList.filter((project) => matchesSearch(projectSearchQuery, [
        project.name,
        project.client?.name,
        project.clientEmail,
        project.address,
    ]));
    const visibleClients = clientsList.filter((client) => matchesSearch(clientSearchQuery, [
        client.name,
        client.email,
        client.phone,
    ]));

    const urlProjectId = location.pathname.startsWith('/project/') ? location.pathname.split('/')[2] : null;
    const canManageTeam =
        currentUser.orgRole === OrgRole.ORG_DIRECTOR || !currentUser.organizationId;
    useAdaptiveCabinetHeader(!urlProjectId && !viewingClientProjects && (activeTab === 'PROJECTS' || activeTab === 'CLIENTS' || activeTab === 'LIBRARY' || (activeTab === 'CHATS' && !selectedChatId)), activeTab);

    useEffect(() => {
        if (currentUser.betaNoticeOptOut) setBetaHidden(true);
    }, [currentUser.betaNoticeOptOut]);

    const dismissBetaNotice = async (permanently: boolean) => {
        setBetaHidden(true);
        if (!permanently) return;
        try {
            await dismissOwnBetaNotice();
            onUserUpdate({ ...currentUser, betaNoticeOptOut: true });
        } catch {
            toast.error('Не удалось сохранить настройку');
        }
    };

    const [refreshKey, setRefreshKey] = useState(0);
    const [loadError, setLoadError] = useState(false);
    // --- INITIAL LOAD ---
    useEffect(() => {
        let disposed = false;
        setLoading(true);
        setLoadError(false);
        void fetchProjects(currentUser.id, UserRole.DESIGNER, currentUser.email, currentUser.organizationId)
            .then(projs => {
                if (disposed) return;
                setProjectsList(projs);
                void refreshChats(projs, () => !disposed);
            }, () => {
                if (disposed) return;
                setProjectsList([]);
                setLoadError(true);
            }).finally(() => { if (!disposed) setLoading(false); });
        return () => { disposed = true; };
    }, [currentUser.id, currentUser.email, currentUser.organizationId, refreshKey]);

    useEffect(() => {
        let disposed = false;
        void fetchDesignerClients(currentUser.id).then(clients => {
            if (!disposed) setClientsList(clients);
        }).catch(() => { if (!disposed) toast.error('Не удалось загрузить клиентов'); });
        void fetchMyPendingDeletionMarks().then(marks => {
            if (disposed) return;
            setPendingDeletionClientIds(marks ? marks.clientIds : null);
            setPendingDeletionProjectIds(marks ? marks.projectIds : null);
        }).catch(() => { if (!disposed) toast.error('Не удалось проверить запросы на удаление'); });
        return () => { disposed = true; };
    }, [currentUser.id, currentUser.email, currentUser.organizationId]);

    useEffect(() => {
        const refreshPending = () => {
            if (document.visibilityState === 'hidden') return;
            void fetchMyPendingDeletionMarks().then((marks) => {
                setPendingDeletionClientIds(marks ? marks.clientIds : null);
                setPendingDeletionProjectIds(marks ? marks.projectIds : null);
            });
        };
        document.addEventListener('visibilitychange', refreshPending);
        window.addEventListener('focus', refreshPending);
        return () => {
            document.removeEventListener('visibilitychange', refreshPending);
            window.removeEventListener('focus', refreshPending);
        };
    }, []);

    const refreshChats = async (projects?: Project[], active = () => true) => {
        try {
            beginInboxSeed();
            // 1. Fetch Project Chats (only returns projects WITH messages)
            const projectChats = await fetchDesignerChats(currentUser.id);

            // 2. Add ALL projects that don't have chats yet
            const allProjects = projects || projectsList;
            const chatProjectIds = new Set(projectChats.map(c => c.projectId));
            const missingProjectChats: ChatSummary[] = allProjects
                .filter(p => !chatProjectIds.has(p.id))
                .map(p => ({
                    projectId: p.id,
                    projectName: p.name,
                    clientName: p.client?.name || 'Клиент',
                    clientEmail: p.client?.email,
                    clientId: p.client?.id || p.clientId,
                    clientAvatar: p.client?.avatarUrl,
                    lastMessage: 'Начните общение',
                    lastMessageDate: undefined,
                    unreadCount: 0
                }));

            const allProjectChats = [...projectChats, ...missingProjectChats];

            // 3. Fetch Support Chat Data and Filter Out Dummy Projects
            const supportId = `support-${currentUser.id}`;
            let supportSummary: ChatSummary | null = null;
            try {
                const supportMsgs = await fetchSupportMessages(currentUser.id, 'user');
                const lastMsg = supportMsgs.length > 0 ? supportMsgs[supportMsgs.length - 1] : null;

                supportSummary = {
                    projectId: supportId,
                    projectName: 'Центр поддержки',
                    clientName: 'vizium', // Looks like official support
                    clientAvatar: 'SUPPORT_ICON',
                    lastMessage: lastMsg ? lastMsg.text : 'Напишите нам, если возникли вопросы',
                    lastMessageDate: lastMsg ? lastMsg.timestamp : undefined,
                    unreadCount: supportMsgs.filter(m => !m.isRead && m.senderId !== currentUser.id).length
                };
            } catch (e) {
                console.error("[refreshChats] Failed to load support chat summary", e);
            }

            // Filter out any manually created projects with names that conflict with Support
            const filteredProjectChats = allProjectChats.filter(c => {
                const name = c.projectName.toLowerCase();
                return !name.includes('поддержк') && !name.includes('служба заботы');
            });

            // 4. Combine and Sort
            const allChats = (supportSummary ? [supportSummary, ...filteredProjectChats] : filteredProjectChats)
                .filter(c => c && c.projectId);

            allChats.sort((a, b) => {
                const aId = a.projectId || '';
                const bId = b.projectId || '';
                if (aId.startsWith('support-')) return -1;
                if (bId.startsWith('support-')) return 1;
                if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
                const timeA = new Date(a.lastMessageDate || 0).getTime();
                const timeB = new Date(b.lastMessageDate || 0).getTime();
                return timeB - timeA;
            });

            if (!active()) return;
            setChatsList(allChats);
            seedChatInbox(allChats);
        } catch (err) {
            if (!active()) return;
            seedChatInbox(chatsList);
        }
    };

    const inbox = useChatInbox();

    useEffect(() => {
        const stop = startDesignerInbox(currentUser.id);
        return stop;
    }, [currentUser.id]);

    const prevUrlProjectId = useRef<string | null>(urlProjectId);
    useEffect(() => {
        const prev = prevUrlProjectId.current;
        prevUrlProjectId.current = urlProjectId;
        if (prev && !urlProjectId) {
            void refreshChats();
        }
    }, [urlProjectId]);

    useLayoutEffect(() => {
        const messengerId =
            !urlProjectId && activeTab === 'CHATS' && selectedChatId && !selectedChatId.startsWith('support-')
                ? selectedChatId
                : null;
        setInboxMessengerFocus(messengerId);
        return () => {
            if (messengerId) setInboxMessengerFocus(null);
        };
    }, [urlProjectId, activeTab, selectedChatId]);

    useEffect(() => {
        const inboxEmpty =
            Object.keys(inbox.unreadByProject).length === 0 &&
            Object.keys(inbox.lastByProject).length === 0;
        if (inboxEmpty) return;
        setChatsList((prev) => {
            let changed = false;
            const next = prev.map((chat) => {
                if (!chat.projectId || chat.projectId.startsWith('support-')) return chat;
                const unread = inbox.unreadByProject[chat.projectId];
                const last = inbox.lastByProject[chat.projectId];
                const unreadCount = unread ?? chat.unreadCount;
                const lastMessage = last?.text ?? chat.lastMessage;
                const lastMessageDate = last?.date ?? chat.lastMessageDate;
                if (
                    unreadCount === chat.unreadCount &&
                    lastMessage === chat.lastMessage &&
                    lastMessageDate === chat.lastMessageDate
                ) {
                    return chat;
                }
                changed = true;
                return { ...chat, unreadCount, lastMessage, lastMessageDate };
            });
            if (!changed) return prev;
            next.sort((a, b) => {
                const aId = a.projectId || '';
                const bId = b.projectId || '';
                if (aId.startsWith('support-')) return -1;
                if (bId.startsWith('support-')) return 1;
                if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
                return new Date(b.lastMessageDate || 0).getTime() - new Date(a.lastMessageDate || 0).getTime();
            });
            return next;
        });
    }, [inbox]);

    // --- MESSENGER LOGIC ---
    useEffect(() => {
        if (activeTab === 'CHATS' && selectedChatId) {
            setActiveChatMessages([]); // Clear previous messages immediately

            const isSupport = selectedChatId.startsWith('support-');

            if (isSupport) {
                // --- SUPPORT CHAT LOGIC ---
                const loadSupport = async () => {
                    const msgs = await fetchSupportMessages(currentUser.id, 'user');
                    setActiveChatMessages(msgs);
                    setHasOlderMessages(false);

                    // Acknowledge admin/VIZIUM replies, not the designer's own outgoing rows.
                    markSupportMessagesAsRead(currentUser.id, 'admin').then(() => {
                        setChatsList(prev => prev.map(c =>
                            c.projectId === selectedChatId ? { ...c, unreadCount: 0 } : c
                        ));
                    }).catch((err) => {
                        console.error('[support] mark as read failed', err);
                    });
                };
                loadSupport();

                const sub = subscribeToSupportMessages(currentUser.id, 'user', (payload) => {
                    setActiveChatMessages((prev) => applyChatRealtime(prev, payload));
                    if (payload.eventType === 'INSERT' && payload.new?.senderId === 'admin') {
                        markSupportMessagesAsRead(currentUser.id, 'admin').then(() => {
                            setChatsList(prev => prev.map(c =>
                                c.projectId === selectedChatId ? { ...c, unreadCount: 0 } : c
                            ));
                        }).catch((err) => {
                            console.error('[support] mark as read failed', err);
                        });
                    }
                });

                return () => sub.unsubscribe();

            } else {
                // --- PROJECT CHAT LOGIC ---
                fetchMessages(selectedChatId).then(msgs => {
                    setActiveChatMessages(msgs);
                    setHasOlderMessages(msgs.length === 100);
                });

                // Mark as read immediately on open
                markMessagesAsRead(selectedChatId, currentUser.id).then(() => {
                    // Update the sidebar list optimistically
                    setChatsList(prev => prev.map(c =>
                        c.projectId === selectedChatId ? { ...c, unreadCount: 0 } : c
                    ));
                });

                // Subscription
                const sub = subscribeToMessages(selectedChatId, (payload) => {
                    setActiveChatMessages((prev) => applyChatRealtime(prev, payload));
                    if (payload.eventType === 'INSERT' && payload.new) {
                        const newMsg = payload.new;
                        if (newMsg.senderId !== currentUser.id) {
                            markMessagesAsRead(selectedChatId, currentUser.id);
                        }
                    }
                });

                return () => sub.unsubscribe();
            }
        }
    }, [selectedChatId, activeTab, currentUser.id]);

    const loadOlderMessages = async () => {
        if (!selectedChatId || selectedChatId.startsWith('support-') || loadingOlderMessages || !hasOlderMessages) return;
        setLoadingOlderMessages(true);
        try {
            const older = await fetchMessages(selectedChatId, 0, 100, activeChatMessages[0]?.timestamp);
            setActiveChatMessages((current) => [...older, ...current]);
            setHasOlderMessages(older.length === 100);
        } finally {
            setLoadingOlderMessages(false);
        }
    };

    const handleProjectCreated = (newProj: Project) => {
        setProjectsList(prev => [newProj, ...prev]);
        setViewingClientProjects(null);
        navigate(`/project/${newProj.id}`);
    };

    const handleProjectUpdated = (updatedProject: Project) => {
        setProjectsList(prev => prev.map(project =>
            project.id === updatedProject.id ? { ...project, ...updatedProject } : project
        ));
    };

    const handleSendMessage = async (text: string, attachmentUrl?: string | null, attachmentName?: string) => {
        if (!selectedChatId) return;

        try {
            if (selectedChatId.startsWith('support-')) {
                // Send to Support
                const newMsg = await sendSupportMessage(currentUser.id, null, text, 'user', attachmentUrl);
                requestSupportTelegramNotify(newMsg.id);

                setActiveChatMessages(prev => {
                    if (prev.some(m => m.id === newMsg.id)) return prev;
                    return [...prev, newMsg];
                });
                refreshChats(); // Update list preview (last message)
            } else {
                // Optimistic UI Send to Project
                const tempId = `temp-${Date.now()}`;
                const optimisticMsg: any = {
                    id: tempId,
                    projectId: selectedChatId,
                    senderId: currentUser.id,
                    text,
                    attachmentUrl: attachmentUrl || null,
                    isRead: false,
                    createdAt: new Date().toISOString(),
                    sender: {
                        name: currentUser.name,
                        role: currentUser.role,
                        avatarUrl: currentUser.avatarUrl
                    }
                };

                setActiveChatMessages(prev => [...prev, optimisticMsg]);

                try {
                    const realMsg = await sendMessage(selectedChatId, currentUser.id, text, attachmentUrl);
                    setActiveChatMessages(prev => prev.map(m => m.id === tempId ? realMsg : m));
                    requestChatTelegramNotify(realMsg.id);
                    refreshChats();
                } catch (err) {
                    // Rollback on fail
                    setActiveChatMessages(prev => prev.filter(m => m.id !== tempId));
                    throw err;
                }
            }
        } catch (e) {
            console.error(e);
            alert('Ошибка отправки сообщения');
        }
    };

    const handleDeleteMessage = (msgId: string) => {
        setActiveChatMessages(prev => prev.filter(m => m.id !== msgId));
    };

    const handleDeleteProject = (project: Project) => {
        setDeletionTarget({
            kind: 'designer_project',
            name: project.name,
            userId: project.clientId || currentUser.id,
            projectId: project.id,
            email: project.client?.email || project.clientEmail,
        });
    };

    const handleClientClick = (client: User) => {
        setViewingClientProjects(client);
    };

    const syncPendingDeletions = async (confirmed?: { clientId?: string; projectId?: string }) => {
        const marks = await fetchMyPendingDeletionMarks();
        if (marks) {
            setPendingDeletionClientIds(marks.clientIds);
            setPendingDeletionProjectIds(marks.projectIds);
            return;
        }
        if (confirmed?.clientId) {
            setPendingDeletionClientIds((prev) => (
                prev?.includes(confirmed.clientId!) ? prev : [...(prev ?? []), confirmed.clientId!]
            ));
        }
        if (confirmed?.projectId) {
            setPendingDeletionProjectIds((prev) => (
                prev?.includes(confirmed.projectId!) ? prev : [...(prev ?? []), confirmed.projectId!]
            ));
        }
    };

    const handleDeleteClient = (clientId: string, clientName: string, clientEmail?: string) => {
        setDeletionTarget({
            kind: 'designer_client',
            name: clientName,
            userId: clientId,
            email: clientEmail,
        });
    };

    const submitDeletion = async (reason: string) => {
        if (!deletionTarget) return;
        setDeletionBusy(true);
        try {
            const created = await submitDesignerDeletionRequest({
                kind: deletionTarget.kind,
                targetUserId: deletionTarget.userId,
                targetProjectId: deletionTarget.projectId || null,
                reason,
            });
            requestDeletionRequestFiledTelegramNotify(created.id);
            if (deletionTarget.kind === 'designer_client') {
                await syncPendingDeletions({ clientId: created.user_id });
            } else if (created.target_project_id) {
                await syncPendingDeletions({ projectId: created.target_project_id });
            }
            toast.success('Запрос отправлен администратору');
            setDeletionTarget(null);
        } catch (e: any) {
            await syncPendingDeletions();
            toast.error(e?.message || 'Не удалось отправить запрос');
        } finally {
            setDeletionBusy(false);
        }
    };

    // 1. If Workspace is active, show it
    if (urlProjectId) {
        return (
            <ProjectWorkspace
                projectId={urlProjectId}
                currentUser={currentUser}
                onBack={() => navigate('/')}
                onLogout={onLogout}
                onProjectUpdated={handleProjectUpdated}
            />
        );
    }

    // 2. If viewing specific client's projects (Client Folder View)
    if (viewingClientProjects) {
        const clientProjects = projectsList.filter(p =>
            p.clientId === viewingClientProjects.id || (viewingClientProjects.email && p.clientEmail === viewingClientProjects.email)
        );

        return (
            <div className="h-full w-full overflow-y-auto bg-[#f9f8f7]">
                <div className="p-6 w-full mx-auto animate-fade-in pb-24">
                    <CreateProjectModal
                        isOpen={createModalOpen}
                        onClose={() => setCreateModalOpen(false)}
                        designerId={currentUser.id}
                        onProjectCreated={handleProjectCreated}
                    />
                    <DeletionRequestModal
                        open={Boolean(deletionTarget)}
                        kind={deletionTarget?.kind || 'designer_project'}
                        targetName={deletionTarget?.name || ''}
                        submitting={deletionBusy}
                        onClose={() => { if (!deletionBusy) setDeletionTarget(null); }}
                        onSubmit={submitDeletion}
                    />

                    <button
                        onClick={() => setViewingClientProjects(null)}
                        className="mb-6 flex items-center gap-2 text-brand-400 hover:text-brand-800 transition-colors w-fit text-xs font-bold uppercase tracking-widest"
                    >
                        <ArrowLeft size={16} /> Назад к списку клиентов
                    </button>

                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                        <div>
                            <h2 className="vz-dashboard-title mb-1">
                                Проекты клиента: {viewingClientProjects.name}
                            </h2>
                            {clientIdsWithPendingDeletion([viewingClientProjects.id], pendingDeletionClientIds).length > 0 && (
                                <p className="mt-1 text-xs font-semibold text-amber-800">Ожидает удаления</p>
                            )}
                            <p className="text-brand-500 text-xs uppercase tracking-widest font-medium">Архив и активные объекты пользователя</p>
                        </div>
                        <button
                            onClick={() => setCreateModalOpen(true)}
                            className="bg-brand-800 hover:bg-brand-900 text-white px-5 py-2 rounded-sm text-xs font-bold uppercase tracking-wider flex items-center gap-2 shadow-sm hover:shadow-md transition-all"
                        >
                            <Plus size={16} /> Создать проект
                        </button>
                    </div>

                    {clientProjects.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 gap-6 w-full">
                            {clientProjects.map(project => (
                                <ProjectCard
                                    key={project.id}
                                    project={project}
                                    currentUserRole={UserRole.DESIGNER}
                                    onClick={() => navigate(`/project/${project.id}`)}
                                    onDelete={handleDeleteProject}
                                    pendingDeletion={projectIdsWithPendingDeletion([project.id], pendingDeletionProjectIds).length > 0}
                                />
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-24 bg-white rounded-sm border-2 border-dashed border-brand-200">
                            <FolderOpen size={64} className="mx-auto mb-4 opacity-10" />
                            <p className="text-brand-500 font-medium">У этого клиента пока нет проектов.</p>
                            <button
                                onClick={() => setCreateModalOpen(true)}
                                className="mt-4 text-brand-600 hover:text-brand-800 font-bold uppercase tracking-widest text-[10px] transition-colors"
                            >
                                Создать проект сейчас
                            </button>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // Messenger View Content
    const renderMessenger = () => {
        const filteredChats = chatsList.filter(c =>
            (c.clientName || '').toLowerCase().includes(chatSearchQuery.toLowerCase()) ||
            (c.projectName || '').toLowerCase().includes(chatSearchQuery.toLowerCase())
        );

        const activeChatSummary = chatsList.find(c => c.projectId === selectedChatId);

        return (
            <div className="flex h-full min-h-0 flex-col overflow-hidden bg-white md:flex-row">
                {/* Sidebar: Chats List */}
                <div className={`vz-chat-list-pane flex h-full min-h-0 w-full flex-1 flex-col border-r border-brand-100 md:w-80 md:flex-none lg:w-96 ${selectedChatId ? 'hidden md:flex' : 'flex'}`}>
                    <div className="vz-chat-list-heading space-y-3 flex-shrink-0">
                        <div className="flex justify-between items-center">
                            <h2 className="vz-dashboard-title">Чаты</h2>
                            <div className="flex items-center gap-2">
                                <div className="bg-brand-50 px-2 py-1 rounded-full text-xs font-medium text-brand-600 whitespace-nowrap">
                                    {chatsList.reduce((acc, c) => acc + c.unreadCount, 0)} новых
                                </div>
                            </div>
                        </div>
                        <p className="vz-cabinet-description text-sm leading-relaxed text-brand-500">Переписка по проектам и связь с поддержкой.</p>
                        <SearchInput value={chatSearchQuery} onChange={setChatSearchQuery} placeholder="Поиск клиента или проекта..." className="vz-chat-search" />
                    </div>

                    <div className="vz-chat-list-scroll min-h-0 flex-1 overflow-y-auto overscroll-y-contain custom-scrollbar">
                        {filteredChats.length > 0 ? (
                            filteredChats.map(chat => {
                                const isSupport = chat.clientAvatar === 'SUPPORT_ICON';
                                return (
                                    <div
                                        key={chat.projectId}
                                        onClick={() => setSelectedChatId(chat.projectId)}
                                        className={`vz-cabinet-chat-row p-4 flex items-center gap-4 cursor-pointer transition-colors border-b border-brand-50
                                        ${selectedChatId === chat.projectId ? 'bg-brand-50 border-l-4 border-l-gray-900' : 'bg-white hover:bg-brand-50 border-l-4 border-l-transparent'}
                                    `}
                                    >
                                        <div className="relative flex-shrink-0">
                                            {isSupport ? (
                                                <div className="w-10 h-10 rounded-full bg-brand-800 text-white flex items-center justify-center">
                                                    <LifeBuoy size={20} />
                                                </div>
                                            ) : (
                                                <Avatar url={chat.clientAvatar} name={chat.clientName} ownerId={chat.clientId} size="md" />
                                            )}

                                            {chat.unreadCount > 0 && (
                                                <div className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-bold h-4 w-4 rounded-full flex items-center justify-center border border-white">
                                                    {chat.unreadCount}
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex justify-between items-baseline mb-0.5">
                                                <h4 className={`text-sm truncate ${chat.unreadCount > 0 || isSupport ? 'font-bold text-brand-800' : 'font-medium text-brand-700'}`}>
                                                    {chat.clientName}
                                                </h4>
                                                {chat.lastMessageDate && (
                                                    <span className="text-[10px] text-brand-400">
                                                        {new Date(chat.lastMessageDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                    </span>
                                                )}
                                            </div>
                                            <p className={`vz-chat-project-name text-[10px] font-bold uppercase tracking-tight mb-1 truncate ${isSupport ? 'text-brand-400' : 'text-brand-500'}`}>
                                                {chat.projectName}
                                            </p>
                                            <p className={`text-xs truncate ${chat.unreadCount > 0 ? 'text-brand-800 font-medium' : 'text-brand-500'}`}>
                                                {chat.lastMessage === VOICE_MESSAGE_TEXT
                                                    ? '🎤 Голосовое сообщение'
                                                    : chat.lastMessage || <span className="italic opacity-50">Нет сообщений</span>}
                                            </p>
                                        </div>
                                        <ChevronRight size={14} className="text-brand-300" />
                                    </div>
                                );
                            })
                        ) : (
                            <div className="vz-action-empty"><MessageCircle size={28} aria-hidden="true"/><p>Диалоги не найдены</p><span>{chatSearchQuery.trim()?'Измените запрос или вернитесь к списку диалогов.':'Переписка по проектам появится здесь.'}</span>{chatSearchQuery.trim()&&<button type="button" onClick={()=>setChatSearchQuery('')}>Показать все диалоги</button>}</div>
                        )}
                    </div>
                </div>

                {/* Chat Area */}
                <div className={`vz-chat-area flex-1 flex flex-col min-h-0 bg-brand-50/30 ${!selectedChatId ? 'hidden md:flex' : 'flex'}`}>
                    {selectedChatId ? (
                        <>
                            {/* Chat Header for Mobile & Desktop context */}
                            <div className="vz-chat-header flex items-center gap-3 p-4 bg-white border-b border-brand-50 shadow-sm z-10 flex-shrink-0">
                                <button onClick={() => setSelectedChatId(null)} className="md:hidden text-brand-400 p-1"><ArrowLeft size={20} /></button>
                                <div className="flex items-center gap-3">
                                    {activeChatSummary?.clientAvatar === 'SUPPORT_ICON' ? (
                                        <div className="w-8 h-8 rounded-full bg-brand-800 text-white flex items-center justify-center"><LifeBuoy size={16} /></div>
                                    ) : (
                                        <Avatar url={activeChatSummary?.clientAvatar} name={activeChatSummary?.clientName} ownerId={activeChatSummary?.clientId} size="sm" />
                                    )}
                                    <div>
                                        <span className="font-bold text-sm text-brand-800 block leading-tight">{activeChatSummary?.clientName}</span>
                                        <span className="text-[10px] text-brand-500 uppercase tracking-wider">{activeChatSummary?.projectName}</span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex-1 overflow-hidden min-h-0 relative flex flex-col">
                                <Chat
                                    currentUser={currentUser}
                                    messages={activeChatMessages}
                                    onSendMessage={handleSendMessage}
                                    onDeleteMessage={handleDeleteMessage}
                                    projectId={selectedChatId}
                                    hideHeader={selectedChatId.startsWith('support-')}
                                    hasOlderMessages={hasOlderMessages}
                                    loadingOlderMessages={loadingOlderMessages}
                                    onLoadOlderMessages={loadOlderMessages}
                                    customTitle={activeChatSummary?.projectName || "Чат"}
                                />
                            </div>
                        </>
                    ) : (
                        <div className="flex-1 flex flex-col items-center justify-center text-brand-400 text-center p-8">
                            <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-sm mb-4">
                                <MessageCircle size={40} className="opacity-20" />
                            </div>
                            <h3 className="vz-section-title text-brand-800 mb-1">Ваши сообщения</h3>
                            <p className="text-sm max-w-xs">Выберите чат слева, чтобы начать общение с клиентом или поддержкой.</p>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="vz-dashboard relative h-full w-full bg-brand-50 flex flex-col overflow-hidden animate-fade-in-up">
            <CreateProjectModal
                isOpen={createModalOpen}
                onClose={() => setCreateModalOpen(false)}
                designerId={currentUser.id}
                onProjectCreated={handleProjectCreated}
            />
            <DeletionRequestModal
                open={Boolean(deletionTarget)}
                kind={deletionTarget?.kind || 'designer_client'}
                targetName={deletionTarget?.name || ''}
                submitting={deletionBusy}
                onClose={() => { if (!deletionBusy) setDeletionTarget(null); }}
                onSubmit={submitDeletion}
            />

            <div className="vz-dashboard-bar hidden md:block p-4 md:p-6 pb-0 flex-shrink-0 bg-brand-50/80 z-10 sticky top-0">
                <div className="vz-dashboard-navigation flex flex-col md:flex-row justify-between items-stretch md:items-end mb-0 gap-3">
                    <HScrollTabs activeKey={activeTab}>
                        <button
                            type="button"
                            onClick={() => setActiveTab('PROJECTS')}
                            data-active={activeTab === 'PROJECTS'} className="vz-dashboard-tab whitespace-nowrap flex-shrink-0 cursor-pointer"
                        >
                            Проекты
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('CLIENTS')}
                            data-active={activeTab === 'CLIENTS'} className="vz-dashboard-tab whitespace-nowrap flex-shrink-0 cursor-pointer"
                        >
                            Клиенты
                        </button>
                        {canManageTeam && (
                            <button
                                type="button"
                                onClick={() => setActiveTab('EMPLOYEES')}
                                data-active={activeTab === 'EMPLOYEES'} className="vz-dashboard-tab whitespace-nowrap flex-shrink-0 cursor-pointer"
                            >
                                {currentUser.organizationId ? 'Сотрудники' : 'Студия'}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setActiveTab('CHATS')}
                            data-active={activeTab === 'CHATS'} className="vz-dashboard-tab whitespace-nowrap flex-shrink-0 relative cursor-pointer"
                        >
                            Сообщения
                            {chatsList.reduce((acc, c) => acc + c.unreadCount, 0) > 0 && (
                                <span className="ml-2 bg-brand-700 text-white text-[9px] rounded-full px-1.5 py-0.5 align-top shadow-sm">
                                    {chatsList.reduce((acc, c) => acc + c.unreadCount, 0)}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('LIBRARY')}
                            data-active={activeTab === 'LIBRARY'} className="vz-dashboard-tab whitespace-nowrap flex-shrink-0 cursor-pointer"
                        >
                            Библиотека товаров
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('ANALYTICS')}
                            data-active={activeTab === 'ANALYTICS'} className="vz-dashboard-tab whitespace-nowrap flex-shrink-0 cursor-pointer"
                        >
                            Аналитика
                        </button>
                    </HScrollTabs>

                    {activeTab === 'PROJECTS' && (
                        <div className="hidden md:flex items-center mb-2 flex-shrink-0">
                            <button type="button" onClick={() => setCreateModalOpen(true)} className="vz-primary-action bg-brand-800 text-white px-5 py-2.5 flex items-center gap-2">
                                <Plus size={14} /> Новый проект
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Main Dynamic Content Area */}
            <div className="vz-dashboard-content flex-1 min-h-0 overflow-hidden relative">
                {activeTab === 'PROJECTS' && (
                    <div className="vz-cabinet-section h-full overflow-y-auto p-6 pb-24 animate-fade-in">
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <h2 className="vz-dashboard-title min-w-0">Ваши проекты</h2>
                            <button type="button" aria-label="Создать новый проект" onClick={() => setCreateModalOpen(true)} className="vz-primary-action md:hidden bg-brand-800 text-white rounded-full min-h-11 px-3 py-2 flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap">
                                <Plus size={16} aria-hidden="true" /> Создать
                            </button>
                        </div>
                        <p className="vz-cabinet-description mb-4 text-sm leading-relaxed text-brand-500">Управляйте проектами, материалами и согласованиями с клиентами.</p>
                        <SearchInput value={projectSearchQuery} onChange={setProjectSearchQuery} placeholder="Поиск по проектам" className="vz-cabinet-search mb-5 max-md:[&_input]:rounded-xl max-md:[&_input]:shadow-none" />
                        {loading ? <ContentSkeleton kind="projects" label="Загрузка проектов"/> : loadError ? (
                            <div role="alert" className="p-6 text-center text-sm text-brand-700">
               Не удалось загрузить проекты. <button type="button" className="p-2 font-semibold underline" onClick={() => setRefreshKey(key => key + 1)}>Повторить</button>
            </div>
                        ) : visibleProjects.length === 0 ? (
                            <div className="vz-action-empty">
                                <FolderOpen size={32} aria-hidden="true"/>
                                <p>{projectSearchQuery.trim() ? 'Ничего не найдено' : 'Проекты не найдены'}</p>
                                <span>{projectSearchQuery.trim()?'Проверьте название проекта или измените запрос.':'Создайте первый проект, чтобы собрать материалы и согласования в одном месте.'}</span>
                                {projectSearchQuery.trim()?<button type="button" onClick={()=>setProjectSearchQuery('')}>Показать все проекты</button>:<button type="button" onClick={()=>setCreateModalOpen(true)}><Plus size={16}/> Создать первый проект</button>}
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 gap-6">
                                {visibleProjects.map(project => (
                                    <ProjectCard
                                        key={project.id}
                                        project={project}
                                        currentUserRole={UserRole.DESIGNER}
                                        onClick={() => navigate(`/project/${project.id}`)}
                                        onDelete={handleDeleteProject}
                                        pendingDeletion={projectIdsWithPendingDeletion([project.id], pendingDeletionProjectIds).length > 0}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'LIBRARY' && <ProductLibraryPage account={currentUser.id} compactMobile/>}
                {activeTab === 'ANALYTICS' && (
                    <div className="vz-cabinet-analytics h-full overflow-y-auto p-4 md:p-6 pb-24">
                        <WorkspaceAnalytics role={UserRole.DESIGNER} />
                    </div>
                )}

                {activeTab === 'CLIENTS' && (
                    <div className="vz-cabinet-section h-full overflow-y-auto p-6 pb-24 animate-fade-in">
                        <header className="mb-4 space-y-2"><h2 className="vz-dashboard-title">Ваши клиенты</h2><p className="vz-cabinet-description text-sm leading-relaxed text-brand-500">Контакты заказчиков и быстрый переход к их проектам.</p></header>
                        <SearchInput value={clientSearchQuery} onChange={setClientSearchQuery} placeholder="Поиск по клиентам" className="vz-cabinet-search mb-5" />
                        {/* Replaced constraint with Full Width Grid */}
                        {visibleClients.length === 0 ? (
                            <div className="vz-action-empty"><p>{clientSearchQuery.trim()?'Ничего не найдено':'Список клиентов пуст'}</p><span>{clientSearchQuery.trim()?'Попробуйте другое имя или очистите поиск.':'Здесь появятся клиенты после их добавления к проектам.'}</span>{clientSearchQuery.trim()&&<button type="button" onClick={()=>setClientSearchQuery('')}>Показать всех клиентов</button>}</div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 w-full">
                                {visibleClients.map(client => (
                                    <div
                                        key={client.id}
                                        onClick={() => handleClientClick(client)}
                                        className="vz-client-card vz-cabinet-client bg-white p-6 border border-subtle rounded-[24px] hover-card cursor-pointer flex flex-col justify-between"
                                    >
                                        <div className="flex items-start justify-between mb-4">
                                            <div className="flex items-center gap-4">
                                                <Avatar url={client.avatarUrl} name={client.name} ownerId={client.id} size="lg" />
                                                <div className="min-w-0">
                                                    <h3 className="vz-entity-title text-base text-brand-800 truncate max-w-[150px]">{client.name}</h3>
                                                    <div className="vz-client-role flex items-center gap-1.5 text-[10px] text-brand-400 uppercase tracking-widest mt-0.5">
                                                        <UserIcon size={10} /> Клиент
                                                    </div>
                                                    {clientIdsWithPendingDeletion([client.id], pendingDeletionClientIds).length > 0 && (
                                                        <p className="mt-1 text-[10px] font-semibold normal-case tracking-normal text-amber-800">Ожидает удаления</p>
                                                    )}
                                                </div>
                                            </div>
                                            <button
                                                onClick={(e) => { e.stopPropagation(); handleDeleteClient(client.id, client.name, client.email); }}
                                                className="text-brand-300 hover:text-red-500 transition-colors p-1"
                                                title="Удалить"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>

                                        <div className="vz-client-contacts space-y-3 mb-6">
                                            <div className="flex items-center gap-3 text-sm text-slate-600 truncate bg-brand-50 p-2 rounded-md">
                                                <Mail size={14} className="text-slate-400 flex-shrink-0" />
                                                <span className="truncate font-medium">{client.email}</span>
                                            </div>
                                            <div className="flex items-center gap-3 text-sm text-slate-600 truncate bg-brand-50 p-2 rounded-md">
                                                <Phone size={14} className="text-slate-400 flex-shrink-0" />
                                                <span className="font-medium">{client.phone || 'Не указан'}</span>
                                            </div>
                                            <div className="flex items-center gap-3 text-sm text-slate-600 truncate bg-brand-50 p-2 rounded-md">
                                                <MapPin size={14} className="text-slate-400 flex-shrink-0" />
                                                <span className="font-medium">{client.city || 'Не указан'}</span>
                                            </div>
                                        </div>

                                        <button
                                            className="vz-primary-action w-full py-2.5 bg-brand-800 text-white hover:bg-brand-700 rounded-md text-xs font-bold uppercase tracking-widest shadow-sm transition-all flex items-center justify-center gap-2"
                                        >
                                            <FolderOpen size={14} /> Проекты клиента
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'EMPLOYEES' && canManageTeam && (
                    <EmployeesPanel currentUser={currentUser} onUserUpdate={onUserUpdate} />
                )}

                {activeTab === 'CHATS' && renderMessenger()}
            </div>

            {!(activeTab === 'CHATS' && selectedChatId) && (
                <DesignerMobileNav activeTab={activeTab} onSelect={setActiveTab} canManageTeam={canManageTeam} hasOrganization={Boolean(currentUser.organizationId)} unread={chatsList.reduce((sum, chat) => sum + chat.unreadCount, 0)} onOpenProfile={onOpenProfile} onOpenSupport={onOpenSupport} onOpenKnowledge={onOpenKnowledge} />
            )}

            <style dangerouslySetInnerHTML={{
                __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #e0dbd6; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #cbc1b9; }
      `}} />
        </div>
    );
};
