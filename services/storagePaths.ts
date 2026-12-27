import { TabId } from '../types';
import { fileBaseName, stripExecutableTails } from './uploadMime';

export const STORAGE_BUCKETS = {
  files: 'project-files',
  avatars: 'avatars',
  chat: 'chat-attachments',
  consents: 'consent-logs',
} as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (value: string): boolean => UUID_RE.test(value);

export const sanitizeFileName = (name: string): string => {
  const raw = stripExecutableTails(fileBaseName(name));
  const dot = raw.lastIndexOf('.');
  const extRaw = dot > 0 ? raw.slice(dot + 1) : '';
  const stemRaw = dot > 0 ? raw.slice(0, dot) : raw;
  const stem = stemRaw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'file';
  const ext = extRaw.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  return ext ? `${stem}.${ext}` : stem;
};

const stamp = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Корневой префикс пользователя в бакете project-files:
 *   {userId}/legal/...
 *   {userId}/projects/{projectId}/{TAB}/...
 */
export const userRootPrefix = (userId: string): string => userId;

export const legalObjectPath = (userId: string, fileName: string): string =>
  `${userId}/legal/${sanitizeFileName(fileName)}`;

export const projectTabObjectPath = (
  ownerId: string,
  projectId: string,
  tabId: TabId | string,
  fileName: string
): string =>
  `${ownerId}/projects/${projectId}/${tabId}/${stamp()}_${sanitizeFileName(fileName)}`;

export const projectCoverObjectPath = (
  ownerId: string,
  projectId: string,
  fileName: string
): string =>
  `${ownerId}/projects/${projectId}/COVER/${stamp()}_${sanitizeFileName(fileName)}`;

export const questionnaireObjectPath = (
  ownerId: string,
  projectId: string,
  type: 'designer' | 'client',
  fileName: string
): string => {
  const ext = sanitizeFileName(fileName).split('.').pop() || 'bin';
  return `${ownerId}/projects/${projectId}/QUESTIONNAIRE/${type}_${stamp()}.${ext}`;
};

export const briefStyleRefObjectPath = (
  ownerId: string,
  projectId: string,
  slot: 1 | 2,
  fileName: string
): string => {
  const ext = sanitizeFileName(fileName).split('.').pop() || 'jpg';
  return `${ownerId}/projects/${projectId}/QUESTIONNAIRE/style_${slot}_${stamp()}.${ext}`;
};

export const projectPrefix = (ownerId: string, projectId: string): string =>
  `${ownerId}/projects/${projectId}`;

export const chatObjectPath = (
  userId: string,
  projectId: string,
  fileName: string
): { bucket: string; path: string } => {
  const file = `${stamp()}_${sanitizeFileName(fileName)}`;
  if (projectId.startsWith('support-')) {
    if (!isUuid(userId)) {
      return { bucket: STORAGE_BUCKETS.chat, path: `guests/${sanitizeFileName(userId)}/support/${file}` };
    }
    return { bucket: STORAGE_BUCKETS.chat, path: `${userId}/support/${file}` };
  }
  return { bucket: STORAGE_BUCKETS.chat, path: `${userId}/chat/${projectId}/${file}` };
};

export const projectOwnerId = (
  project: { client_id?: string | null; designer_id: string }
): string => project.client_id || project.designer_id;
