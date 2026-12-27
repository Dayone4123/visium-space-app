import { TABS } from '../constants';

const DELETION_ACTIONS = new Set(['REQUESTED_DELETION', 'APPROVED_DELETION', 'REJECTED_DELETION']);
const UPLOAD_ACTIONS = new Set(['UPLOAD_FILE']);
const DECISION_ACTIONS = new Set(['CLIENT_FILE_COMMENT', 'CLIENT_REMARK_CREATED', 'CLIENT_REMARK_REOPENED', 'CLIENT_REMARK_RESOLVED', 'FILE_APPROVED', 'FILE_REVISION', 'FILE_REJECTED', 'COMMENT_FILE']);
const BRIEF_ACTIONS = new Set(['QUESTIONNAIRE_SAVED', 'QUESTIONNAIRE_STARTED', 'QUESTIONNAIRE_COMPLETED', 'QUESTIONNAIRE_RESTART_REQUESTED', 'QUESTIONNAIRE_RESTART_CONFIRMED']);
const VIEW_ACTIONS = new Set(['VIEW_FILE','PDF_PAGE_SHOWN','FILE_DOWNLOAD_REQUESTED','FILE_ACKNOWLEDGED']);
const COMMUNICATION_ACTIONS = new Set(['CLIENT_MESSAGE_SENT','CLIENT_FILE_COMMENT','CLIENT_REMARK_CREATED','CLIENT_REMARK_REOPENED','CLIENT_REMARK_RESOLVED']);
const STAGE_ACTIONS = new Set(['UPDATE_STAGE']);
const PROJECT_ACTIONS = new Set(['CREATE_PROJECT','PROJECT_SECTION_OPENED']);

export type ActivityEventFilter = 'all' | 'communication' | 'brief' | 'uploads' | 'decisions' | 'views' | 'stages' | 'deletions' | 'project';

export const matchesEventFilter = (action: string, filter: ActivityEventFilter) => {
  if (filter === 'all') return true;
  if (filter === 'communication') return COMMUNICATION_ACTIONS.has(action);
  if (filter === 'brief') return BRIEF_ACTIONS.has(action);
  if (filter === 'deletions') return DELETION_ACTIONS.has(action);
  if (filter === 'uploads') return UPLOAD_ACTIONS.has(action);
  if (filter === 'decisions') return DECISION_ACTIONS.has(action);
  if (filter === 'views') return VIEW_ACTIONS.has(action);
  if (filter === 'stages') return STAGE_ACTIONS.has(action);
  if (filter === 'project') return PROJECT_ACTIONS.has(action);
  return true;
};

const tabLabel = (tabId?: unknown) => {
  if (typeof tabId !== 'string') return '';
  return TABS.find((tab) => tab.id === tabId)?.label || '';
};

export const describeActivity = (
  action: string,
  entityType: string,
  details?: Record<string, unknown> | null
): { title: string; detail?: string } => {
  const name = typeof details?.name === 'string' ? details.name : '';
  const section = tabLabel(details?.tabId);
  const comment = typeof details?.comment === 'string' ? details.comment : '';
  const stage = typeof details?.stageLabel === 'string' ? details.stageLabel : '';
  const entity = entityType === 'FILE' ? 'файла' : entityType === 'ORGANIZATION' ? 'организации' : '';

  const titles: Record<string, string> = {
    CREATE_PROJECT: 'Создание проекта',
    REQUESTED_DELETION: `Запрос на удаление ${entity || 'файла'}`.trim(),
    APPROVED_DELETION: `Удаление ${entity || 'файла'} подтверждено`.trim(),
    REJECTED_DELETION: `Удаление ${entity || 'файла'} отклонено`.trim(),
    UPLOAD_FILE: 'Загрузка файла',
    VIEW_FILE: details?.tabId === 'PROCUREMENT' ? 'Открытие предложения комплектации' : 'Открытие файла',
    PROJECT_SECTION_OPENED: 'Клиент открыл раздел',
    PDF_PAGE_SHOWN: 'Просмотрщик отобразил страницу PDF',
    FILE_DOWNLOAD_REQUESTED: 'Клиент запросил скачивание файла',
    FILE_ACKNOWLEDGED: 'Клиент подтвердил ознакомление с версией',
    QUESTIONNAIRE_SAVED: 'Клиент сохранил ответы брифа',
    CLIENT_MESSAGE_SENT: 'Клиент отправил сообщение в чат проекта',
    CLIENT_FILE_COMMENT: 'Клиент оставил комментарий к файлу',
    CLIENT_REMARK_CREATED: 'Клиент добавил замечание к версии',
    CLIENT_REMARK_REOPENED: 'Клиент повторно открыл замечание',
    CLIENT_REMARK_RESOLVED: 'Клиент закрыл замечание',
    FILE_VERSION_SUBMITTED: 'Версия отправлена клиенту',
    QUESTIONNAIRE_STARTED: 'Клиент начал заполнять бриф',
    QUESTIONNAIRE_COMPLETED: 'Клиент отправил бриф',
    QUESTIONNAIRE_RESTART_REQUESTED: 'Запрошен перезапуск брифа',
    QUESTIONNAIRE_RESTART_CONFIRMED: 'Подтверждён перезапуск брифа',
    FILE_APPROVED: 'Утверждение файла',
    FILE_REVISION: 'Корректировки к файлу',
    FILE_REJECTED: 'Отклонение файла',
    COMMENT_FILE: 'Комментарий к файлу',
    UPDATE_STAGE: details?.completed === false
      ? `Снятие этапа${stage ? `: ${stage}` : ''}`
      : `Отметка этапа${stage ? `: ${stage}` : ''}`,
    CREATE_ORGANIZATION: 'Создание студии',
    ACCEPT_INVITE: 'Приглашение в студию принято',
    UPDATE_STATUS: 'Смена статуса',
    REQUEST_ORG_DELETE: 'Заявка на удаление студии',
    CANCEL_ORG_DELETE: 'Отмена удаления студии',
  };

  const title = titles[action] || action.replace(/_/g, ' ').toLowerCase();
  const provenance = details?.time_basis === 'notification_created_at'
    ? 'Историческая запись: время уведомления об отправке; точное время начала не сохранено'
    : details?.time_basis === 'first_saved_interaction' ? 'Первое сохранение ответов или переход к следующему шагу' : '';
  const version = Number(details?.contentSequenceNo) > 0
    ? `Версия ${Number(details?.contentSequenceNo)}` : '';
  const page = action === 'PDF_PAGE_SHOWN' ? `Страница ${details?.page} из ${details?.totalPages} · сигнал просмотрщика, не подтверждение прочтения` : '';
  const progress = action === 'QUESTIONNAIRE_SAVED' ? `Шаг ${Number(details?.step) + 1} · изменено ответов: ${details?.changedAnswerCount} · редакция ${details?.revision}` : '';
  const qualification = action === 'FILE_DOWNLOAD_REQUESTED' ? 'Запрошена выдача файла; сохранение на устройство не подтверждено' : action === 'FILE_ACKNOWLEDGED' ? 'Явное действие клиента; не утверждение проекта' : '';
  const bits = [name, section, version, page, progress, comment, provenance, qualification].filter(Boolean);
  return { title, detail: bits.length ? bits.join(' · ') : undefined };
};

export const formatActivityTime = (iso: string) => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const time = at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = start(new Date()) - start(at);
  if (diff === 0) return `Сегодня, ${time}`;
  if (diff === 86_400_000) return `Вчера, ${time}`;
  const date = at.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  return `${date}, ${time}`;
};

export const activityDotClass = (action: string) => {
  if (DELETION_ACTIONS.has(action) || action === 'FILE_REJECTED') return 'bg-red-600';
  if (UPLOAD_ACTIONS.has(action) || action === 'CREATE_PROJECT' || action === 'FILE_APPROVED') return 'bg-emerald-600';
  if (DECISION_ACTIONS.has(action)) return 'bg-amber-600';
  if (BRIEF_ACTIONS.has(action)) return 'bg-sky-600';
  if (VIEW_ACTIONS.has(action)) return 'bg-brand-400';
  if (STAGE_ACTIONS.has(action)) return 'bg-[#C4A870]';
  return 'bg-brand-800';
};
