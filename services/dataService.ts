import { supabase, SUPABASE_URL } from './supabase';
import { Project, ProjectFile, ChatMessage, User, TabId, FileStatus, UserRole, ProjectStatus, DeletionRequest, DeletionArchive, Questionnaire, FileComment, OrgRole, FileLifecycleStatus, FileContentVersion } from '../types';
import { deleteObject, getPublicUrl, objectPathFromPublicUrl, uploadObject } from './s3Service';
import { reportFileHash } from './fileHashTip';
import { isOfficeFileName } from './uploadMime';
import { LEGAL_FINGERPRINTS } from './legalFingerprint';
import { AvatarUploadError, replaceUserAvatar } from './avatar';
import {
  STORAGE_BUCKETS,
  chatObjectPath,
  projectCoverObjectPath,
  projectOwnerId,
  projectTabObjectPath,
  questionnaireObjectPath,
  briefStyleRefObjectPath,
  sanitizeFileName,
} from './storagePaths';
import { createImageThumbnail, isRasterThumbSource, projectTabThumbObjectPath } from './imageThumbnail';
import { safeConsoleError } from './logSanitizer';
import {
  logFileCommentActivity,
  logFileUploadActivity,
  logProjectActivity,
} from './activityLogService';
import { clipChatText } from './chatModeration';
import {
  listGuestSupportMessages,
  sendGuestSupportMessage,
  uploadGuestSupportAttachment,
} from './guestSupport';
import { clearChatInboxUnread } from './chatInboxStore';
import { chooseDeletionArchiveResume } from './userDeletionResume';
import {
  ArchiveCopyFatalError,
  archiveIdForOperation,
  archiveInsertConflict,
  confirmedSourceMissing,
  copyObjectsOrRollback,
  sourceRemovalSucceeded,
} from './userDeletionArchiveCopy';

const COVER_MAX_EDGE = 1600;
const VIZ_MAX_EDGE = 2048;
const COVER_UPLOAD_TIMEOUT_MS = 120000;
const FILE_UPLOAD_TIMEOUT_MS = 120000;
const COMPRESS_TIMEOUT_MS = 8000;
const SKIP_COMPRESS_UNDER_BYTES = 1_200_000;

export const isBlankProjectConcept = (value?: string | null): boolean => {
  const text = (value || '').trim();
  if (!text) return true;
  if (/^[xх]$/i.test(text)) return true;
  if (/^описание отсутствует\.?$/i.test(text)) return true;
  return false;
};

export const normalizeProjectConcept = (value?: string | null): string =>
  isBlankProjectConcept(value) ? '' : (value || '').trim();

const withTimeout = async <T,>(promise: Promise<T>, ms: number, message: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const rasterizeImage = async (
  source: CanvasImageSource,
  width: number,
  height: number,
  maxEdge: number,
  fileName: string
): Promise<File> => {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Не удалось обработать изображение');
  ctx.drawImage(source, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  if (!blob) throw new Error('Не удалось обработать изображение');
  const safe = sanitizeFileName(fileName);
  const base = safe.replace(/\.[^.]+$/, '') || 'image';
  return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
};

const isProbablyImage = (file: File) =>
  file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/i.test(file.name);

const isProbablyVideo = (file: File) =>
  file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);

const isJpegLike = (file: File) =>
  file.type === 'image/jpeg' || file.type === 'image/jpg' || /\.jpe?g$/i.test(file.name);

const isWebpLike = (file: File) =>
  file.type === 'image/webp' || /\.webp$/i.test(file.name);

const prepareImageForUpload = async (file: File, maxEdge: number, outputName?: string): Promise<File> => {
  const jpegAlready = isJpegLike(file);
  if (jpegAlready && file.size < SKIP_COMPRESS_UNDER_BYTES) return file;

  const name = outputName || file.name;
  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await withTimeout(createImageBitmap(file), COMPRESS_TIMEOUT_MS, 'Не удалось прочитать изображение');
      try {
        return await rasterizeImage(bitmap, bitmap.width, bitmap.height, maxEdge, name);
      } finally {
        bitmap.close();
      }
    }
  } catch {
    // Safari / HEIC fallback below
  }

  const url = URL.createObjectURL(file);
  try {
    const image = await withTimeout(new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      img.src = url;
    }), COMPRESS_TIMEOUT_MS, 'Не удалось прочитать изображение');
    return rasterizeImage(image, image.naturalWidth || image.width, image.naturalHeight || image.height, maxEdge, name);
  } finally {
    URL.revokeObjectURL(url);
  }
};

const prepareCoverImage = async (file: File): Promise<File> => {
  try {
    return await withTimeout(
      prepareImageForUpload(file, COVER_MAX_EDGE, 'cover.jpg'),
      COMPRESS_TIMEOUT_MS,
      'Не удалось уменьшить обложку'
    );
  } catch {
    return file;
  }
};

const prepareVizImage = async (file: File): Promise<File> => {
  if (!isProbablyImage(file)) return file;
  if (isJpegLike(file) || isWebpLike(file)) return file;
  try {
    return await withTimeout(
      prepareImageForUpload(file, VIZ_MAX_EDGE),
      COMPRESS_TIMEOUT_MS,
      'Не удалось уменьшить изображение'
    );
  } catch {
    return file;
  }
};

const fetchProjectStorageOwnerId = async (projectId: string): Promise<string> => {
  const { data, error } = await supabase
    .from('projects')
    .select('client_id, designer_id')
    .eq('id', projectId)
    .single();
  if (error || !data) {
    throw new Error('Проект не найден');
  }
  return projectOwnerId(data);
};

const removeStorageByUrl = async (bucket: string, url: string | null | undefined) => {
  if (!url) return;
  const path = objectPathFromPublicUrl(bucket, url);
  if (!path) return;
  try {
    await supabase.storage.from(bucket).remove([path]);
  } catch (rmErr) {
    console.warn('Rollback failed:', rmErr);
  }
};

// --- Types for DB Rows ---
export interface ProfileRow {
  id: string;
  name?: string;
  email?: string;
  role?: string;
  organization_id?: string | null;
  org_role?: string | null;
  permissions?: string[];
  avatar_url?: string;
  phone?: string;
  education?: string;
  bio?: string;
  city?: string;
  telegram_id?: string;
  telegram_chat_id?: string;
  telegram_username?: string;
  max_user_id?: string;
  max_chat_id?: string;
  max_linked_at?: string;
  max_nudge_opt_out?: boolean;
  beta_notice_opt_out?: boolean;
  consent_privacy?: boolean;
  consent_terms?: boolean;
  consent_data_transfer?: boolean;
  consent_marketing?: boolean;
  consent_at?: string;
  consent_ip?: string;
  blocked_at?: string | null;
}

export interface FileRow {
  material_kind?: string;
  file_purpose?: string;
  id: string;
  project_id: string;
  name: string;
  url: string;
  type: string;
  tab_id: string;
  room?: string;
  upload_date: string;
  uploader_id: string;
  approval_status?: string;
  status?: string;
  client_comment?: string;
  status_comment?: string;
  version: number;
  size?: number;
  storage_provider?: string;
  storage_path?: string;
  thumbnail_storage_path?: string | null;
  lifecycle_status?: string;
  deletion_requested_by?: string | null;
  scan_status?: string;
  scan_details?: Record<string, unknown>;
  current_version_id?: string | null;
  review_version_id?: string | null;
  display_version_id?: string | null;
  versions?: Partial<FileVersionRow>[];
}

import { versionUploadTime } from './fileMetadata';

export interface FileVersionRow {
  id: string;
  file_id: string;
  sequence_no: number;
  origin: string;
  name: string;
  url?: string | null;
  type: string;
  storage_path?: string | null;
  thumbnail_storage_path?: string | null;
  size?: number | null;
  uploader_id?: string | null;
  uploaded_at: string;
  created_at?: string;
  content_sha256?: string | null;
  validation_status: string;
  review_state: string;
  decision_status?: string | null;
  decision_comment?: string | null;
  client_visible_at?: string | null;
  submitted_for_review_at?: string | null;
  superseded_at?: string | null;
  decided_at?: string | null;
}
export interface ProjectRow {
  id: string;
  name: string;
  status: string;
  designer_id: string;
  organization_id?: string | null;
  client_id: string | null;
  client_email?: string;
  created_at?: string;
  address: string;
  area: string;
  description: string;
  cover_url?: string;
  visualization_rooms?: string[];
  layout_rooms?: string[];
  drawing_rooms?: string[];
  designer?: ProfileRow;
  client?: ProfileRow;
  workflow_completed?: string[] | null;
}

// --- Mappers ---

const asOptionalString = (value: unknown): string | undefined => {
  if (value == null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
};

const normalizeTelegramUsername = (value: unknown): string | undefined => {
  const text = asOptionalString(value)?.replace(/^@/, '');
  return text || undefined;
};

export const isTelegramLinked = (user?: Pick<User, 'telegramChatId'> | null) =>
  Boolean(asOptionalString(user?.telegramChatId));

export const displayTelegramHandle = (user?: Pick<User, 'telegramUsername' | 'telegramId'> | null) => {
  const username = normalizeTelegramUsername(user?.telegramUsername);
  if (username) return `@${username}`;
  return undefined;
};

export const mapProfileToUser = (profile: Partial<ProfileRow>): User => ({
  id: profile.id || '',
  name: profile.name || profile.email || 'Без имени',
  email: asOptionalString(profile.email),
  role: profile.role as UserRole,
  organizationId: profile.organization_id ?? null,
  orgRole: (profile.org_role as OrgRole) || null,
  permissions: Array.isArray(profile.permissions) ? profile.permissions : [],
  avatarUrl: profile.avatar_url,
  phone: profile.phone,
  education: profile.education,
  bio: profile.bio,
  city: profile.city,
  telegramId: asOptionalString(profile.telegram_id),
  telegramChatId: asOptionalString(profile.telegram_chat_id),
  telegramUsername: normalizeTelegramUsername(profile.telegram_username),
  maxUserId: asOptionalString(profile.max_user_id),
  maxChatId: asOptionalString(profile.max_chat_id),
  maxLinkedAt: asOptionalString(profile.max_linked_at),
  maxNudgeOptOut: profile.max_nudge_opt_out === true,
  betaNoticeOptOut: profile.beta_notice_opt_out === true,
  consentPrivacy: profile.consent_privacy,
  consentTerms: profile.consent_terms,
  consentDataTransfer: profile.consent_data_transfer,
  consentMarketing: profile.consent_marketing,
  consentAt: profile.consent_at,
  consentIp: profile.consent_ip,
  blockedAt: profile.blocked_at ?? null,
});

export const dismissOwnBetaNotice = async () => {
  const { error } = await supabase.rpc('dismiss_own_beta_notice');
  if (error) throw error;
};

export const fetchLatestConsentVersions = async (userId: string): Promise<{
  personalData?: string;
  terms?: string;
  dataTransfer?: string;
}> => {
  const { data, error } = await supabase
    .from('consent_logs')
    .select('consent_type, document_version, document_sha256, created_at')
    .eq('user_id', userId)
    .in('consent_type', ['PERSONAL_DATA_CONSENT', 'TERMS_OF_SERVICE', 'DATA_TRANSFER'])
    .order('created_at', { ascending: false });
  if (error) throw error;
  const latest: { personalData?: string; terms?: string; dataTransfer?: string } = {};
  for (const row of data || []) {
    const expected = LEGAL_FINGERPRINTS[row.consent_type];
    if (!expected || row.document_version !== expected.version || row.document_sha256 !== expected.sha256) continue;
    if (row.consent_type === 'PERSONAL_DATA_CONSENT') latest.personalData = row.document_version;
    if (row.consent_type === 'DATA_TRANSFER') latest.dataTransfer = row.document_version;
    if (row.consent_type === 'TERMS_OF_SERVICE') latest.terms = row.document_version;
  }
  return latest;
};

const mapDbProjectToApp = (dbProject: Partial<ProjectRow>, files: Partial<FileRow>[] = [], designerProfile?: Partial<ProfileRow>): Project => {
  let designer: User | undefined = undefined;

  if (designerProfile) {
    designer = mapProfileToUser(designerProfile);
  } else if (dbProject.designer) {
    designer = mapProfileToUser(dbProject.designer);
  }

  let client: User | undefined = undefined;
  if (dbProject.client) {
    client = mapProfileToUser(dbProject.client);
  }

  return {
    id: dbProject.id || '',
    name: dbProject.name || '',
    status: (dbProject.status as ProjectStatus) || ProjectStatus.NEW,
    organizationId: dbProject.organization_id ?? null,
    designerId: dbProject.designer_id || '',
    designer: designer,
    clientId: dbProject.client_id || null,
    client: client,
    clientEmail: dbProject.client_email,
    createdAt: dbProject.created_at,
    address: dbProject.address || '',
    area: dbProject.area != null && dbProject.area !== '' ? String(dbProject.area) : '',
    description: normalizeProjectConcept(dbProject.description),
    coverUrl: dbProject.cover_url,
    version: (dbProject as any).version || 1,
    visualizationRooms: Array.isArray(dbProject.visualization_rooms) ? dbProject.visualization_rooms : [],
    layoutRooms: Array.isArray(dbProject.layout_rooms) ? dbProject.layout_rooms : [],
    drawingRooms: Array.isArray(dbProject.drawing_rooms) ? dbProject.drawing_rooms : [],
    workflowCompleted: Array.isArray((dbProject as any).workflow_completed)
      ? (dbProject as any).workflow_completed.filter((id: unknown) => typeof id === 'string')
      : [],
    files: Array.isArray(files) ? files.map(mapDbFileToApp) : [],
  };
};

const mapDbVersionToApp = (row: Partial<FileVersionRow>): FileContentVersion => ({
  id: row.id || '',
  fileId: row.file_id || '',
  sequenceNo: Number(row.sequence_no) || 1,
  origin: row.origin === 'MIGRATED_BASELINE' ? 'MIGRATED_BASELINE' : 'UPLOADED',
  name: row.name || '',
  url: row.url || undefined,
  type: (row.type as ProjectFile['type']) || 'other',
  storagePath: row.storage_path || undefined,
  thumbnailStoragePath: row.thumbnail_storage_path || null,
  size: row.size == null ? undefined : Number(row.size),
  uploaderId: row.uploader_id || undefined,
  uploadedAt: versionUploadTime(row),
  contentSha256: row.content_sha256 || null,
  validationStatus: (row.validation_status as FileContentVersion['validationStatus']) || 'PENDING',
  reviewState: (row.review_state as FileContentVersion['reviewState']) || 'DRAFT',
  decisionStatus: row.decision_status as FileContentVersion['decisionStatus'],
  decisionComment: row.decision_comment || null,
  clientVisibleAt: row.client_visible_at || null,
  submittedForReviewAt: row.submitted_for_review_at || null,
  supersededAt: row.superseded_at || null,
  decidedAt: row.decided_at || null,
});

const mapDbFileToApp = (dbFile: Partial<FileRow>): ProjectFile => {
  const versions = (dbFile.versions || []).map(mapDbVersionToApp)
    .sort((a, b) => a.sequenceNo - b.sequenceNo);
  const selectedId = dbFile.display_version_id || dbFile.current_version_id || undefined;
  const selected = versions.find((version) => version.id === selectedId) || versions[versions.length - 1];
  const effectiveApproval = selected
    ? (selected.decisionStatus || (selected.reviewState === 'SUBMITTED' ? 'pending' : selected.reviewState === 'DRAFT' ? 'pending' : dbFile.approval_status))
    : dbFile.approval_status;
  let mappedStatus = FileStatus.PENDING;
  if (effectiveApproval === 'approved') mappedStatus = FileStatus.APPROVED;
  else if (effectiveApproval === 'edits') mappedStatus = FileStatus.REVISION;
  else if (effectiveApproval === 'rejected') mappedStatus = FileStatus.REJECTED;
  else if (dbFile.status) mappedStatus = dbFile.status as FileStatus;
  const storagePath = selected?.storagePath || dbFile.storage_path;
  const url = storagePath ? getPublicUrl(STORAGE_BUCKETS.files, storagePath) : (selected?.url || dbFile.url || '');

  return {
    id: dbFile.id || '',
    materialKind: dbFile.material_kind === 'PROCUREMENT' ? 'PROCUREMENT' : 'FILE',
    filePurpose: dbFile.file_purpose === 'PRODUCT_PHOTO' ? 'PRODUCT_PHOTO' : 'DOCUMENT',
    projectId: dbFile.project_id || '',
    name: selected?.name || dbFile.name || '',
    url,
    type: selected?.type || (dbFile.type as ProjectFile['type']) || 'other',
    tabId: (dbFile.tab_id as TabId) || TabId.OTHER,
    room: dbFile.room,
    uploadDate: selected?.uploadedAt || dbFile.upload_date || new Date().toISOString(),
    uploaderId: selected?.uploaderId || dbFile.uploader_id || '',
    status: mappedStatus,
    statusComment: selected?.decisionComment || dbFile.client_comment || dbFile.status_comment,
    approvalStatus: effectiveApproval as ProjectFile['approvalStatus'],
    clientComment: selected?.decisionComment || dbFile.client_comment,
    version: selected?.sequenceNo || dbFile.version || 1,
    size: selected?.size ?? dbFile.size,
    currentVersionId: dbFile.current_version_id || null,
    reviewVersionId: dbFile.review_version_id || null,
    displayedVersionId: selected?.id || null,
    versions,
    storageProvider: 'supabase',
    storagePath,
    thumbnailStoragePath: selected?.thumbnailStoragePath || dbFile.thumbnail_storage_path || null,
    lifecycleStatus: (dbFile.lifecycle_status as FileLifecycleStatus) || FileLifecycleStatus.ACTIVE,
    deletionRequestedBy: dbFile.deletion_requested_by ?? null,
    scanStatus: (dbFile.scan_status as ProjectFile['scanStatus']) || 'PENDING',
    scanDetails: dbFile.scan_details || {},
  };
};

export const projectFileAtVersion = (file: ProjectFile, versionId: string): ProjectFile => {
  const selected = file.versions?.find((version) => version.id === versionId);
  if (!selected) return file;
  const storagePath = selected.storagePath;
  const status = selected.decisionStatus === 'approved' ? FileStatus.APPROVED
    : selected.decisionStatus === 'edits' ? FileStatus.REVISION
      : selected.decisionStatus === 'rejected' ? FileStatus.REJECTED : FileStatus.PENDING;
  return {
    ...file,
    name: selected.name,
    url: storagePath ? getPublicUrl(STORAGE_BUCKETS.files, storagePath) : (selected.url || file.url),
    type: selected.type,
    uploadDate: selected.uploadedAt,
    uploaderId: selected.uploaderId || file.uploaderId,
    status,
    approvalStatus: selected.decisionStatus || 'pending',
    clientComment: selected.decisionComment || undefined,
    statusComment: selected.decisionComment || undefined,
    version: selected.sequenceNo,
    size: selected.size,
    storagePath,
    thumbnailStoragePath: selected.thumbnailStoragePath || null,
    displayedVersionId: selected.id,
  };
};

const mapDbMessageToApp = (dbMsg: any): ChatMessage => ({
  id: dbMsg.id,
  projectId: dbMsg.project_id,
  senderId: dbMsg.sender_id,
  text: dbMsg.text,
  attachmentUrl: dbMsg.attachment_url,
  timestamp: dbMsg.created_at,
  isRead: dbMsg.is_read,
  editedAt: dbMsg.edited_at || null,
  flaggedCategories: dbMsg.flagged_categories || [],
  sender: dbMsg.sender ? {
    name: dbMsg.sender.name || dbMsg.sender.email,
    role: dbMsg.sender.role,
    avatarUrl: dbMsg.sender.avatar_url
  } : undefined
});

// Helper for Support Messages
const mapSupportMsgToChatMsg = (row: any): ChatMessage => {
  const isUserSender = row.sender_type === 'user';
  const effectiveId = row.user_id || (row.guest_id ? `guest:${row.guest_id}` : 'guest');

  return {
    id: row.id,
    projectId: `support-${effectiveId}`,
    senderId: isUserSender ? effectiveId : 'admin',
    text: row.payload,
    attachmentUrl: row.attachment_url,
    timestamp: row.created_at,
    isRead: !!row.is_read,
    editedAt: row.edited_at || null,
    flaggedCategories: row.flagged_categories || [],
    sender: {
      name: isUserSender ? (row.user_id ? 'Пользователь' : 'Гость') : 'Поддержка',
      role: isUserSender ? UserRole.CLIENT : UserRole.ADMIN,
      avatarUrl: undefined
    }
  };
};

// --- API Methods ---

export const fetchUserProfile = async (userId: string): Promise<User | null> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  if (error) {
    console.error('Error fetching profile:', error);
    return null;
  }
  return mapProfileToUser(data);
};

export const fetchUsersByRole = async (role: UserRole): Promise<User[]> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('role', role);

  if (error) {
    console.error(`Error fetching users with role ${role}:`, error);
    return [];
  }
  return data.map(mapProfileToUser);
};

export const revokeMarketingConsent = async (userId: string): Promise<User> => {
  const { error } = await supabase.rpc('revoke_marketing_consent');
  if (error) throw error;
  return fetchOwnProfile(userId);
};

export const updateUserProfile = async (userId: string, updates: Partial<User>) => {
  const dbUpdates: any = {};

  if (updates.name !== undefined) dbUpdates.name = updates.name;
  if (updates.phone !== undefined) dbUpdates.phone = updates.phone;
  if (updates.education !== undefined) dbUpdates.education = updates.education;
  if (updates.bio !== undefined) dbUpdates.bio = updates.bio;
  if (updates.city !== undefined) dbUpdates.city = updates.city;
  if (updates.avatarUrl !== undefined) dbUpdates.avatar_url = updates.avatarUrl;

  const { data, error } = await supabase
    .from('profiles')
    .update(dbUpdates)
    .eq('id', userId)
    .select()
    .single();

  if (error) {
    console.error('Error updating profile:', JSON.stringify(error, null, 2));
    throw error;
  }
  return mapProfileToUser(data);
};

export const fetchOwnProfile = async (userId: string): Promise<User | null> => {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) {
    console.warn('fetchOwnProfile', error.message);
    return null;
  }
  return data ? mapProfileToUser(data) : null;
};

export const ensureProfileEmail = async (userId: string, email?: string | null) => {
  const normalized = asOptionalString(email)?.toLowerCase();
  if (!userId || !normalized) return;
  const { data } = await supabase.from('profiles').select('email').eq('id', userId).maybeSingle();
  if ((data?.email || '').trim().toLowerCase() === normalized) return;
  const { error } = await supabase.from('profiles').update({ email: normalized }).eq('id', userId);
  if (error) console.warn('ensureProfileEmail', error.message);
};

export const unlinkTelegram = async (userId: string): Promise<User> => {
  const { data, error } = await supabase
    .from('profiles')
    .update({
      telegram_chat_id: null,
      telegram_username: null,
      telegram_id: null,
    })
    .eq('id', userId)
    .select()
    .single();
  if (error) throw error;
  return mapProfileToUser(data);
};

export const uploadUserAvatar = async (userId: string, file: File): Promise<string> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.id !== userId) {
    throw new AvatarUploadError('Не удалось обновить фото. Прежнее фото сохранено.');
  }
  const { data: profile } = await supabase
    .from('profiles')
    .select('avatar_url')
    .eq('id', user.id)
    .maybeSingle();
  const { path } = await replaceUserAvatar({
    userId: user.id,
    file,
    origin: SUPABASE_URL,
    previousStored: profile?.avatar_url ?? null,
    storage: {
      upload: async (objectPath, body, contentType) => {
        await uploadObject(STORAGE_BUCKETS.avatars, objectPath, body, {
          contentType,
          upsert: false,
          cacheControl: '31536000',
        });
      },
      remove: async (objectPath) => {
        const { error } = await supabase.storage.from(STORAGE_BUCKETS.avatars).remove([objectPath]);
        if (error) throw error;
      },
    },
    saveProfile: async (objectPath) => {
      await updateUserProfile(user.id, { avatarUrl: objectPath });
    },
  });
  return path;
};

const listStorageKeys = async (bucket: string, prefix: string): Promise<string[]> => {
  const keys: string[] = [];
  const walk = async (path: string) => {
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.storage.from(bucket).list(path, { limit: pageSize, offset });
      if (error) {
        if (confirmedSourceMissing(error)) return;
        throw new Error('Не удалось прочитать файл для архива');
      }
      if (!data) return;
      for (const item of data) {
        const full = path ? `${path}/${item.name}` : item.name;
        const isFolder = item.id === null || !item.metadata;
        if (isFolder) await walk(full);
        else keys.push(full);
      }
      if (data.length < pageSize) break;
    }
  };
  await walk(prefix);
  return keys;
};

const purgeUserStorage = async (userId: string) => {
  const buckets = [STORAGE_BUCKETS.files, STORAGE_BUCKETS.avatars, STORAGE_BUCKETS.chat];
  for (const bucket of buckets) {
    try {
      const keys = await listStorageKeys(bucket, userId);
      for (let i = 0; i < keys.length; i += 100) {
        const { error } = await supabase.storage.from(bucket).remove(keys.slice(i, i + 100));
        if (!sourceRemovalSucceeded(error)) console.warn(`Storage purge failed for ${bucket}`);
      }
    } catch (e) {
      if (!confirmedSourceMissing(e)) console.warn(`Storage purge failed for ${bucket}`);
    }
  }
};

export const logAdminAudit = async (
  actionType: 'VIEW' | 'UPDATE' | 'EXPORT' | 'DELETE',
  targetUserId?: string,
  metadata?: Record<string, unknown>
) => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase.from('admin_audit_log').insert({
    admin_id: user.id,
    action_type: actionType,
    target_user_id: targetUserId || null,
    metadata: metadata || {},
  });
  if (error) console.warn('admin_audit_log insert failed', error);
};

export const blockUser = async (userId: string, blocked = true) => {
  const { error } = await supabase.rpc('block_user', {
    p_user_id: userId,
    p_blocked: blocked,
  });
  if (error) throw new Error(error.message);
};

export const deleteUser = async (userId: string) => {
  const { error } = await supabase.rpc('delete_user_securely', {
    target_user_id: userId
  });

  if (error) {
    console.error("RPC Delete Error:", error);
    throw new Error(error.message);
  }

  await purgeUserStorage(userId);

  try {
    const { data: profile } = await supabase.from('profiles').select('avatar_url').eq('id', userId).maybeSingle();
    if (profile?.avatar_url) {
      const urlParts = profile.avatar_url.split('/avatars/');
      if (urlParts.length > 1) {
        const { error: avatarError } = await supabase.storage.from('avatars').remove([urlParts[1]]);
        if (!sourceRemovalSucceeded(avatarError)) console.warn('Avatar cleanup failed');
      }
    }
  } catch (e) {
    if (!confirmedSourceMissing(e)) console.warn('Avatar cleanup failed');
  }
};

export const terminateOwnAccount = async (confirmation: string) => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Необходима авторизация');
  await purgeUserStorage(user.id);
  const { error } = await supabase.functions.invoke('terminate-own-account', {
    body: { confirmation },
  });
  if (error) {
    throw new Error(error.message || 'Не удалось удалить аккаунт');
  }
};

const normalizeEmail = (value?: string | null) => (value || '').trim().toLowerCase();

const canAccessProject = (
  project: Pick<ProjectRow, 'designer_id' | 'client_id' | 'client_email' | 'organization_id'>,
  currentUserId: string,
  currentUserRole?: string,
  userEmail?: string,
  organizationId?: string | null,
) => {
  if (currentUserRole === UserRole.ADMIN) return true;
  if (project.designer_id === currentUserId || project.client_id === currentUserId) return true;
  if (organizationId && project.organization_id === organizationId) return true;
  const email = normalizeEmail(userEmail);
  return Boolean(email && normalizeEmail(project.client_email) === email);
};

const projectListFilter = (userId: string, userEmail?: string, organizationId?: string | null) => {
  const email = normalizeEmail(userEmail);
  const filters = [`designer_id.eq.${userId}`, `client_id.eq.${userId}`];
  if (organizationId) filters.push(`organization_id.eq.${organizationId}`);
  if (email) {
    // Quotes are required: otherwise PostgREST splits nikitakozlovskiy49@gmail.com on "."
    filters.push(`client_email.eq."${email}"`);
  }
  return filters.join(',');
};

/** Lightweight list for the attention center, using the same scope as the dashboard. */
export const fetchProjectOptions = async (
  userId: string, role: UserRole, userEmail?: string, organizationId?: string | null,
): Promise<Array<{ id: string; name: string }>> => {
  const projects: Array<{ id: string; name: string }> = [];
  for (let offset = 0; ; offset += 100) {
    let query = supabase.from('projects').select('id, name').order('id').range(offset, offset + 99);
    if (role !== UserRole.ADMIN) query = query.or(projectListFilter(userId, userEmail, organizationId));
    const { data, error } = await query;
    if (error) throw error;
    projects.push(...(data || []).map(row => ({ id: String(row.id), name: String(row.name || 'Проект') })));
    if (!data || data.length < 100) return projects;
  }
};
export const fetchProjects = async (
  userId: string,
  role?: UserRole,
  userEmail?: string,
  organizationId?: string | null,
): Promise<Project[]> => {
  const filter = projectListFilter(userId, userEmail, organizationId);
  const pageSize = 100;
  const projects: any[] = [];
  for (let page = 0; ; page += 1) {
    let query = supabase
      .from('projects')
      .select('*, designer:profiles!designer_id(*), client:profiles!client_id(*), files(id, type, url, name, storage_provider, storage_path, thumbnail_storage_path, status, approval_status, client_comment, status_comment, upload_date, lifecycle_status, deletion_requested_by)')
      .order('created_at', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize - 1);
    if (role !== UserRole.ADMIN) query = query.or(filter);
    const { data, error } = await query;
    if (error || !Array.isArray(data)) throw new Error('Не удалось загрузить список проектов.');
    projects.push(...data);
    if (!data || data.length < pageSize) break;
  }
  return projects.map(p => mapDbProjectToApp(p, p.files));
};

export const fetchProjectDetails = async (
  projectId: string,
  currentUserId: string,
  currentUserRole: string,
  userEmail?: string,
  organizationId?: string | null,
): Promise<Project | null> => {
  const { data: project, error: projError } = await supabase
    .from('projects')
    .select('*, designer:profiles!designer_id(*), client:profiles!client_id(*)')
    .eq('id', projectId)
    .single();

  if (projError) {
    console.error('Error fetching project details:', projError);
    return null;
  }
  if (!project) return null;

  // CROSS-TENANT ISOLATION CHECK (DEFENSE IN DEPTH)
  // Even if RLS fails or is permissive, frontend guarantees user cannot view foreign projects
  if (!canAccessProject(project, currentUserId, currentUserRole, userEmail, organizationId)) {
    console.error('[SECURITY] RLS Bypass detected. Unauthorized access to foreign project blocked.');
    return null; // Silent deny
  }

  const { data: files, error: filesError } = await supabase
    .from('files')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  if (filesError) {
    console.error('Error fetching project files:', filesError);
  }

  const fileRows = (files || []) as FileRow[];
  const fileIds = fileRows.map((file) => file.id).filter(Boolean);
  let versionRows: FileVersionRow[] = [];
  if (fileIds.length) {
    const { data: versions, error: versionsError } = await supabase
      .from('file_versions')
      .select('*')
      .in('file_id', fileIds)
      .order('sequence_no', { ascending: true });
    if (versionsError) console.error('Error fetching file versions:', versionsError);
    else versionRows = (versions || []) as FileVersionRow[];
  }
  const versionsByFile = new Map<string, FileVersionRow[]>();
  versionRows.forEach((version) => {
    const group = versionsByFile.get(version.file_id) || [];
    group.push(version);
    versionsByFile.set(version.file_id, group);
  });
  const enrichedFiles = fileRows.map((file) => {
    const versions = versionsByFile.get(file.id) || [];
    const clientPreferred = versions.some((version) => version.id === file.review_version_id)
      ? file.review_version_id
      : versions[versions.length - 1]?.id;
    return {
      ...file,
      versions,
      display_version_id: currentUserRole === UserRole.CLIENT
        ? clientPreferred
        : (file.current_version_id || versions[versions.length - 1]?.id),
    };
  });

  return mapDbProjectToApp(project, enrichedFiles);
};

export const inviteClientToProject = async (params: {
  projectId: string;
  clientEmail: string;
  projectName?: string;
  designerName?: string;
}) => {
  const clientEmail = normalizeEmail(params.clientEmail);
  if (!clientEmail || !clientEmail.includes('@')) return false;

  const { data, error } = await supabase.functions.invoke('invite-client', {
    body: {
      projectId: params.projectId,
      clientEmail,
      projectName: params.projectName || '',
      designerName: params.designerName || '',
    },
  });

  if (error) {
    throw error;
  }
  if (data?.success !== true) throw new Error('Почтовый сервер не подтвердил отправку приглашения.');
  return true;
};

export const tryInviteClient = async (
  project: { id: string; name?: string; designer?: { name?: string } },
  email?: string | null
) => {
  const clientEmail = normalizeEmail(email);
  if (!clientEmail) return undefined;
  try {
    const accepted = await withTimeout(
      inviteClientToProject({
        projectId: project.id,
        clientEmail,
        projectName: project.name,
        designerName: project.designer?.name,
      }),
      18000,
      'Отправка письма клиенту заняла слишком много времени.'
    );
    return accepted ? 'accepted' as const : 'failed' as const;
  } catch {
    return 'failed' as const;
  }
};

export const createNewProject = async (projectData: Partial<Project> & { clientEmail?: string }, designerId: string) => {
  if (!designerId) throw new Error("User ID (designerId) is missing.");

  const clientEmail = normalizeEmail(projectData.clientEmail);

  const { data, error } = await supabase
    .from('projects')
    .insert({
      name: projectData.name,
      address: projectData.address,
      area: projectData.area,
      description: normalizeProjectConcept(projectData.description),
      status: 'IN_PROGRESS',
      designer_id: designerId,
      client_email: clientEmail || null,
      client_id: null
    })
    .select('*, designer:profiles!designer_id(*), client:profiles!client_id(*)').single();

  if (error) {
    console.error('Supabase Create Project Error:', error);
    throw error;
  }

  const project = mapDbProjectToApp(data);
  void logProjectActivity({
    projectId: project.id,
    userId: designerId,
    action: 'CREATE_PROJECT',
    entityType: 'PROJECT',
    entityId: project.id,
    details: { name: project.name },
  });
  const invitationDelivery = await tryInviteClient(project, clientEmail);
  return { ...project, invitationDelivery };
};

export const updateProject = async (projectId: string, updates: Partial<Project> & { clientEmail?: string }) => {
  const dbUpdates: any = {};
  if (updates.name) dbUpdates.name = updates.name;
  if (updates.address) dbUpdates.address = updates.address;
  if (updates.area) dbUpdates.area = updates.area;
  if (updates.description !== undefined) dbUpdates.description = normalizeProjectConcept(updates.description);
  if (updates.status) dbUpdates.status = updates.status;
  if (updates.coverUrl !== undefined) dbUpdates.cover_url = updates.coverUrl || null;
  if (updates.clientEmail !== undefined) dbUpdates.client_email = normalizeEmail(updates.clientEmail) || null;
  if (updates.visualizationRooms !== undefined) dbUpdates.visualization_rooms = updates.visualizationRooms;
  if (updates.layoutRooms !== undefined) dbUpdates.layout_rooms = updates.layoutRooms;
  if (updates.drawingRooms !== undefined) dbUpdates.drawing_rooms = updates.drawingRooms;
  if (updates.workflowCompleted !== undefined) dbUpdates.workflow_completed = updates.workflowCompleted;
  if (updates.version !== undefined) dbUpdates.version = updates.version + 1;

  let previousEmail = '';
  if (updates.clientEmail !== undefined) {
    const { data: prev } = await supabase
      .from('projects')
      .select('client_email')
      .eq('id', projectId)
      .maybeSingle();
    previousEmail = normalizeEmail(prev?.client_email);
  }

  let query = supabase
    .from('projects')
    .update(dbUpdates)
    .eq('id', projectId);

  if (updates.version !== undefined) {
    query = query.eq('version', updates.version);
  }

  const { data, error } = await query.select('*, designer:profiles!designer_id(*), client:profiles!client_id(*)').maybeSingle();

  if (error) {
    console.error('Error updating project:', error);
    throw error;
  }

  // Защита от состояния гонки: если пользователь пытался обновить устаревшую версию
  if (!data && updates.version !== undefined) {
    throw new Error('OptimisticLockError: База данных устарела из-за параллельного редактирования. Пожалуйста, обновите страницу.');
  }

  if (!data) throw new Error("Update failed, no data returned.");

  const project = mapDbProjectToApp(data);
  let invitationDelivery: 'accepted' | 'failed' | undefined;
  if (updates.clientEmail !== undefined) {
    const nextEmail = normalizeEmail(updates.clientEmail);
    if (nextEmail && nextEmail !== previousEmail) {
      invitationDelivery = await tryInviteClient(project, nextEmail);
    }
  }
  return { ...project, invitationDelivery };
};

export const uploadProjectCover = async (projectId: string, file: File) => {
  const prepared = await prepareCoverImage(file).catch(() => file);
  const ownerId = await fetchProjectStorageOwnerId(projectId);
  const filePath = projectCoverObjectPath(ownerId, projectId, prepared.name || 'cover.jpg');
  const publicUrl = await withTimeout(
    uploadObject(STORAGE_BUCKETS.files, filePath, prepared, {
      contentType: prepared.type || 'image/jpeg',
    }),
    COVER_UPLOAD_TIMEOUT_MS,
    'Загрузка обложки заняла слишком много времени. Попробуйте фото меньшего размера.'
  );

  const { error } = await supabase
    .from('projects')
    .update({ cover_url: publicUrl })
    .eq('id', projectId);

  if (error) {
    console.error('Error saving cover_url:', error);
    throw new Error(error.message || 'Не удалось сохранить обложку');
  }

  return publicUrl;
};

export const deleteProject = async (_projectId: string): Promise<never> => {
  throw new Error('project_deletion_use_edge');
};

export const fetchMessages = async (
  projectId: string,
  page = 0,
  limit = 100,
  beforeTimestamp?: string,
): Promise<ChatMessage[]> => {
  let query = supabase
    .from('messages')
    .select('*, sender:profiles!sender_id(name, role, email, avatar_url)')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });
  if (beforeTimestamp) query = query.lt('created_at', beforeTimestamp);
  const from = beforeTimestamp ? 0 : page * limit;
  const { data, error } = await query.range(from, from + limit - 1);

  if (error) return [];
  // Поскольку сортировали по убыванию для пагинации, возвращаем в правильном хронологическом порядке
  return data.map(mapDbMessageToApp).reverse();
};

// Updated sendMessage to include attachmentUrl
export const sendMessage = async (projectId: string, senderId: string, text: string, attachmentUrl?: string | null, userDetails?: { projectName?: string; senderRole?: string }) => {
  const clipped = clipChatText(text);
  const { data, error } = await supabase
    .from('messages')
    .insert({
      project_id: projectId,
      sender_id: senderId,
      text: clipped,
      attachment_url: attachmentUrl,
      is_read: false
    })
    .select()
    .single();

  if (error) {
    if (attachmentUrl) {
      await removeStorageByUrl(STORAGE_BUCKETS.chat, attachmentUrl);
    }
    throw error;
  }

  requestChatModerationTelegramNotify(data.id);

  const { data: dataWithSender, error: fetchError } = await supabase
    .from('messages')
    .select('*, sender:profiles!sender_id(name, role, email, avatar_url)')
    .eq('id', data.id)
    .single();

  if (fetchError) {
    return mapDbMessageToApp(data);
  }
  return mapDbMessageToApp(dataWithSender);
};

export const requestChatModerationTelegramNotify = (messageId?: string | null) => {
  if (!messageId) return;
  void supabase.functions
    .invoke('notify-chat-moderation', { body: { message_id: messageId } })
    .then(({ error }) => {
      if (error) console.error('Chat moderation Telegram notify failed');
    })
    .catch(() => {
      console.error('Chat moderation Telegram notify failed');
    });
};

export const requestChatTelegramNotify = (messageId?: string | null) => {
  if (!messageId) return;
  void supabase.functions
    .invoke('notify-chat-message', { body: { message_id: messageId } })
    .then(({ error }) => {
      if (error) console.error('Chat Telegram notify failed');
    })
    .catch(() => {
      console.error('Chat Telegram notify failed');
    });
};

export const requestSupportTelegramNotify = (messageId?: string | null) => {
  if (!messageId) return;
  void supabase.functions
    .invoke('notify-support-message', { body: { message_id: messageId } })
    .then(({ error }) => {
      if (error) console.error('Support Telegram notify failed');
    })
    .catch(() => {
      console.error('Support Telegram notify failed');
    });
};

export const requestFilesTelegramNotify = (fileIds?: Array<string | null | undefined>) => {
  const file_ids = [...new Set((fileIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
  if (!file_ids.length) return;
  for (let i = 0; i < file_ids.length; i += 40) {
    const chunk = file_ids.slice(i, i + 40);
    void supabase.functions
      .invoke('notify-files-uploaded', { body: { file_ids: chunk } })
      .then(({ error }) => {
        if (error) console.error('Files Telegram notify failed');
      })
      .catch(() => {
        console.error('Files Telegram notify failed');
      });
  }
};

export const requestFileCommentTelegramNotify = (commentId?: string | null) => {
  if (!commentId) return;
  void supabase.functions
    .invoke('notify-file-comment', { body: { comment_id: commentId } })
    .then(({ error }) => {
      if (error) console.error('File comment Telegram notify failed');
    })
    .catch(() => {
      console.error('File comment Telegram notify failed');
    });
};

export const requestFileDecisionTelegramNotify = async (fileId: string): Promise<boolean> => {
  try {
    const { data, error } = await supabase.functions.invoke('notify-file-decision', { body: { file_id: fileId } });
    // The in-app channel can be active even when the messenger is paused.
    if (error || data?.ok !== true || data.skipped) return false;
    return data.inApp === true || (Array.isArray(data.results)
      && data.results.length > 0 && data.results.every((item: { status: string }) => ['sent', 'already_sent'].includes(item.status)));
  } catch {
    return false;
  }
};

export const requestQuestionnaireReadyTelegramNotify = (questionnaireId?: string | null) => {
  if (!questionnaireId) return;
  void supabase.functions
    .invoke('notify-questionnaire-ready', { body: { questionnaire_id: questionnaireId } })
    .then(({ error }) => {
      if (error) console.error('Questionnaire ready Telegram notify failed');
    })
    .catch(() => {
      console.error('Questionnaire ready Telegram notify failed');
    });
};

export const requestQuestionnaireFileTelegramNotify = (
  questionnaireId?: string | null,
  slot?: 'designer' | 'client',
) => {
  if (!questionnaireId || (slot !== 'designer' && slot !== 'client')) return;
  void supabase.functions
    .invoke('notify-questionnaire-file', { body: { questionnaire_id: questionnaireId, slot } })
    .then(({ error }) => {
      if (error) console.error('Questionnaire file Telegram notify failed');
    })
    .catch(() => {
      console.error('Questionnaire file Telegram notify failed');
    });
};

export const requestQuestionnaireDoneTelegramNotify = (questionnaireId?: string | null) => {
  if (!questionnaireId) return;
  void supabase.functions
    .invoke('notify-questionnaire-done', { body: { questionnaire_id: questionnaireId } })
    .then(({ error }) => {
      if (error) console.error('Questionnaire done Telegram notify failed');
    })
    .catch(() => {
      console.error('Questionnaire done Telegram notify failed');
    });
};

export const requestProjectStageTelegramNotify = (projectId?: string | null, stageId?: string | null) => {
  if (!projectId || !stageId) return;
  void supabase.functions
    .invoke('notify-project-stage', { body: { project_id: projectId, stage_id: stageId } })
    .then(({ error }) => {
      if (error) console.error('Project stage Telegram notify failed');
    })
    .catch(() => {
      console.error('Project stage Telegram notify failed');
    });
};

export const requestProjectAssignedTelegramNotify = (projectId?: string | null) => {
  if (!projectId) return;
  void supabase.functions
    .invoke('notify-project-assigned', { body: { project_id: projectId } })
    .then(({ error }) => {
      if (error) console.error('Project assigned Telegram notify failed');
    })
    .catch(() => {
      console.error('Project assigned Telegram notify failed');
    });
};

export const requestRegistrationTelegramNotify = () => {
  void supabase.functions
    .invoke('notify-registration', { body: {} })
    .then(({ error }) => {
      if (error) console.error('Registration Telegram notify failed');
    })
    .catch(() => {
      console.error('Registration Telegram notify failed');
    });
};

export const requestStudioCreatedTelegramNotify = (organizationId?: string | null) => {
  const organization_id = String(organizationId || '').trim();
  if (!organization_id) return;
  void supabase.functions
    .invoke('notify-studio-created', { body: { organization_id } })
    .then(({ error }) => {
      if (error) console.error('Studio created Telegram notify failed');
    })
    .catch(() => {
      console.error('Studio created Telegram notify failed');
    });
};

export const requestStudioInviteSentTelegramNotify = (eventId?: string | null) => {
  const event_id = String(eventId || '').trim();
  if (!event_id) return;
  void supabase.functions
    .invoke('notify-studio-invite-sent', { body: { event_id } })
    .then(({ error }) => {
      if (error) console.error('Studio invite sent Telegram notify failed');
    })
    .catch(() => {
      console.error('Studio invite sent Telegram notify failed');
    });
};

export const requestStudioInviteAcceptedTelegramNotify = () => {
  void supabase.functions
    .invoke('notify-studio-invite-accepted', { body: {} })
    .then(({ error }) => {
      if (error) console.error('Studio invite accepted Telegram notify failed');
    })
    .catch(() => {
      console.error('Studio invite accepted Telegram notify failed');
    });
};

export const requestStudioDeletionRequestedTelegramNotify = (eventId?: string | null) => {
  const event_id = String(eventId || '').trim();
  if (!event_id) return;
  void supabase.functions
    .invoke('notify-studio-deletion-requested', { body: { event_id } })
    .then(({ error }) => {
      if (error) console.error('Studio deletion requested Telegram notify failed');
    })
    .catch(() => {
      console.error('Studio deletion requested Telegram notify failed');
    });
};

export const requestStudioDeletionCancelledTelegramNotify = (eventId?: string | null) => {
  const event_id = String(eventId || '').trim();
  if (!event_id) return;
  void supabase.functions
    .invoke('notify-studio-deletion-cancelled', { body: { event_id } })
    .then(({ error }) => {
      if (error) console.error('Studio deletion cancelled Telegram notify failed');
    })
    .catch(() => {
      console.error('Studio deletion cancelled Telegram notify failed');
    });
};

export const requestStudioDeletedTelegramNotify = (eventId?: string | null) => {
  const event_id = String(eventId || '').trim();
  if (!event_id) return;
  void supabase.functions
    .invoke('notify-studio-deleted', { body: { event_id } })
    .then(({ error }) => {
      if (error) console.error('Studio deleted Telegram notify failed');
    })
    .catch(() => {
      console.error('Studio deleted Telegram notify failed');
    });
};

export const requestDeletionRequestFiledTelegramNotify = (deletionRequestId?: string | null) => {
  const deletion_request_id = String(deletionRequestId || '').trim();
  if (!deletion_request_id) return;
  void supabase.functions
    .invoke('notify-deletion-request-filed', { body: { deletion_request_id } })
    .then(({ error }) => {
      if (error) console.error('Deletion request filed Telegram notify failed');
    })
    .catch(() => {
      console.error('Deletion request filed Telegram notify failed');
    });
};

export const requestDeletionRequestResolvedTelegramNotify = (deletionRequestId?: string | null) => {
  const deletion_request_id = String(deletionRequestId || '').trim();
  if (!deletion_request_id) return;
  void supabase.functions
    .invoke('notify-deletion-request-resolved', { body: { deletion_request_id } })
    .then(({ error }) => {
      if (error) console.error('Deletion request resolved Telegram notify failed');
    })
    .catch(() => {
      console.error('Deletion request resolved Telegram notify failed');
    });
};

export const updateMessageText = async (messageId: string, text: string) => {
  const clipped = clipChatText(text);
  const { data, error } = await supabase
    .from('messages')
    .update({ text: clipped })
    .eq('id', messageId)
    .select()
    .single();
  if (error) throw error;
  requestChatModerationTelegramNotify(data.id);
  return mapDbMessageToApp(data);
};

export const deleteMessage = async (messageId: string) => {
  const { error } = await supabase.from('messages').delete().eq('id', messageId);
  if (error) throw error;
};

export const markMessagesAsRead = async (projectId: string, currentUserId: string) => {
  await supabase
    .from('messages')
    .update({ is_read: true })
    .eq('project_id', projectId)
    .neq('sender_id', currentUserId)
    .eq('is_read', false);
  clearChatInboxUnread(projectId);
};

export interface SupportThreadInfo {
  id: string;
  isGuest: boolean;
  contactInfo?: string;
}

export const fetchSupportThreads = async (): Promise<SupportThreadInfo[]> => {
  // CORRECTED: Query support_messages to get unique users/guests who have chatted
  const { data, error } = await supabase
    .from('support_messages')
    .select('user_id, guest_id, contact_info')
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    console.error("Error fetching support threads:", error);
    return [];
  }

  if (!data) return [];

  const uniqueThreads = new Map<string, SupportThreadInfo>();

  data.forEach(msg => {
    if (msg.user_id && !uniqueThreads.has(msg.user_id)) {
      uniqueThreads.set(msg.user_id, { id: msg.user_id, isGuest: false });
    } else if (msg.guest_id && !msg.user_id && !uniqueThreads.has(msg.guest_id)) {
      uniqueThreads.set(msg.guest_id, { id: msg.guest_id, isGuest: true, contactInfo: msg.contact_info });
    }
  });

  return Array.from(uniqueThreads.values());
};

export const fetchUnreadSupportCounts = async (): Promise<Record<string, number>> => {
  const { data, error } = await supabase
    .from('support_messages')
    .select('user_id, guest_id')
    .eq('is_read', false)
    .eq('sender_type', 'user');

  if (error) {
    console.error("Error fetching unread support counts:", error);
    return {};
  }

  const counts: Record<string, number> = {};
  data.forEach((row: any) => {
    if (row.user_id) {
      counts[row.user_id] = (counts[row.user_id] || 0) + 1;
    } else if (row.guest_id) {
      counts[row.guest_id] = (counts[row.guest_id] || 0) + 1;
    }
  });
  return counts;
};

export const markSupportMessagesAsRead = async (userIdOrGuestId: string, senderType: 'user' | 'admin', isGuest: boolean = false) => {
  // senderType = whose incoming messages the current reader is acknowledging.
  // Admin reading a user/guest thread passes 'user'. A designer/client reading VIZIUM support passes 'admin'.
  if (!isGuest && senderType === 'admin') {
    const { error } = await supabase.rpc('mark_own_support_admin_messages_read');
    if (error) throw error;
    return;
  }

  let query = supabase
    .from('support_messages')
    .update({ is_read: true })
    .eq('sender_type', senderType)
    .eq('is_read', false);

  if (isGuest) {
    query = query.eq('guest_id', userIdOrGuestId).is('user_id', null);
  } else {
    query = query.eq('user_id', userIdOrGuestId);
  }

  const { error } = await query;
  if (error) throw error;
};

// Acknowledge only the messages actually loaded by the administrator.
export const acknowledgeAdminSupportThread = async (threadId: string, isGuest: boolean, messages: ChatMessage[], adminId: string) => {
  const ids = messages.filter(message => message.senderId !== 'admin').map(message => message.id);
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100);
    let update = supabase.from('support_messages').update({ is_read: true })
      .in('id', batch).eq('sender_type', 'user').eq('is_read', false);
    update = isGuest ? update.eq('guest_id', threadId).is('user_id', null) : update.eq('user_id', threadId);
    const { error } = await update;
    if (error) throw error;
    const { error: notificationError } = await supabase.from('app_notifications')
      .update({ read_at: new Date().toISOString() }).eq('recipient_user_id', adminId)
      .eq('category', 'SUPPORT').in('event_type', ['SUPPORT_MESSAGE', 'GUEST_SUPPORT_MESSAGE'])
      .in('entity_key', batch).is('read_at', null);
    if (notificationError) throw notificationError;
  }
  window.dispatchEvent(new Event('vizium:refresh-attention'));
};

export const fetchDesignerClients = async (designerId: string): Promise<User[]> => {
  const { data: projects } = await supabase
    .from('projects')
    .select('client_id')
    .eq('designer_id', designerId)
    .not('client_id', 'is', null);

  if (!projects) return [];
  const uniqueClientIds = [...new Set(projects.map(p => p.client_id))];
  if (uniqueClientIds.length === 0) return [];

  const { data: profiles } = await supabase.from('profiles').select('*').in('id', uniqueClientIds);
  return profiles ? profiles.map(mapProfileToUser) : [];
};

export interface ChatSummary {
  projectId: string;
  projectName: string;
  clientId?: string;
  clientName: string;
  clientEmail?: string;
  clientAvatar?: string;
  lastMessage?: string;
  lastMessageDate?: string;
  unreadCount: number;
}

export const fetchDesignerChats = async (designerId: string): Promise<ChatSummary[]> => {
  const { data, error } = await supabase.rpc('get_designer_chats_summary', {
    p_designer_id: designerId
  });

  if (error) {
    console.error("Error fetching chats summary via RPC:", error);
    return [];
  }

  const chats: ChatSummary[] = (data || []).map((row: any) => ({
    projectId: row.project_id,
    projectName: row.project_name,
    clientId: row.client_id,
    clientName: row.client_name,
    clientEmail: row.client_email,
    clientAvatar: row.client_avatar,
    unreadCount: Number(row.unread_count) || 0,
    lastMessage: row.last_message,
    lastMessageDate: row.last_message_date
  }));

  return chats.sort((a, b) => {
    if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
    return new Date(b.lastMessageDate || 0).getTime() - new Date(a.lastMessageDate || 0).getTime();
  });
};

export const uploadProjectFileVersion = async (
  material: ProjectFile,
  file: File,
  uploader: { id: string },
  onByteProgress?: (loaded: number, total: number) => void,
): Promise<FileContentVersion> => {
  if (!material.currentVersionId) throw new Error('Текущая версия материала не определена');
  if (isProbablyVideo(file) && material.tabId !== TabId.OTHER) {
    throw new Error('Видео загружается только в «Прочие файлы»');
  }
  const ownerId = await getCachedProjectOwnerId(material.projectId);
  const ready = isProbablyImage(file) ? await prepareVizImage(file) : file;
  const path = projectTabObjectPath(ownerId, material.projectId, material.tabId, ready.name);
  let fileType: ProjectFile['type'] = 'other';
  if (ready.type.startsWith('image/') || isProbablyImage(ready)) fileType = 'image';
  else if (isProbablyVideo(ready) || isProbablyVideo(file)) fileType = 'video';
  else if (ready.type === 'application/pdf' || file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) fileType = 'pdf';
  else if (isOfficeFileName(file.name) || /word|spreadsheet|excel|officedocument|msword/i.test(`${ready.type} ${file.type}`)) fileType = 'doc';

  let thumbnailPath: string | null = null;
  try {
    const timeoutMs = ready.size > 40_000_000 ? 300_000 : ready.size > 15_000_000 ? 180_000 : FILE_UPLOAD_TIMEOUT_MS;
    await uploadObject(STORAGE_BUCKETS.files, path, ready, {
      contentType: ready.type || file.type || 'application/octet-stream',
      cacheControl: '31536000',
      timeoutMs,
      onProgress: onByteProgress,
    });
    if (fileType === 'image' && isRasterThumbSource(ready)) {
      const thumb = await createImageThumbnail(ready).catch(() => null);
      if (thumb) {
        thumbnailPath = projectTabThumbObjectPath(path, thumb.ext);
        const thumbnailFile = new File([thumb.blob], `thumb.${thumb.ext}`, { type: thumb.mime });
        await uploadObject(STORAGE_BUCKETS.files, thumbnailPath, thumbnailFile, {
          contentType: thumbnailFile.type,
          cacheControl: '31536000',
        });
      }
    }
    const { data, error } = await supabase.rpc('register_file_version', {
      p_file_id: material.id,
      p_expected_current_version_id: material.currentVersionId,
      p_storage_path: path,
      p_thumbnail_storage_path: thumbnailPath,
      p_name: file.name,
      p_type: fileType,
      p_size: ready.size,
    });
    if (error || !data) throw error || new Error('Не удалось зарегистрировать версию файла');
    return mapDbVersionToApp(data as FileVersionRow);
  } catch (error) {
    await supabase.storage.from(STORAGE_BUCKETS.files).remove([path, ...(thumbnailPath ? [thumbnailPath] : [])]).catch(() => undefined);
    throw error;
  }
};

export const requestFileReviewNotify = (fileVersionId?: string | null) => {
  if (!fileVersionId) return;
  void supabase.functions.invoke('notify-file-review', { body: { file_version_id: fileVersionId } })
    .then(({ error }) => { if (error) console.error('File review notify failed'); })
    .catch(() => console.error('File review notify failed'));
};

export const submitFileVersionForReview = async (fileVersionId: string) => {
  const { data, error } = await supabase.rpc('submit_file_version_for_review', {
    p_file_version_id: fileVersionId,
  });
  if (error) throw error;
  // The RPC is idempotent. Repeating the action is also a safe way to retry a
  // notification that could not be delivered after the version was submitted.
  requestFileReviewNotify(fileVersionId);
  return data as { submitted: boolean; versionId: string; fileId: string; projectId: string; tab: string; clientId?: string | null };
};
export const updateFileStatus = async (fileId: string, status: FileStatus, comment: string | undefined, fileVersionId: string) => {
  const dbStatus = status === FileStatus.APPROVED ? 'approved'
    : status === FileStatus.REVISION ? 'edits'
    : status === FileStatus.REJECTED ? 'rejected' : null;
  if (!dbStatus) throw new Error('Выберите решение по материалу.');

  if (fileVersionId) {
    const { data, error } = await supabase.rpc('record_file_version_decision', {
      p_file_version_id: fileVersionId,
      p_status: dbStatus,
      p_comment: comment ?? null,
    });
    if (error) {
      if (error.message?.includes('review_version_superseded')) throw new Error('Эта версия заменена. Откройте актуальный материал.');
      if (error.message?.includes('open_remarks_block_approval')) throw new Error('Сначала закройте открытые замечания к этой версии.');
      throw new Error('Не удалось подтвердить решение. Проверьте состояние материала.');
    }
    if (data?.fileId !== fileId || data.versionId !== fileVersionId || data.status !== dbStatus) {
      throw new Error('Решение не подтверждено. Обновите проект и проверьте версию.');
    }
    return dbStatus;
  }
  throw new Error('Версия материала не определена. Обновите проект и повторите действие.');
};

const mapDbCommentToApp = (row: any): FileComment => ({
  imagePaths: row.image_paths || [],
  id: row.id,
  fileId: row.file_id,
  fileVersionId: row.file_version_id ?? null,
  authorId: row.author_id,
  body: row.body,
  createdAt: row.created_at,
  author: row.author ? {
    name: row.author.name || row.author.email || 'Участник',
    role: row.author.role,
    avatarUrl: row.author.avatar_url,
  } : undefined,
});

const COMMENT_COLUMNS = 'id, file_id, file_version_id, author_id, body, created_at, image_paths';
const COMMENT_SELECT_WITH_AUTHOR = `${COMMENT_COLUMNS}, author:profiles!author_id(name, role, email, avatar_url)`;

export const fetchFileComments = async (fileId: string, fileVersionId?: string | null, allVersions = false): Promise<FileComment[]> => {
  let query = supabase
    .from('file_comments')
    .select(COMMENT_SELECT_WITH_AUTHOR)
    .eq('file_id', fileId);
  query = allVersions ? query : fileVersionId
    ? query.or(`file_version_id.eq.${fileVersionId},file_version_id.is.null`)
    : query.is('file_version_id', null);
  const { data, error } = await query.order('created_at', { ascending: true });

  if (!error) return (data || []).map(mapDbCommentToApp);

  let fallbackQuery = supabase
    .from('file_comments')
    .select(COMMENT_COLUMNS)
    .eq('file_id', fileId);
  fallbackQuery = allVersions ? fallbackQuery : fileVersionId
    ? fallbackQuery.or(`file_version_id.eq.${fileVersionId},file_version_id.is.null`)
    : fallbackQuery.is('file_version_id', null);
  const fallback = await fallbackQuery.order('created_at', { ascending: true });
  if (fallback.error) {
    console.error('Error fetching file comments:', fallback.error);
    return [];
  }
  return (fallback.data || []).map(mapDbCommentToApp);
};

export const addFileComment = async (
  fileId: string,
  authorId: string,
  body: string,
  author?: FileComment['author'],
  fileVersionId?: string | null,
  images?: { paths: string[]; requestId: string },
): Promise<FileComment> => {
  const trimmed = body.trim();
  const { data, error } = await supabase
    .from('file_comments')
    .insert({ file_id: fileId, file_version_id: fileVersionId ?? null, author_id: authorId, body: trimmed,
      ...(images ? { id: images.requestId, image_paths: images.paths } : {}) })
    .select(COMMENT_COLUMNS)
    .single();

  if (error) {
    // A lost response must not duplicate a message or attach a second set of images.
    if (error.code !== '23505' || !images) throw error;
    const retry = await supabase.from('file_comments').select(COMMENT_COLUMNS).eq('id', images.requestId).single();
    if (retry.error || retry.data.file_id !== fileId || retry.data.file_version_id !== fileVersionId
      || retry.data.author_id !== authorId || retry.data.body !== trimmed
      || JSON.stringify(retry.data.image_paths) !== JSON.stringify(images.paths)) throw error;
    const mapped = mapDbCommentToApp(retry.data);
    return author ? { ...mapped, author } : mapped;
  }
  void logFileCommentActivity(fileId, authorId, trimmed);
  const mapped = mapDbCommentToApp(data);
  return author ? { ...mapped, author } : mapped;
};

export const clearFileRoomOnTab = async (projectId: string, tabId: TabId, room: string) => {
  const { error } = await supabase
    .from('files')
    .update({ room: null })
    .eq('project_id', projectId)
    .eq('tab_id', tabId)
    .eq('room', room);
  if (error) throw error;
};

export const clearVisualizationRoomOnFiles = (projectId: string, room: string) =>
  clearFileRoomOnTab(projectId, TabId.VISUALIZATIONS, room);

// --- ACCOUNT DELETION REQUESTS ---

const mapDeletionRequest = (row: any): DeletionRequest => ({
  id: row.id,
  user_id: row.user_id,
  reason: row.reason,
  status: row.status,
  created_at: row.created_at,
  requester_id: row.requester_id ?? null,
  request_kind: row.request_kind || 'self',
  target_project_id: row.target_project_id ?? null,
  user: row.user || undefined,
  requester: row.requester || undefined,
});

export const createDeletionRequest = async (userId: string, reason: string): Promise<DeletionRequest | null> => {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('deletion_requests')
    .insert([{
      user_id: userId,
      reason,
      status: 'pending',
      requester_id: user?.id || userId,
      request_kind: 'self',
    }])
    .select()
    .single();

  if (error) {
    console.error("Error creating deletion request:", error);
    throw error;
  }
  return mapDeletionRequest(data);
};

export const submitDesignerDeletionRequest = async (opts: {
  kind: 'designer_client' | 'designer_project';
  targetUserId: string;
  targetProjectId?: string | null;
  reason: string;
}): Promise<DeletionRequest> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Необходима авторизация');

  let pendingQuery = supabase
    .from('deletion_requests')
    .select('id')
    .eq('status', 'pending')
    .eq('request_kind', opts.kind)
    .eq('user_id', opts.targetUserId);
  pendingQuery = opts.targetProjectId
    ? pendingQuery.eq('target_project_id', opts.targetProjectId)
    : pendingQuery.is('target_project_id', null);
  const { data: pending } = await pendingQuery.maybeSingle();

  if (pending?.id) {
    throw new Error('Запрос на удаление уже отправлен и ждёт администратора.');
  }

  const { data, error } = await supabase
    .from('deletion_requests')
    .insert([{
      user_id: opts.targetUserId,
      reason: opts.reason,
      status: 'pending',
      requester_id: user.id,
      request_kind: opts.kind,
      target_project_id: opts.targetProjectId || null,
    }])
    .select('*, user:profiles!user_id(name, email, role, avatar_url), requester:profiles!requester_id(name, email, role)')
    .single();

  if (error) {
    console.error('submitDesignerDeletionRequest', error);
    throw new Error(error.message || 'Не удалось отправить запрос');
  }
  return mapDeletionRequest(data);
};

export const fetchDeletionRequests = async (): Promise<DeletionRequest[]> => {
  const full = await supabase
    .from('deletion_requests')
    .select('*, user:profiles!user_id(name, email, role, avatar_url), requester:profiles!requester_id(name, email, role)')
    .order('created_at', { ascending: false });

  if (!full.error) {
    return (full.data || []).map(mapDeletionRequest);
  }

  const fallback = await supabase
    .from('deletion_requests')
    .select('*, user:profiles!user_id(name, email, role, avatar_url)')
    .order('created_at', { ascending: false });

  if (fallback.error) {
    console.error("Error fetching deletion requests:", fallback.error);
    return [];
  }
  return (fallback.data || []).map(mapDeletionRequest);
};

export const fetchMyPendingDeletionMarks = async (): Promise<{ clientIds: string[]; projectIds: string[] } | null> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from('deletion_requests')
    .select('request_kind, user_id, target_project_id')
    .eq('requester_id', user.id)
    .eq('status', 'pending')
    .in('request_kind', ['designer_client', 'designer_project']);

  if (error) {
    console.error('fetchMyPendingDeletionMarks', error);
    return null;
  }

  const clientIds: string[] = [];
  const projectIds: string[] = [];
  for (const row of data || []) {
    if (row.request_kind === 'designer_client' && typeof row.user_id === 'string') clientIds.push(row.user_id);
    if (row.request_kind === 'designer_project' && typeof row.target_project_id === 'string') projectIds.push(row.target_project_id);
  }
  return { clientIds, projectIds };
};

export const fetchPendingDesignerClientDeletionIds = async (): Promise<string[] | null> => {
  const marks = await fetchMyPendingDeletionMarks();
  return marks ? marks.clientIds : null;
};

export const checkUserDeletionRequest = async (userId: string): Promise<DeletionRequest | null> => {
  const { data, error } = await supabase
    .from('deletion_requests')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("Error checking user deletion request:", error);
    return null;
  }
  return data ? mapDeletionRequest(data) : null;
};

export const updateDeletionRequestStatus = async (requestId: string, status: 'approved' | 'rejected') => {
  const { data, error } = await supabase
    .from('deletion_requests')
    .update({ status })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();

  if (error) {
    console.error("Error updating deletion request status:", error);
    if (String(error.message || '').includes('deletion_request_terminal_status')) {
      throw new Error('Запрос уже обработан');
    }
    throw error;
  }
  if (!data?.id) {
    throw new Error('Запрос уже обработан');
  }
};

const rollbackArchiveObjects = async (destKeys: string[]) => {
  for (let i = 0; i < destKeys.length; i += 100) {
    const slice = destKeys.slice(i, i + 100);
    const { error } = await supabase.storage.from('deletion-archive').remove(slice);
    if (!sourceRemovalSucceeded(error)) {
      throw new Error('Не удалось удалить копии незавершённой попытки');
    }
  }
};

const rollbackUnlinkedAttempt = async (archiveId: string, destKeys: string[]) => {
  const { data, error } = await supabase
    .from('deletion_archives')
    .select('id')
    .eq('id', archiveId)
    .maybeSingle();
  if (error) throw new Error('Не удалось прочитать архив');
  if (data?.id) return;
  await rollbackArchiveObjects(destKeys);
};

const rollbackIfUnowned = async (
  archiveId: string,
  destKeys: string[],
  insertError: { code?: string; message?: string },
): Promise<never> => {
  if (archiveInsertConflict(insertError)) throw new Error('Удаление уже выполняется');
  const { data, error } = await supabase
    .from('deletion_archives')
    .select('id')
    .eq('id', archiveId)
    .maybeSingle();
  if (error || data?.id) throw new Error(data?.id ? 'Удаление уже выполняется' : 'Не удалось прочитать архив');
  await rollbackArchiveObjects(destKeys);
  throw new Error('Не удалось сохранить архив');
};

const copyUserStorageToArchive = async (
  archiveId: string,
  userId: string,
  snapshot: Awaited<ReturnType<typeof collectDeletionSnapshot>>,
) => {
  const jobs: { bucket: string; key: string }[] = [];
  const seen = new Set<string>();
  const addJob = (bucket: string, key: string) => {
    const id = `${bucket}\0${key}`;
    if (seen.has(id)) return;
    seen.add(id);
    jobs.push({ bucket, key });
  };
  for (const bucket of [STORAGE_BUCKETS.files, STORAGE_BUCKETS.avatars, STORAGE_BUCKETS.chat]) {
    for (const key of await listStorageKeys(bucket, userId)) addJob(bucket, key);
  }
  for (const [bucket, keys] of referencedDeletionObjects(snapshot)) {
    for (const key of keys) addJob(bucket, key);
  }
  const archived = await copyObjectsOrRollback({
    jobs,
    download: async (bucket, key) => supabase.storage.from(bucket).download(key),
    upload: async (destKey, data) => {
      const { error } = await supabase.storage.from('deletion-archive').upload(destKey, data, {
        upsert: true,
        contentType: data.type || 'application/octet-stream',
      });
      return error;
    },
    removeUploaded: (destKeys) => rollbackUnlinkedAttempt(archiveId, destKeys),
    verify: async (destKey) => supabase.storage.from('deletion-archive').download(destKey),
    destKey: (bucket, key) => `${archiveId}/${bucket}/${key}`,
  });
  if (
    archived.copied + archived.sourceMissingCount !== jobs.length
    || archived.destKeys.length !== archived.copied
    || archived.sourceMissingCount !== archived.sourceMissing.length
  ) {
    await rollbackUnlinkedAttempt(archiveId, archived.destKeys);
    throw new ArchiveCopyFatalError('incomplete');
  }
  return archived;
};

const referencedDeletionObjects = (snapshot: Awaited<ReturnType<typeof collectDeletionSnapshot>>) => {
  const refs = new Map<string, Set<string>>();
  const add = (bucket: string, value?: unknown) => {
    if (typeof value !== 'string' || !value) return;
    const key = value.includes('/') && !/^https?:/i.test(value)
      ? value.replace(new RegExp(`^${bucket}/`), '')
      : objectPathFromPublicUrl(bucket, value);
    if (!key) return;
    if (!refs.has(bucket)) refs.set(bucket, new Set());
    refs.get(bucket)!.add(key);
  };
  snapshot.files.forEach((file: any) => {
    add(STORAGE_BUCKETS.files, file.storage_path || file.url);
    add(STORAGE_BUCKETS.files, file.thumbnail_storage_path);
  });
  snapshot.projects.forEach((project: any) => add(STORAGE_BUCKETS.files, project.cover_url));
  snapshot.messages.forEach((message: any) => add(STORAGE_BUCKETS.chat, message.attachment_url));
  snapshot.questionnaires.forEach((questionnaire: any) => {
    add(STORAGE_BUCKETS.files, questionnaire.designer_file_url);
    add(STORAGE_BUCKETS.files, questionnaire.client_file_url);
  });
  return refs;
};

const collectDeletionSnapshot = async (req: DeletionRequest) => {
  const targetUserId = req.user_id;
  const projectFilter = req.request_kind === 'designer_project' && req.target_project_id
    ? req.target_project_id
    : null;

  const { data: profile } = await supabase.from('profiles').select('*').eq('id', targetUserId).maybeSingle();

  let projectsQuery = supabase
    .from('projects')
    .select('id, name, status, address, area, description, cover_url, client_id, designer_id, client_email, created_at')
    .or(`client_id.eq.${targetUserId},designer_id.eq.${targetUserId}`);
  if (projectFilter) projectsQuery = supabase.from('projects').select('id, name, status, address, area, description, cover_url, client_id, designer_id, client_email, created_at').eq('id', projectFilter);

  const { data: projects } = await projectsQuery;
  const projectIds = (projects || []).map((p) => p.id);

  const { data: files } = projectIds.length
    ? await supabase.from('files').select('id, project_id, name, url, type, tab_id, storage_path, thumbnail_storage_path, upload_date, status, client_comment').in('project_id', projectIds)
    : { data: [] as any[] };

  const { data: messages } = projectIds.length
    ? await supabase.from('messages').select('id, project_id, sender_id, text, attachment_url, created_at').in('project_id', projectIds)
    : { data: [] as any[] };

  const { data: questionnaires } = projectIds.length
    ? await supabase.from('project_questionnaires').select('*').in('project_id', projectIds)
    : { data: [] as any[] };

  return {
    kind: req.request_kind || 'self',
    reason: req.reason,
    profile: profile || null,
    projects: projects || [],
    files: files || [],
    messages: (messages || []).map((m) => ({
      ...m,
      text: m.text,
    })),
    questionnaires: questionnaires || [],
    archivedAt: new Date().toISOString(),
  };
};

export const archiveAndExecuteDeletion = async (
  req: DeletionRequest,
  hooks?: {
    beforeDelete?: () => void | Promise<void>;
    performedBy?: Pick<User, 'id' | 'name'>;
  }
): Promise<DeletionArchive> => {
  if (req.request_kind === 'designer_project') {
    throw new Error('project_deletion_use_edge');
  }
  const operationKey = `request:${req.id}`;
  const { data: existingRows, error: existingError } = await supabase
    .from('deletion_archives')
    .select('*')
    .eq('operation_key', operationKey)
    .order('created_at', { ascending: true });
  if (existingError) throw new Error(existingError.message || 'Не удалось прочитать архив');
  const resume = chooseDeletionArchiveResume(existingRows || []);
  let data = resume.action === 'create'
    ? null
    : (existingRows || []).find((row) => row.id === resume.id) || null;
  let archiveId = resume.action === 'create' ? undefined : resume.id;
  let resultStatus: DeletionArchive['status'] = data?.status === 'FAILED' ? 'FAILED' : 'COMPLETED';

  const approveRequest = async () => {
    try {
      await updateDeletionRequestStatus(req.id, 'approved');
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Запрос уже обработан') throw error;
    }
  };

  if (resume.action === 'idempotent') {
    await approveRequest();
  } else if (resume.action === 'keep') {
    await hooks?.beforeDelete?.();
    await deleteUser(req.user_id);
    await approveRequest();
    resultStatus = 'FAILED';
  } else {
    if (!archiveId) {
      const snapshot = await collectDeletionSnapshot(req);
      const userId = req.user_id;
      archiveId = await archiveIdForOperation(operationKey);
      const archivedCopy = await copyUserStorageToArchive(archiveId, userId, snapshot);
      const storageCopied = archivedCopy.copied;

      const entityType = snapshot.profile?.role === UserRole.DESIGNER || req.user?.role === UserRole.DESIGNER ? 'DESIGNER' : 'CLIENT';
      const entityId = userId;
      const displayName = snapshot.profile?.name || req.user?.name || entityId || 'Удалённая запись';
      const payload = {
        ...snapshot,
        storageCopied,
        archiveId,
        source_missing: archivedCopy.sourceMissing,
        source_missing_count: archivedCopy.sourceMissingCount,
      };
      const inserted = await supabase
        .from('deletion_archives')
        .insert({
          id: archiveId,
          request_id: req.id,
          kind: req.request_kind || 'self',
          target_user_id: userId,
          target_project_id: req.target_project_id || null,
          entity_type: entityType,
          entity_id: entityId,
          display_name: displayName,
          performed_by: hooks?.performedBy?.id || null,
          performed_by_name: hooks?.performedBy?.name || null,
          reason: req.reason || null,
          status: 'ARCHIVED',
          operation_key: operationKey,
          snapshot: payload,
        })
        .select()
        .single();
      if (inserted.error || !inserted.data) {
        await rollbackIfUnowned(archiveId, archivedCopy.destKeys, inserted.error || {});
      }
      data = inserted.data;
    }

    await hooks?.beforeDelete?.();
    await deleteUser(req.user_id);
    const { error: statusError } = await supabase.from('deletion_archives').update({ status: 'COMPLETED' }).eq('id', archiveId);
    if (statusError) throw statusError;
    await approveRequest();
    resultStatus = 'COMPLETED';
  }

  if (!data?.id || !archiveId) throw new Error('Не удалось сохранить архив');
  const storedType = data.entity_type === 'DESIGNER' || data.entity_type === 'CLIENT' || data.entity_type === 'PROJECT'
    ? data.entity_type
    : (req.user?.role === UserRole.DESIGNER ? 'DESIGNER' : 'CLIENT');
  const entityId = data.entity_id || req.user_id;
  const displayName = data.display_name || req.user?.name || entityId || 'Удалённая запись';

  return {
    id: data.id,
    requestId: data.request_id,
    kind: data.kind,
    targetUserId: data.target_user_id,
    targetProjectId: data.target_project_id,
    entityType: storedType,
    entityId,
    displayName,
    performedBy: hooks?.performedBy?.id || data.performed_by || null,
    performedByName: hooks?.performedBy?.name || data.performed_by_name || null,
    reason: req.reason || data.reason || null,
    status: resultStatus,
    snapshot: data.snapshot,
    createdAt: data.created_at,
  };
};

export const archiveAndExecuteAdminDeletion = async (params: {
  entityType: 'PROJECT' | 'CLIENT' | 'DESIGNER';
  entityId: string;
  displayName: string;
  performedBy: Pick<User, 'id' | 'name'>;
  targetUserId?: string | null;
  targetProjectId?: string | null;
  reason?: string;
}): Promise<DeletionArchive> => {
  if (params.entityType === 'PROJECT') {
    throw new Error('project_deletion_use_edge');
  }
  const operationKey = `admin:${params.entityType}:${params.entityId}`;
  const { data: existingRows, error: existingError } = await supabase
    .from('deletion_archives')
    .select('*')
    .eq('operation_key', operationKey)
    .order('created_at', { ascending: true });
  if (existingError) throw new Error('Не удалось прочитать архив');
  const resume = chooseDeletionArchiveResume(existingRows || []);
  const existing = resume.action === 'create'
    ? null
    : (existingRows || []).find((row) => row.id === resume.id) || null;
  const toArchive = (row: NonNullable<typeof existing>, status: DeletionArchive['status']): DeletionArchive => ({
    id: row.id,
    requestId: row.request_id,
    kind: row.kind,
    targetUserId: row.target_user_id,
    targetProjectId: row.target_project_id,
    entityType: params.entityType,
    entityId: params.entityId,
    displayName: params.displayName,
    performedBy: params.performedBy.id,
    performedByName: params.performedBy.name,
    reason: row.reason || params.reason || 'Прямое удаление администратором',
    status,
    snapshot: row.snapshot || {},
    createdAt: row.created_at,
  });
  if (existing && resume.action === 'idempotent') return toArchive(existing, 'COMPLETED');
  if (existing && resume.action === 'keep') {
    await deleteUser(params.entityId);
    return toArchive(existing, 'FAILED');
  }
  if (existing && resume.action === 'complete') {
    await deleteUser(params.entityId);
    const { error: statusError } = await supabase.from('deletion_archives').update({ status: 'COMPLETED' }).eq('id', existing.id);
    if (statusError) throw statusError;
    return toArchive(existing, 'COMPLETED');
  }

  const req: DeletionRequest = {
    id: crypto.randomUUID(),
    user_id: params.targetUserId || params.entityId,
    reason: params.reason || 'Прямое удаление администратором',
    status: 'approved',
    created_at: new Date().toISOString(),
    request_kind: 'self',
    target_project_id: params.targetProjectId || null,
  };
  const snapshot = await collectDeletionSnapshot(req);
  const archiveId = await archiveIdForOperation(operationKey);
  const archivedCopy = await copyUserStorageToArchive(archiveId, req.user_id, snapshot);
  const payload = {
    ...snapshot,
    storageCopied: archivedCopy.copied,
    archiveId,
    source_missing: archivedCopy.sourceMissing,
    source_missing_count: archivedCopy.sourceMissingCount,
  };
  const { data, error } = await supabase.from('deletion_archives').insert({
    id: archiveId,
    request_id: null,
    kind: `admin_${params.entityType.toLowerCase()}`,
    target_user_id: params.targetUserId || params.entityId,
    target_project_id: params.targetProjectId || null,
    entity_type: params.entityType,
    entity_id: params.entityId,
    display_name: params.displayName,
    performed_by: params.performedBy.id,
    performed_by_name: params.performedBy.name,
    reason: req.reason,
    status: 'ARCHIVED',
    operation_key: operationKey,
    snapshot: payload,
  }).select().single();
  if (error || !data) await rollbackIfUnowned(archiveId, archivedCopy.destKeys, error || {});

  await deleteUser(params.entityId);
  const { error: statusError } = await supabase.from('deletion_archives').update({ status: 'COMPLETED' }).eq('id', archiveId);
  if (statusError) throw statusError;

  return toArchive(data, 'COMPLETED');
};

export const fetchDeletionArchives = async (): Promise<DeletionArchive[]> => {
  const { data, error } = await supabase
    .from('deletion_archives')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    console.error('fetchDeletionArchives', error);
    return [];
  }
  return (data || []).map((row) => ({
    id: row.id,
    requestId: row.request_id,
    kind: row.kind,
    targetUserId: row.target_user_id,
    targetProjectId: row.target_project_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    displayName: row.display_name,
    performedBy: row.performed_by,
    performedByName: row.performed_by_name,
    reason: row.reason,
    status: row.status,
    snapshot: row.snapshot || {},
    createdAt: row.created_at,
  }));
};

const ownerIdByProject = new Map<string, Promise<string>>();

const getCachedProjectOwnerId = (projectId: string): Promise<string> => {
  const existing = ownerIdByProject.get(projectId);
  if (existing) return existing;
  const pending = fetchProjectStorageOwnerId(projectId).catch((err) => {
    ownerIdByProject.delete(projectId);
    throw err;
  });
  ownerIdByProject.set(projectId, pending);
  return pending;
};

export const uploadProjectFile = async (
  projectId: string,
  file: File,
  tabId: TabId,
  uploader: { id: string; role?: string; email?: string },
  room?: string,
  onByteProgress?: (loaded: number, total: number) => void,
  filePurpose: 'DOCUMENT' | 'PRODUCT_PHOTO' = 'DOCUMENT'
) => {
  try {
    const ownerId = await getCachedProjectOwnerId(projectId);
    if (isProbablyVideo(file) && tabId !== TabId.OTHER) {
      throw new Error('Видео загружается только в «Прочие файлы»');
    }
    const ready = isProbablyImage(file)
      ? await prepareVizImage(file)
      : file;
    const path = projectTabObjectPath(ownerId, projectId, tabId, ready.name);
    const publicUrl = getPublicUrl(STORAGE_BUCKETS.files, path);

    let fileType: ProjectFile['type'] = 'other';
    if (ready.type.startsWith('image/') || isProbablyImage(ready)) fileType = 'image';
    else if (isProbablyVideo(ready) || isProbablyVideo(file)) fileType = 'video';
    else if (ready.type === 'application/pdf' || file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) fileType = 'pdf';
    else if (
      isOfficeFileName(file.name) ||
      /word|spreadsheet|excel|officedocument|msword/i.test(`${ready.type} ${file.type}`)
    ) fileType = 'doc';

    const objectCacheControl = '31536000';
    let thumbnailPath: string | null = null;
    let thumbnailFile: File | null = null;
    if (fileType === 'image' && isRasterThumbSource(ready)) {
      try {
        const thumb = await createImageThumbnail(ready);
        if (thumb) {
          thumbnailPath = projectTabThumbObjectPath(path, thumb.ext);
          thumbnailFile = new File([thumb.blob], `thumb.${thumb.ext}`, { type: thumb.mime });
        }
      } catch (thumbErr) {
        safeConsoleError('Thumbnail generation failed', thumbErr);
      }
    }

    let fileRecord: any = null;
    try {
      const timeoutMs = ready.size > 40_000_000 ? 300_000 : ready.size > 15_000_000 ? 180_000 : FILE_UPLOAD_TIMEOUT_MS;
      await withTimeout(
        uploadObject(STORAGE_BUCKETS.files, path, ready, {
          contentType: ready.type || file.type || 'application/octet-stream',
          cacheControl: objectCacheControl,
          timeoutMs,
          onProgress: onByteProgress,
        }),
        timeoutMs + 90000,
        `Загрузка «${file.name}» заняла слишком много времени`
      );
      if (thumbnailFile && thumbnailPath) {
        await uploadObject(STORAGE_BUCKETS.files, thumbnailPath, thumbnailFile, {
          contentType: thumbnailFile.type,
          cacheControl: objectCacheControl,
        });
      }
      const { data: inserted, error: dbError } = await supabase
        .from('files')
        .insert({
          project_id: projectId,
          name: file.name,
          file_purpose: filePurpose,
          url: publicUrl,
          type: fileType,
          tab_id: tabId,
          room: room,
          uploader_id: uploader.id,
          approval_status: 'pending',
          status: 'PENDING',
          version: 1,
          size: ready.size,
          storage_provider: 'supabase',
          storage_path: path,
          thumbnail_storage_path: thumbnailPath,
        })
        .select()
        .single();
      if (dbError || !inserted) throw dbError || new Error('Не удалось сохранить файл');
      fileRecord = inserted;
      await reportFileHash(fileRecord.id, ready, file.name);
      const { data: refreshed } = await supabase
        .from('files')
        .select('*')
        .eq('id', fileRecord.id)
        .maybeSingle();
      let versions: FileVersionRow[] = [];
      if (refreshed?.current_version_id) {
        const { data: versionRows } = await supabase
          .from('file_versions')
          .select('*')
          .eq('file_id', fileRecord.id)
          .order('sequence_no', { ascending: true });
        versions = (versionRows || []) as FileVersionRow[];
      }
      void logFileUploadActivity(projectId, uploader.id, fileRecord.id, file.name, tabId);
      return mapDbFileToApp({ ...(refreshed || fileRecord), versions });
    } catch (uploadError) {
      let metadataRemoved = !fileRecord?.id;
      if (fileRecord?.id) {
        const { error: rollbackError } = await supabase.from('files').delete().eq('id', fileRecord.id);
        metadataRemoved = !rollbackError;
        if (rollbackError) safeConsoleError('Rejected file metadata rollback failed', rollbackError);
      }
      if (metadataRemoved) {
        try { await deleteObject(path); } catch { safeConsoleError('Rejected file cleanup failed', null); }
        if (thumbnailPath) {
          try { await deleteObject(thumbnailPath); } catch { safeConsoleError('Rejected thumbnail cleanup failed', null); }
        }
      }
      throw uploadError;
    }

  } catch (err) {
    console.error('Upload Failed:', err);
    throw err;
  }
};

export const deleteFile = async (fileId: string) => {
  // 1. Get file info to know where it is stored
  const { data: fileRecord, error: fetchError } = await supabase
    .from('files')
    .select('storage_path, thumbnail_storage_path, url')
    .eq('id', fileId)
    .single();

  if (fetchError) throw fetchError;

  if (fileRecord) {
    if (fileRecord.storage_path) {
      await deleteObject(fileRecord.storage_path);
    } else if (fileRecord.url) {
      try {
        const path = objectPathFromPublicUrl(STORAGE_BUCKETS.files, fileRecord.url);
        if (path) {
          await supabase.storage.from(STORAGE_BUCKETS.files).remove([path]);
        }
      } catch (e) {
        console.warn("Legacy delete error", e);
      }
    }
    if (fileRecord.thumbnail_storage_path) {
      try {
        await deleteObject(fileRecord.thumbnail_storage_path);
      } catch {
        /* missing thumbnail must not block file deletion */
      }
    }
  }

  // 3. Delete metadata from 'files' table
  const { error } = await supabase.from('files').delete().eq('id', fileId);
  if (error) throw error;
};

// Fix: Missing interface definition for SubscriptionCallbackPayload
export interface SubscriptionCallbackPayload {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new?: ChatMessage | any;
  old?: { id?: string } | any;
}

export const applyChatRealtime = (
  prev: ChatMessage[],
  payload: SubscriptionCallbackPayload
): ChatMessage[] => {
  if (payload.eventType === 'DELETE') {
    const id = payload.old?.id;
    return id ? prev.filter((m) => m.id !== id) : prev;
  }
  const msg = payload.new as ChatMessage | undefined;
  if (!msg?.id) return prev;
  const idx = prev.findIndex((m) => m.id === msg.id);
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = { ...prev[idx], ...msg, sender: msg.sender || prev[idx].sender };
    return next;
  }
  if (payload.eventType === 'INSERT') return [...prev, msg];
  return prev;
};

export const subscribeToMessages = (projectId: string, callback: (payload: SubscriptionCallbackPayload) => void) => {
  return supabase
    .channel(`public:messages:project:${projectId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'messages', filter: `project_id=eq.${projectId}` },
      async (payload) => {
        if (payload.eventType === 'INSERT') {
          const { data } = await supabase
            .from('messages')
            .select('*, sender:profiles!sender_id(name, role, email, avatar_url)')
            .eq('id', payload.new.id)
            .single();
          callback({ eventType: 'INSERT', new: mapDbMessageToApp(data || payload.new) });
        }
        else if (payload.eventType === 'UPDATE') {
          callback({ eventType: 'UPDATE', new: mapDbMessageToApp(payload.new) });
        }
        else if (payload.eventType === 'DELETE') {
          callback({ eventType: 'DELETE', old: payload.old });
        }
      }
    )
    .subscribe();
};

// --- CHAT ATTACHMENTS (Supabase Storage) ---
export const uploadChatAttachment = async (
  fileToUpload: File,
  ctx: { userId: string; projectId: string }
): Promise<string | null> => {
  try {
    if (ctx.projectId.startsWith('support-') && ctx.userId.startsWith('guest:')) {
      return await uploadGuestSupportAttachment(fileToUpload);
    }
    const { bucket, path } = chatObjectPath(ctx.userId, ctx.projectId, fileToUpload.name);
    return await uploadObject(bucket, path, fileToUpload, { upsert: false });
  } catch (e) {
    console.error("Upload Chat Attachment Failed:", e);
    return null;
  }
};

export const fetchSupportMessages = async (id: string, type: 'user' | 'guest', strict = false): Promise<ChatMessage[]> => {
  if (type === 'guest') {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      const data = await listGuestSupportMessages();
      return data.map(mapSupportMsgToChatMsg);
    }
  }
  const column = type === 'user' ? 'user_id' : 'guest_id';
  const { data, error } = await supabase
    .from('support_messages')
    .select('*')
    .eq(column, id)
    .order('created_at', { ascending: true });

  if (error) return [];
  return data.map(mapSupportMsgToChatMsg);
};

// Updated sendSupportMessage to include attachmentUrl
export const sendSupportMessage = async (
  userId: string | null,
  guestId: string | null,
  text: string,
  senderType: 'user' | 'admin',
  attachmentUrl?: string | null
) => {
  const clipped = clipChatText(text);
  if (guestId && !userId && senderType === 'user') {
    return mapSupportMsgToChatMsg(await sendGuestSupportMessage(clipped, attachmentUrl));
  }
  const { data, error } = await supabase
    .from('support_messages')
    .insert({
      user_id: userId || null,
      guest_id: guestId || null,
      payload: clipped,
      attachment_url: attachmentUrl,
      sender_type: senderType
    })
    .select()
    .single();

  if (error) {
    if (attachmentUrl) {
      await removeStorageByUrl(STORAGE_BUCKETS.chat, attachmentUrl);
    }
    throw error;
  }
  requestChatModerationTelegramNotify(data.id);
  return mapSupportMsgToChatMsg(data);
};

export const updateSupportMessageText = async (messageId: string, text: string) => {
  const clipped = clipChatText(text);
  const { data, error } = await supabase
    .from('support_messages')
    .update({ payload: clipped })
    .eq('id', messageId)
    .select()
    .single();
  if (error) throw error;
  requestChatModerationTelegramNotify(data.id);
  return mapSupportMsgToChatMsg(data);
};

export const deleteSupportMessage = async (messageId: string) => {
  const { error } = await supabase.from('support_messages').delete().eq('id', messageId);
  if (error) throw error;
};

export const deleteSupportThread = async (userId: string | null, guestId: string | null) => {
  let query = supabase.from('support_messages').delete();
  if (userId) query = query.eq('user_id', userId);
  else if (guestId) query = query.eq('guest_id', guestId);
  else return;
  const { error } = await query;
  if (error) throw error;
};

export const subscribeToSupportMessages = (id: string, type: 'user' | 'guest', callback: (payload: SubscriptionCallbackPayload) => void) => {
  const filter = type === 'user' ? `user_id=eq.${id}` : `guest_id=eq.${id}`;
  const channelName = `support_chat_${type}_${id}`;

  return supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'support_messages',
        filter: filter
      },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          callback({ eventType: 'DELETE', old: payload.old });
          return;
        }
        callback({
          eventType: payload.eventType as 'INSERT' | 'UPDATE',
          new: mapSupportMsgToChatMsg(payload.new),
        });
      }
    )
    .subscribe();
};

// ===========================================
// Questionnaire (Анкета) CRUD
// ===========================================

interface QuestionnaireRow {
  id: string; project_id: string; mode: Questionnaire['mode'];
  designer_file_url?: string | null; client_response_url?: string | null;
  answers?: Questionnaire['answers']; current_step?: number; is_completed?: boolean;
  created_at: string; updated_at: string; revision?: number; restart_generation?: number;
}
const questionnaireFromRow = (data: QuestionnaireRow): Questionnaire => ({
  id: data.id, projectId: data.project_id, mode: data.mode,
  designerFileUrl: data.designer_file_url || undefined, clientResponseUrl: data.client_response_url || undefined,
  answers: data.answers || {}, currentStep: data.current_step || 0, isCompleted: data.is_completed || false,
  createdAt: data.created_at, updatedAt: data.updated_at, revision: data.revision || 0, restartGeneration: data.restart_generation || 0,
});
const questionnaireWriteError = (error: { message?: string }): Error => {
  const message = error.message || '';
  if (message.includes('questionnaire_version_conflict')) return new Error('Бриф изменён в другой вкладке или перезапущен. Обновите страницу перед продолжением.');
  if (message.includes('questionnaire_request_expired')) return new Error('Запрос истёк или отменён. Создайте новый запрос на перезапуск.');
  if (message.includes('questionnaire_confirmation_required')) return new Error('Введите ПЕРЕЗАПУСТИТЬ для подтверждения.');
  if (message.includes('questionnaire_restart_required')) return new Error('Бриф уже существует или завершён. Перезапуск возможен только по запросу и подтверждению дизайнера.');
  return new Error('Действие с брифом не выполнено. Проверьте права доступа и обновите страницу.');
};
export const fetchQuestionnaire = async (projectId: string): Promise<Questionnaire | null> => {
  const { data, error } = await supabase.from('project_questionnaires').select('*').eq('project_id', projectId).maybeSingle();
  if (error) throw new Error('Не удалось загрузить бриф. Проверьте соединение и повторите загрузку.');
  return data ? questionnaireFromRow(data) : null;
};
export const createQuestionnaire = async (projectId: string, mode: 'custom' | 'default'): Promise<Questionnaire> => {
  const { data, error } = await supabase.rpc('questionnaire_create', { p_project_id: projectId, p_mode: mode });
  if (error) throw questionnaireWriteError(error);
  return questionnaireFromRow(data);
};
const saveQuestionnaireRevision = async (q: Questionnaire, answers: Questionnaire['answers'], step: number, complete: boolean): Promise<Questionnaire> => {
  const { data, error } = await supabase.rpc('questionnaire_save_answers', { p_questionnaire_id: q.id, p_answers: answers, p_step: step, p_complete: complete, p_expected_revision: q.revision ?? 0 });
  if (error) {
    if (error.message?.includes('questionnaire_version_conflict')) {
      throw new Error('Бриф изменён в другой вкладке или перезапущен. Скопируйте свои изменения перед обновлением страницы.');
    }
    if (error.message?.includes('questionnaire_restart_required')) throw questionnaireWriteError(error);
    throw new Error('Сохранение не подтверждено. Ответы остались на экране. Проверьте соединение и повторите попытку.');
  }
  return questionnaireFromRow(data);
};
export const updateQuestionnaireAnswers = (q: Questionnaire, answers: Questionnaire['answers'], currentStep: number): Promise<Questionnaire> => saveQuestionnaireRevision(q, answers, currentStep, false);
export const completeQuestionnaire = (q: Questionnaire, answers: Questionnaire['answers']): Promise<Questionnaire> => saveQuestionnaireRevision(q, answers, q.currentStep, true);
export const requestQuestionnaireRestart = async (q: Questionnaire): Promise<{ id: string; expiresAt: string }> => {
  const { data, error } = await supabase.rpc('questionnaire_request_restart', { p_project_id: q.projectId, p_expected_revision: q.revision ?? 0 });
  if (error) throw questionnaireWriteError(error);
  return data;
};
export const confirmQuestionnaireRestart = async (requestId: string, confirmation: string): Promise<Questionnaire> => {
  const { data, error } = await supabase.rpc('questionnaire_confirm_restart', { p_request_id: requestId, p_confirmation: confirmation });
  if (error) throw questionnaireWriteError(error);
  return questionnaireFromRow(data);
};

export const uploadQuestionnaireFile = async (projectId: string, file: File, type: 'designer' | 'client'): Promise<string> => {
  const ownerId = await fetchProjectStorageOwnerId(projectId);
  const filePath = questionnaireObjectPath(ownerId, projectId, type, file.name);
  const publicUrl = await uploadObject(STORAGE_BUCKETS.files, filePath, file, { upsert: false });

  const fieldToUpdate = type === 'designer' ? 'designer_file_url' : 'client_response_url';

  const { error: updateError } = await supabase
    .from('project_questionnaires')
    .update({ [fieldToUpdate]: publicUrl, updated_at: new Date().toISOString() })
    .eq('project_id', projectId);

  if (updateError) throw updateError;

  return publicUrl;
};

export const compressBriefStylePhoto = async (file: File): Promise<File> => {
  try {
    return await withTimeout(
      prepareImageForUpload(file, COVER_MAX_EDGE, 'style.jpg'),
      COMPRESS_TIMEOUT_MS,
      'Не удалось обработать изображение'
    );
  } catch {
    return file;
  }
};

export const uploadBriefStylePhoto = async (projectId: string, file: File, slot: 1 | 2): Promise<string> => {
  const prepared = await compressBriefStylePhoto(file);
  const ownerId = await fetchProjectStorageOwnerId(projectId);
  const filePath = briefStyleRefObjectPath(ownerId, projectId, slot, prepared.name);
  return uploadObject(STORAGE_BUCKETS.files, filePath, prepared, {
    upsert: false,
    contentType: prepared.type || 'image/jpeg',
  });
};

export const deleteStorageByPublicUrl = async (url: string | null | undefined): Promise<void> => {
  if (!url || url.startsWith('data:')) return;
  await removeStorageByUrl(STORAGE_BUCKETS.files, url);
};
