import React, { useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import {
  Building2,
  ExternalLink,
  Home,
  Image,
  Layers,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Ruler,
  Palette,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { Project, ProjectStatus, User, UserRole } from '../types';
import { openSafeExternal } from '../services/safeUrl';
import { StorageImage } from './StorageImage';
import { projectLifeLabel } from '../constants';
import { Avatar } from './Avatar';
import { ProjectTimeline, WORKFLOW_STAGES, WorkflowStageId } from './ProjectTimeline';
import { tryInviteClient, isBlankProjectConcept, updateProject, requestProjectStageTelegramNotify } from '../services/dataService';
import { logProjectActivity } from '../services/activityLogService';

interface ProjectOverviewProps {
  project: Project;
  currentUser: User;
  onEdit: () => void;
  onOpenChat: () => void;
  onProjectUpdated: (project: Project) => void;
}

const parseStageList = (raw: unknown): WorkflowStageId[] => {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is WorkflowStageId => typeof id === 'string' && WORKFLOW_STAGES.some((stage) => stage.id === id));
};

const resolveCompleted = (project: Project): WorkflowStageId[] => {
  const fromDb = parseStageList(project.workflowCompleted);
  if (fromDb.length > 0) return fromDb;
  if (project.status === ProjectStatus.COMPLETED) {
    return WORKFLOW_STAGES.map((stage) => stage.id);
  }
  return [];
};

export const ProjectOverview: React.FC<ProjectOverviewProps> = ({
  project,
  currentUser,
  onEdit,
  onOpenChat,
  onProjectUpdated,
}) => {
  const [inviting, setInviting] = useState(false);
  const inviteLock = useRef(false);
  const nextInvite = useRef(0);
  const canInvite = currentUser.role === UserRole.DESIGNER && project.designerId === currentUser.id
    && !project.clientId && !project.client && !!project.clientEmail;
  const resend = async () => {
    if (!canInvite || inviting || inviteLock.current) return;
    if (Date.now() < nextInvite.current) {
      toast.error('Перед повторной отправкой подождите минуту.');
      return;
    }
    if (!window.confirm('Повторно отправить приглашение на ' + project.clientEmail + '?')) return;
    inviteLock.current = true;
    setInviting(true);
    try {
      const result = await tryInviteClient(project, project.clientEmail);
      nextInvite.current = Date.now() + 60000;
      if (result === 'accepted') toast.success('Почтовый сервер принял приглашение.');
      else toast.error('Отправка не подтверждена. Проверьте адрес и повторите через минуту.');
    } finally {
      inviteLock.current = false;
      setInviting(false);
    }
  };

  const isDesignerRole = currentUser.role === UserRole.DESIGNER || currentUser.role === UserRole.ADMIN;
  const completedIds = resolveCompleted(project);
  const [savingStage, setSavingStage] = useState(false);
  const stageLock = useRef(false);

  const handleToggleStage = async (stageId: WorkflowStageId) => {
    if (!isDesignerRole || stageLock.current) return;
    if (project.version == null) {
      toast.error('Обновите проект перед изменением этапов.');
      return;
    }
    stageLock.current = true;
    const previous = completedIds;
    const turningOn = !previous.includes(stageId);
    const nextIds = turningOn
      ? [...previous, stageId]
      : previous.filter((id) => id !== stageId);
    const nextStatus = nextIds.includes('COMPLETED') ? ProjectStatus.COMPLETED : ProjectStatus.IN_PROGRESS;
    const label = WORKFLOW_STAGES.find((stage) => stage.id === stageId)?.label;

    setSavingStage(true);
    try {
      const updated = await updateProject(project.id, {
        version: project.version,
        status: nextStatus,
        workflowCompleted: nextIds,
      });
      if (updated.id !== project.id || updated.version !== project.version + 1 || !Array.isArray(updated.workflowCompleted)
        || updated.workflowCompleted.includes(stageId) !== turningOn) {
        throw new Error('Unconfirmed stage');
      }
      onProjectUpdated({
        ...project,
        ...updated,
        files: project.files,
        designer: project.designer,
        client: project.client,
      });
      toast.success(
        turningOn
          ? (stageId === 'COMPLETED' ? 'Проект выполнен' : `Отмечено: ${label}`)
          : `Снято: ${label}`
      );
      void logProjectActivity({
        projectId: project.id,
        userId: currentUser.id,
        action: 'UPDATE_STAGE',
        entityType: 'PROJECT',
        entityId: project.id,
        details: { stageId, stageLabel: label, completed: turningOn },
      });
      if (turningOn) {
        requestProjectStageTelegramNotify(project.id, stageId);
      }
    } catch (err) {
      toast.error(err instanceof Error && err.message.includes('OptimisticLockError')
        ? 'Проект изменился. Обновите страницу и проверьте этапы.'
        : 'Не удалось обновить ход работы');
    } finally {
      stageLock.current = false;
      setSavingStage(false);
    }
  };

  const rawAddr = project.address || '';
  let cityDisplay = '';
  let jkDisplay = '';
  let streetDisplay = '';
  let houseDisplay = '';
  let flatDisplay = '';

  if (rawAddr.includes('|')) {
    const parts = rawAddr.split('|').map((s) => s.trim());
    cityDisplay = parts[0] || 'Город не указан';
    jkDisplay = parts[1] || '';
    streetDisplay = parts[2] || '';
    houseDisplay = parts[3] || '';
    flatDisplay = parts[4] || '';
  } else {
    const parts = rawAddr.split(',').map((s) => s.trim());
    cityDisplay = parts[0] || 'Город не указан';
    streetDisplay = parts[1] || '';
    flatDisplay = parts[2] || '';
  }

  const cityWithPrefix = cityDisplay && cityDisplay !== 'Город не указан' ? `г. ${cityDisplay}` : cityDisplay;
  const addressLine = [
    streetDisplay ? `ул. ${streetDisplay}` : '',
    houseDisplay ? `д. ${houseDisplay}` : '',
    flatDisplay ? `кв. ${flatDisplay}` : '',
  ].filter(Boolean).join(', ');
  const mapsQuery = [cityDisplay, streetDisplay, houseDisplay].filter(Boolean).join(', ');

  const isStructuredArea = (project.area || '').includes('|');
  const areaList = isStructuredArea ? (project.area || '').split('|').map((s) => s.trim()) : [project.area || ''];
  const rawArea = areaList[0] || '';
  const displayArea = rawArea
    ? (rawArea.toLowerCase().includes('м') || rawArea.toLowerCase().includes('m') ? rawArea : `${rawArea} м²`)
    : '—';
  const areaType = areaList[1] || '';
  const areaRooms = areaList[2] || '';
  const showCover = Boolean(project.coverUrl);
  const conceptText = (project.description || '').trim();
  const conceptIsEmpty = isBlankProjectConcept(project.description);
  const cardClass =
    'vz-fact flex flex-col min-w-0';
  const sectionTitleClass = 'text-[14px] font-medium text-brand-500';
  const timeline = useRef<HTMLElement>(null);
  const completedCount = new Set(completedIds).size;

  const targetRoleLabel = isDesignerRole ? 'Клиент' : 'Ведущий дизайнер';
  const targetIcon = isDesignerRole ? <UserIcon size={16} /> : <Palette size={16} />;

  let displayName = '—';
  let displayEmail = '';
  let displayPhone = '';
  let displayAvatar = '';

  if (isDesignerRole) {
    if (project.client) {
      displayName = project.client.name;
      displayEmail = project.client.email || '';
      displayPhone = project.client.phone || '';
      displayAvatar = project.client.avatarUrl || '';
    } else {
      displayName = project.clientEmail || 'Почта не указана';
      displayEmail = 'Ожидает регистрации';
    }
  } else if (project.designer) {
    displayName = project.designer.name;
    displayEmail = project.designer.email || '';
    displayPhone = project.designer.phone || '';
    displayAvatar = project.designer.avatarUrl || '';
  }

  return (
    <div className="vz-overview">
      <div className="vz-columns">
        <div className="min-w-0 flex flex-col gap-4">
          <div className={`vz-cover ${showCover ? '' : 'vz-cover-empty'}`}>
            {showCover ? (
              <div className="vz-cover-media">
                <StorageImage url={project.coverUrl} alt={project.name} loading="eager" className="absolute inset-0 w-full h-full object-cover" />
              </div>
            ) : <Image size={34} aria-hidden="true" strokeWidth={1.4} />}
            <div className="vz-cover-tools">
              <span>{projectLifeLabel(project.status, 'full')}</span>
              <button type="button" className="lg:hidden" onClick={() => {
                timeline.current?.focus({ preventScroll: true });
                timeline.current?.scrollIntoView({ block: 'start' });
              }}>Этапы · {completedCount} из {WORKFLOW_STAGES.length} ↓</button>
            </div>
            <h1>{project.name}</h1>
          </div>

          {isDesignerRole && (
            <button
              type="button"
              onClick={onEdit}
              className="w-full shrink-0 bg-white rounded-[18px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-brand-200 hover:bg-brand-50/60 transition-colors duration-150 active:scale-[0.995]"
            >
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-brand-800">
                  Сведения об объекте
                </span>
                <span className="block mt-0.5 text-sm text-brand-600 truncate">
                  Название, адрес, площадь и обложка
                </span>
              </span>
              <span className="shrink-0 inline-flex items-center gap-2 text-[13px] font-medium text-brand-800">
                <Pencil size={14} />
                Изменить
              </span>
            </button>
          )}

          {currentUser.role === UserRole.ADMIN && (
            <div className="p-3.5 border border-subtle rounded-xl bg-white shadow-sm shrink-0">
              <h3 className="text-xs font-medium text-brand-500 mb-2.5 flex items-center gap-2">
                <ShieldCheck size={14} /> Участники проекта
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="bg-brand-50/60 p-2.5 rounded-lg flex items-center gap-3">
                  <Avatar url={project.designer?.avatarUrl} name={project.designer?.name} ownerId={project.designer?.id || project.designerId} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-brand-500">Дизайнер</div>
                    <p className="font-semibold text-sm text-brand-900 truncate">{project.designer?.name || 'Не назначен'}</p>
                    <div className="text-xs text-brand-500 truncate">{project.designer?.email}</div>
                  </div>
                </div>
                <div className="bg-brand-50/60 p-2.5 rounded-lg flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center font-bold text-xs flex-shrink-0">
                    C
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-brand-500">Клиент</div>
                    <p className="font-semibold text-sm text-brand-900 truncate">{project.clientEmail || 'Почта не указана'}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-4">
            <div className="vz-facts">
            <div className={cardClass}>
              <div className="flex items-center justify-between gap-2 mb-2.5 shrink-0">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-brand-50 rounded-full text-brand-800"><MapPin size={16} /></div>
                  <span className={sectionTitleClass}>Локация</span>
                </div>
                <a
                  href={`https://yandex.ru/maps/?text=${encodeURIComponent(mapsQuery)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:text-brand-900 transition-colors ${!rawAddr ? 'pointer-events-none opacity-50' : ''}`}
                >
                  <ExternalLink size={12} />
                  <span>На карте</span>
                </a>
              </div>
              <div className="min-w-0 flex flex-col">
              <p className="text-base font-semibold text-brand-900 leading-snug" title={cityWithPrefix}>
                {cityWithPrefix}
              </p>
              {jkDisplay && (
                <div className="inline-flex items-center gap-1.5 mt-1 text-brand-500">
                  <Building2 size={14} />
                  <span className="text-[15px]">{jkDisplay}</span>
                </div>
              )}
              <p className="mt-1.5 text-[15px] text-brand-600 leading-snug">
                {addressLine || <span className="text-brand-400 italic">Адрес не заполнен</span>}
              </p>
              </div>
            </div>

            <div className={cardClass}>
              <div className="flex items-center gap-2 mb-2.5 shrink-0">
                <div className="p-1.5 bg-brand-50 rounded-full text-brand-800"><Ruler size={16} /></div>
                <span className={sectionTitleClass}>Параметры</span>
              </div>
              <div className="min-w-0 flex flex-col">
              <p className="text-2xl font-semibold text-brand-900 leading-none tracking-tight">{displayArea}</p>
              <p className="text-sm text-brand-500 mt-1.5">Общая площадь · по плану БТИ</p>
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {areaType && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 text-sm font-medium">
                    <Home size={13} className="mr-1 opacity-60" /> {areaType}
                  </span>
                )}
                {areaRooms && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 text-sm font-medium">
                    <Layers size={13} className="mr-1 opacity-60" /> {areaRooms}
                  </span>
                )}
              </div>
              </div>
            </div>

            <div className={cardClass}>
              <div className="flex items-center gap-2 mb-2.5 shrink-0">
                <div className="p-1.5 bg-brand-50 rounded-full text-brand-800">{targetIcon}</div>
                <span className={sectionTitleClass}>{targetRoleLabel}</span>
              </div>
              <div className="min-w-0 flex flex-col">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar
                  url={displayAvatar}
                  name={displayName}
                  ownerId={isDesignerRole ? (project.client?.id || project.clientId) : (project.designer?.id || project.designerId)}
                  size="lg"
                />
                <p className="text-base font-semibold text-brand-900 leading-snug truncate" title={displayName}>
                  {displayName}
                </p>
              </div>
              <div className="mt-2.5 space-y-1.5 text-[15px]">
                {displayEmail && displayEmail !== 'Ожидает регистрации' && (
                  <button
                    type="button"
                    className="flex items-center gap-2 text-brand-600 w-full text-left hover:text-brand-900 transition-colors"
                    onClick={() => openSafeExternal(`mailto:${displayEmail}`)}
                  >
                    <Mail size={14} className="shrink-0 text-brand-400" />
                    <span className="truncate" title={displayEmail}>{displayEmail}</span>
                  </button>
                )}
                {displayEmail === 'Ожидает регистрации' && (
                  <div className="flex items-center gap-2 text-brand-400">
                    <Mail size={14} className="shrink-0" />
                    <span>Ожидает регистрации</span>
                  </div>
                )}
                {canInvite && (
                  <button type="button" disabled={inviting} onClick={resend} className="py-2 text-left text-xs font-medium text-brand-700 underline disabled:opacity-50">
                    {inviting ? 'Отправляем…' : 'Отправить приглашение повторно'}
                  </button>
                )}
                {displayPhone ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      className="flex items-center gap-2 text-brand-600 min-w-0 flex-1 text-left hover:text-brand-900 transition-colors"
                      onClick={() => openSafeExternal(`tel:${displayPhone}`)}
                    >
                      <Phone size={14} className="shrink-0 text-brand-400" />
                      <span className="truncate">{displayPhone}</span>
                    </button>
                    {currentUser.role === UserRole.CLIENT && (
                      <button
                        type="button"
                        onClick={onOpenChat}
                        className="shrink-0 inline-flex items-center gap-1 min-h-[44px] px-3 py-1 rounded-full bg-brand-100/70 text-[13px] font-medium text-brand-600 hover:bg-brand-100 hover:text-brand-800 transition-colors duration-150 active:scale-[0.97]"
                      >
                        <MessageCircle size={12} />
                        Написать
                      </button>
                    )}
                  </div>
                ) : (
                  currentUser.role === UserRole.CLIENT && (
                    <button
                      type="button"
                      onClick={onOpenChat}
                      className="inline-flex items-center gap-1 min-h-[44px] px-3 py-1 rounded-full bg-brand-100/70 text-[13px] font-medium text-brand-600 hover:bg-brand-100 hover:text-brand-800 transition-colors duration-150 active:scale-[0.97]"
                    >
                      <MessageCircle size={12} />
                      Написать
                    </button>
                  )
                )}
              </div>
              </div>
            </div>
          </div>

            <div className="vz-concept bg-white flex flex-col">
              <h3 className={`${sectionTitleClass} mb-2 shrink-0`}>
                Концепция
              </h3>
              {conceptIsEmpty ? (
                <div className="flex-1 flex flex-col justify-center rounded-lg bg-brand-50/70 px-3.5 py-4">
                  <p className="text-[15px] leading-relaxed text-brand-600">
                    Дизайнер ещё не подготовил концепцию
                  </p>
                  {isDesignerRole && (
                    <p className="mt-1 text-sm text-brand-400">
                      Добавьте текст в сведениях об объекте — он появится здесь у клиента.
                    </p>
                  )}
                </div>
              ) : (
                <div className="text-brand-700 leading-relaxed whitespace-pre-line text-[15px] break-words">
                  {conceptText}
                </div>
              )}
            </div>
          </div>
        </div>

        <aside ref={timeline} tabIndex={-1} aria-label="Этапы проекта" className={`vz-stages min-w-0 ${savingStage ? 'opacity-70 pointer-events-none' : ''}`}>
          <ProjectTimeline
            completedIds={completedIds}
            currentUser={currentUser}
            saving={savingStage}
            onToggleStage={handleToggleStage}
          />
        </aside>
      </div>
    </div>
  );
};
