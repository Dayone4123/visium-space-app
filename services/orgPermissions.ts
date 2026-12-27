import { OrgRole, User, UserRole, FileLifecycleStatus, TabId } from '../types';

export interface TabPermissionDef {
  key: string;
  label: string;
  view: string;
  edit: string;
}

export const TAB_PERMISSIONS: TabPermissionDef[] = [
  { key: 'about', label: 'Об объекте', view: 'view:about', edit: 'edit:about' },
  { key: 'measurements', label: 'Замеры', view: 'view:measurements', edit: 'edit:measurements' },
  { key: 'questionnaire', label: 'Анкета', view: 'view:questionnaire', edit: 'edit:questionnaire' },
  { key: 'contract', label: 'Договор', view: 'view:contract', edit: 'edit:contract' },
  { key: 'layouts', label: 'Планировки', view: 'view:layouts', edit: 'edit:layouts' },
  { key: 'visuals', label: 'Визуализации', view: 'view:visuals', edit: 'edit:visuals' },
  { key: 'drawings', label: 'Чертежи', view: 'view:drawings', edit: 'edit:drawings' },
  { key: 'procurement', label: 'Комплектация', view: 'view:procurement', edit: 'edit:procurement' },
  { key: 'final', label: 'Итоговый проект', view: 'view:final', edit: 'edit:final' },
  { key: 'other', label: 'Прочие файлы', view: 'view:other', edit: 'edit:other' },
  { key: 'contact', label: 'Переписка', view: 'view:contact', edit: 'edit:contact' },
];

export const REQUEST_DELETE = 'request:delete';
export const APPROVE_DELETION = 'approve:deletion';

export const ORG_ROLE_LABELS: Record<string, string> = {
  [OrgRole.ORG_DIRECTOR]: 'Директор',
  [OrgRole.LEAD_DESIGNER]: 'Ведущий дизайнер',
  [OrgRole.EMPLOYEE]: 'Сотрудник',
  [OrgRole.CLIENT]: 'Заказчик',
};

export const permissionLabel = (key: string): string => {
  const tab = TAB_PERMISSIONS.find((item) => item.view === key || item.edit === key);
  if (tab && key === tab.view) return `${tab.label}: чтение`;
  if (tab && key === tab.edit) return `${tab.label}: редактирование`;
  if (key === REQUEST_DELETE) return 'Запрос на удаление';
  if (key === APPROVE_DELETION) return 'Подтверждение удаления';
  return key;
};

export const defaultPermissionsForRole = (role: OrgRole.LEAD_DESIGNER | OrgRole.EMPLOYEE): string[] => {
  const tabs = TAB_PERMISSIONS.flatMap((tab) =>
    role === OrgRole.LEAD_DESIGNER ? [tab.view, tab.edit] : [tab.view]
  );
  if (role === OrgRole.LEAD_DESIGNER) {
    return [...tabs, REQUEST_DELETE, APPROVE_DELETION];
  }
  return tabs;
};

export type TabAccess = 'view' | 'edit';

export const accessForTab = (permissions: string[], tab: TabPermissionDef): TabAccess => {
  if (permissions.includes(tab.edit)) return 'edit';
  return 'view';
};

export const buildPermissions = (
  access: Record<string, TabAccess>,
  extras: { requestDelete: boolean; approveDeletion: boolean }
): string[] => {
  const keys: string[] = [];
  for (const tab of TAB_PERMISSIONS) {
    keys.push(tab.view);
    if (access[tab.key] === 'edit') keys.push(tab.edit);
  }
  if (extras.requestDelete) keys.push(REQUEST_DELETE);
  if (extras.approveDeletion) keys.push(APPROVE_DELETION);
  return keys;
};

export type FileDeletionMode = 'approve' | 'request' | 'hidden';

export const getFileDeletionMode = (user?: User | null): FileDeletionMode => {
  if (!user) return 'hidden';
  if (user.role === UserRole.ADMIN) return 'approve';
  if (user.orgRole === OrgRole.ORG_DIRECTOR || user.orgRole === OrgRole.LEAD_DESIGNER) return 'approve';
  if (user.role === UserRole.DESIGNER && !user.organizationId) return 'approve';
  const perms = user.permissions || [];
  if (perms.includes(APPROVE_DELETION)) return 'approve';
  if (perms.includes(REQUEST_DELETE)) return 'request';
  return 'hidden';
};

export const isPlatformAdmin = (user?: Pick<User, 'role'> | null) =>
  user?.role === UserRole.ADMIN;

export const isAdminActorRole = (role?: UserRole | string | null) =>
  String(role || '').toUpperCase() === 'ADMIN';

export const canViewProjectJournal = (user?: User | null) =>
  user?.role === UserRole.ADMIN
  || (user?.role === UserRole.DESIGNER && !user.organizationId)
  || user?.orgRole === OrgRole.ORG_DIRECTOR
  || user?.orgRole === OrgRole.LEAD_DESIGNER;

const TAB_KEY_BY_ID: Partial<Record<TabId, string>> = {
  [TabId.ABOUT]: 'about',
  [TabId.MEASUREMENTS]: 'measurements',
  [TabId.QUESTIONNAIRE]: 'questionnaire',
  [TabId.CONTRACT]: 'contract',
  [TabId.LAYOUTS]: 'layouts',
  [TabId.VISUALIZATIONS]: 'visuals',
  [TabId.DRAWINGS]: 'drawings',
  [TabId.PROCUREMENT]: 'procurement',
  [TabId.FINAL_PROJECT]: 'final',
  [TabId.OTHER]: 'other',
  [TabId.CONTACT]: 'contact',
};

const hasFullWorkspaceAccess = (user?: User | null) => Boolean(user && (
  user.role === UserRole.ADMIN
  || user.role === UserRole.CLIENT
  || (user.role === UserRole.DESIGNER && !user.organizationId)
  || user.orgRole === OrgRole.ORG_DIRECTOR
  || user.orgRole === OrgRole.LEAD_DESIGNER
));

export const canViewProjectTab = (user: User | null | undefined, tabId: TabId) => {
  if (!user) return false;
  if (tabId === TabId.ACTIVITY_LOG) return canViewProjectJournal(user);
  if (hasFullWorkspaceAccess(user)) return true;
  const key = TAB_KEY_BY_ID[tabId];
  return Boolean(key && (user.permissions || []).some(permission =>
    permission === `view:${key}` || permission === `edit:${key}`
  ));
};

export const canEditProjectTab = (user: User | null | undefined, tabId: TabId) => {
  if (!user) return false;
  if (user.role === UserRole.ADMIN) return true;
  if (user.role === UserRole.CLIENT) {
    return tabId === TabId.QUESTIONNAIRE || tabId === TabId.CONTACT;
  }
  if ((user.role === UserRole.DESIGNER && !user.organizationId)
    || user.orgRole === OrgRole.ORG_DIRECTOR
    || user.orgRole === OrgRole.LEAD_DESIGNER) return true;
  const key = TAB_KEY_BY_ID[tabId];
  return Boolean(key && (user.permissions || []).includes(`edit:${key}`));
};

export const canApproveDeletion = (user?: User | null) => getFileDeletionMode(user) === 'approve';
export const canRequestDeletion = (user?: User | null) => getFileDeletionMode(user) !== 'hidden';
export const isPendingDeletion = (file?: { lifecycleStatus?: string } | null) =>
  file?.lifecycleStatus === FileLifecycleStatus.PENDING_DELETION;
