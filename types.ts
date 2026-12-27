
export enum UserRole {
  CLIENT = 'CLIENT',
  DESIGNER = 'DESIGNER',
  ADMIN = 'ADMIN',
}

/** Роль внутри организации. Платформенная роль дашборда — UserRole (ADMIN/DESIGNER/CLIENT). */
export enum OrgRole {
  ORG_DIRECTOR = 'ORG_DIRECTOR',
  LEAD_DESIGNER = 'LEAD_DESIGNER',
  EMPLOYEE = 'EMPLOYEE',
  CLIENT = 'CLIENT',
}

export enum InviteStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  EXPIRED = 'EXPIRED',
}

/** Жизненный цикл файла. Не путать с FileStatus (согласование сдачи заказчиком). */
export enum FileLifecycleStatus {
  ACTIVE = 'ACTIVE',
  PENDING_DELETION = 'PENDING_DELETION',
}

export enum ProjectStatus {
  NEW = 'NEW',
  IN_PROGRESS = 'IN_PROGRESS',
  APPROVAL = 'APPROVAL',
  COMPLETED = 'COMPLETED',
}

export enum FileStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REVISION = 'REVISION',
  REJECTED = 'REJECTED',
}

export enum TabId {
  ABOUT = 'ABOUT',
  MEASUREMENTS = 'MEASUREMENTS',
  CONTRACT = 'CONTRACT',
  QUESTIONNAIRE = 'QUESTIONNAIRE',
  LAYOUTS = 'LAYOUTS',
  DRAWINGS = 'DRAWINGS',
  VISUALIZATIONS = 'VISUALIZATIONS',
  FINAL_PROJECT = 'FINAL_PROJECT',
  OTHER = 'OTHER',
  CONTACT = 'CONTACT',
  PROCUREMENT = 'PROCUREMENT',
  ACTIVITY_LOG = 'ACTIVITY_LOG',
}

export interface User {
  id: string;
  name: string;
  email?: string;
  telegramId?: string; // New field
  telegramChatId?: string; // Chat ID for notifications
  telegramUsername?: string; // Tg Username
  maxUserId?: string;
  maxChatId?: string;
  maxLinkedAt?: string;
  maxNudgeOptOut?: boolean;
  betaNoticeOptOut?: boolean;
  role?: UserRole;
  organizationId?: string | null;
  orgRole?: OrgRole | null;
  permissions?: string[];
  avatarUrl?: string;

  // Extended profile fields
  phone?: string;
  education?: string;
  bio?: string;
  city?: string;

  consentPrivacy?: boolean;
  consentTerms?: boolean;
  consentDataTransfer?: boolean;
  consentMarketing?: boolean;
  consentAt?: string;
  consentIp?: string;
  blockedAt?: string | null;
}

export type FileVersionOrigin = 'UPLOADED' | 'MIGRATED_BASELINE';
export type FileVersionReviewState = 'DRAFT' | 'SUBMITTED' | 'DECIDED' | 'SUPERSEDED';
export type FileValidationStatus = 'PENDING' | 'FORMAT_VERIFIED' | 'SCREENED' | 'REJECTED' | 'LEGACY';

export interface FileContentVersion {
  id: string;
  fileId: string;
  sequenceNo: number;
  origin: FileVersionOrigin;
  name: string;
  url?: string;
  type: ProjectFile['type'];
  storagePath?: string;
  thumbnailStoragePath?: string | null;
  size?: number;
  uploaderId?: string;
  uploadedAt: string;
  contentSha256?: string | null;
  validationStatus: FileValidationStatus;
  reviewState: FileVersionReviewState;
  decisionStatus?: 'approved' | 'edits' | 'rejected' | null;
  decisionComment?: string | null;
  clientVisibleAt?: string | null;
  submittedForReviewAt?: string | null;
  supersededAt?: string | null;
  decidedAt?: string | null;
}

export interface FileRemark {
  audioPath?: string | null;
  audioDurationSeconds?: number | null;
  transcript?: string | null;
  transcriptionStatus?: 'IDLE' | 'PENDING' | 'PROCESSING' | 'DONE' | 'FAILED' | null;
  id: string;
  fileId: string;
  fileVersionId: string;
  projectId: string;
  authorUserId: string;
  authorRole: string;
  body: string;
  status: 'OPEN' | 'DONE';
  sourceRemarkId?: string | null;
  createdAt: string;
  lastChangedAt: string;
}
export interface ProjectFile {
  materialKind?: 'FILE' | 'PROCUREMENT';
  filePurpose?: 'DOCUMENT' | 'PRODUCT_PHOTO';
  id: string;
  projectId: string;
  name: string;
  url: string;
  type: 'image' | 'pdf' | 'doc' | 'video' | 'other';
  tabId: TabId;
  room?: string;
  uploadDate: string;
  uploaderId: string;

  status?: FileStatus;
  statusComment?: string;

  approvalStatus?: 'pending' | 'approved' | 'edits' | 'rejected';
  clientComment?: string;

  version: number;
  size?: number;
  currentVersionId?: string | null;
  reviewVersionId?: string | null;
  displayedVersionId?: string | null;
  versions?: FileContentVersion[];

  storageProvider?: 'supabase';
  storagePath?: string;
  thumbnailStoragePath?: string | null;

  lifecycleStatus?: FileLifecycleStatus;
  deletionRequestedBy?: string | null;
  scanStatus?: 'CLEAN' | 'PENDING' | 'REJECTED';
  scanDetails?: Record<string, unknown>;
}

export interface Project {
  id: string;
  name: string;
  status: ProjectStatus;
  organizationId?: string | null;
  designerId: string;
  designer?: User;
  clientId: string | null;
  client?: User; // Added client object
  clientEmail?: string;
  createdAt?: string;

  address: string;
  area: string;
  description: string;
  coverUrl?: string; // Custom cover image
  version?: number;  // Optimistic locking for updates
  visualizationRooms?: string[];
  layoutRooms?: string[];
  drawingRooms?: string[];
  workflowCompleted?: string[];

  files: ProjectFile[];
}

export interface FileComment {
  imagePaths?: string[];
  id: string;
  fileId: string;
  fileVersionId?: string | null;
  authorId: string;
  body: string;
  createdAt: string;
  author?: {
    name: string;
    role?: UserRole;
    avatarUrl?: string;
  };
}

export interface RequiredAction {
  projectName?: string;
  actionType: 'OPEN_REMARK' | 'MATERIAL_REVIEW' | 'QUESTIONNAIRE';
  priority: number;
  projectId: string;
  tabId: TabId;
  fileId?: string | null;
  fileVersionId?: string | null;
  remarkId?: string | null;
  title: string;
  detail: string;
  requiredSince: string;
}
export interface ChatMessage {
  id: string;
  projectId: string;
  senderId: string;
  text: string;
  attachmentUrl?: string; // URL прикрепленного файла
  timestamp: string;
  isRead: boolean;
  editedAt?: string | null;
  flaggedCategories?: string[];
  sender?: {
    name: string;
    role: UserRole;
    avatarUrl?: string;
  };
}

export interface Organization {
  id: string;
  name: string;
  inn?: string | null;
  legalAddress?: string | null;
  bankDetails?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  deletionRequestedAt?: string | null;
  deletionScheduledAt?: string | null;
  deletionRequestedBy?: string | null;
}

export interface Invite {
  id: string;
  organizationId: string;
  email: string;
  role: OrgRole;
  permissions: string[];
  status: InviteStatus;
  expiresAt: string;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  organizationId?: string | null;
  projectId?: string | null;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details: Record<string, unknown>;
  createdAt: string;
  actor?: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
}

export interface DeletionRequest {
  id: string;
  user_id: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  requester_id?: string | null;
  request_kind?: 'self' | 'designer_client' | 'designer_project';
  target_project_id?: string | null;
  user?: {
    name: string;
    email: string;
    role: UserRole;
    avatar_url?: string;
  };
  requester?: {
    name: string;
    email: string;
    role: UserRole;
  };
}

export interface DeletionArchive {
  id: string;
  requestId: string | null;
  kind: string;
  targetUserId?: string | null;
  targetProjectId?: string | null;
  entityType?: 'PROJECT' | 'CLIENT' | 'DESIGNER' | null;
  entityId?: string | null;
  displayName?: string | null;
  performedBy?: string | null;
  performedByName?: string | null;
  reason?: string | null;
  status?: 'ARCHIVED' | 'COMPLETED' | 'FAILED';
  snapshot: Record<string, unknown>;
  createdAt: string;
}

// === Questionnaire (Анкета) Types ===

export type QuestionnaireMode = 'custom' | 'default';

export interface Questionnaire {
  id: string;
  projectId: string;
  mode: QuestionnaireMode;
  designerFileUrl?: string;
  clientResponseUrl?: string;
  answers: Record<string, any>;
  currentStep: number;
  isCompleted: boolean;
  createdAt: string;
  updatedAt: string;
    revision?: number;
    restartGeneration?: number;
}

export type QuestionType = 'text' | 'textarea' | 'checkbox' | 'radio' | 'select' | 'number' | 'style_cards' | 'metal_chips' | 'moodboard_ratings';

export interface QuestionOption {
  value: string;
  label: string;
  hasInput?: boolean; // "другое" с полем ввода
  inputPlaceholder?: string;
  quantity?: boolean; // Для выбранного предмета можно указать количество
}

export interface Question {
  id: string;
  label: string;
  type: QuestionType;
  placeholder?: string;
  hint?: string; // Подсказка для клиента
  options?: QuestionOption[];
  required?: boolean;
  suffix?: string; // e.g. "м²"
  namedInstances?: boolean; // Связанные именованные экземпляры (например, питомцы)
}

export interface QuestionGroup {
  title: string;
  description?: string;
  hint?: string; // Подсказка для группы
  questions: Question[];
}

export interface QuestionnaireStep {
  id: string;
  title: string;
  icon?: string;
  lead?: string;
  groups: QuestionGroup[];
}
