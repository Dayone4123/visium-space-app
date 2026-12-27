import { ActivityLog } from '../types';
import { describeActivity } from './activityLogLabels';

const cell = (value: unknown) => {
  const text = String(value ?? '');
  // Quoting alone does not prevent spreadsheet formulas in names/comments.
  const safe = /^[\s]*[=+@-]/.test(text) || /^[\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};
export const buildActivityLogCsv = (rows: ActivityLog[]) => {
  const header = ['ID события', 'Время UTC (регистрация сервером)', 'Участник', 'ID участника', 'Действие', 'Описание', 'Подробности', 'ID объекта', 'ID версии', 'Номер версии', 'SHA-256 документа (если сохранён)', 'Источник/характер события'];
  const lines = rows.map(row => {
    const copy = describeActivity(row.action, row.entityType, row.details);
    return [row.id, row.createdAt, row.actor?.name || (row.userId ? 'Участник' : 'Система'), row.userId || row.details.actorId,
      row.action, copy.title, copy.detail, row.entityId, row.details.contentVersionId, row.details.contentSequenceNo,
      row.details.contentSha256, row.details.time_basis === 'notification_created_at' ? 'Историческое уведомление' : row.details.evidence_kind || (row.details.server_event_version ? 'Серверная запись; открытие не доказывает прочтение' : 'Историческая запись интерфейса')]
      .map(cell).join(';');
  });
  return '\uFEFF' + [header.map(cell).join(';'), ...lines].join('\r\n');
};
