import { ActivityLog, FileStatus, ProjectFile, TabId } from '../types';
import { isAdminActorRole } from './orgPermissions';
import { sanitizeLogDetails } from './logSanitizer';
import { supabase } from './supabase';

const VIEW_DEBOUNCE_MS = 15 * 60 * 1000;
const lastFileViewAt = new Map<string, number>();
const pendingFileViews = new Set<string>();

export const logProjectActivity = async (input: {
  projectId: string;
  userId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}) => {
  try {
    if (!input.projectId || !input.userId) return;
    const { data: actor } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', input.userId)
      .maybeSingle();
    if (isAdminActorRole(actor?.role) || (input.action === 'COMMENT_FILE' && actor?.role === 'CLIENT')) return;
    const { data: project } = await supabase
      .from('projects')
      .select('organization_id')
      .eq('id', input.projectId)
      .maybeSingle();
    if (!project) return;
    const { error } = await supabase.from('activity_logs').insert({
      organization_id: project.organization_id || null,
      project_id: input.projectId,
      user_id: input.userId,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId || null,
      details: sanitizeLogDetails(input.details),
    });
    if (error) console.warn('activity_logs skip', error.message);
  } catch (err) {
    console.warn('activity_logs skip', err);
  }
};

export const logFileUploadActivity = (
  projectId: string,
  userId: string,
  fileId: string,
  fileName: string,
  tabId: TabId
) =>
  logProjectActivity({
    projectId,
    userId,
    action: 'UPLOAD_FILE',
    entityType: 'FILE',
    entityId: fileId,
    details: { name: fileName, tabId },
  });

export const logFileDecisionActivity = async (
  fileId: string,
  status: FileStatus,
  comment?: string
) => {
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) return;
  const { data: file } = await supabase
    .from('files')
    .select('id, name, tab_id, project_id')
    .eq('id', fileId)
    .maybeSingle();
  if (!file?.project_id) return;
  const action =
    status === FileStatus.APPROVED
      ? 'FILE_APPROVED'
      : status === FileStatus.REVISION
        ? 'FILE_REVISION'
        : status === FileStatus.REJECTED
          ? 'FILE_REJECTED'
          : 'UPDATE_STATUS';
  await logProjectActivity({
    projectId: file.project_id,
    userId,
    action,
    entityType: 'FILE',
    entityId: fileId,
    details: {
      name: file.name,
      tabId: file.tab_id,
      ...(comment?.trim() ? { comment: comment.trim() } : {}),
    },
  });
};

export const logFileCommentActivity = async (fileId: string, userId: string, text: string) => {
  const { data: file } = await supabase
    .from('files')
    .select('id, name, tab_id, project_id')
    .eq('id', fileId)
    .maybeSingle();
  if (!file?.project_id) return;
  await logProjectActivity({
    projectId: file.project_id,
    userId,
    action: 'COMMENT_FILE',
    entityType: 'FILE',
    entityId: fileId,
    details: {
      name: file.name,
      tabId: file.tab_id,
      comment: text.trim().slice(0, 240),
    },
  });
};

export const logFileViewActivity = (
  projectId: string,
  userId: string,
  file: Pick<ProjectFile, 'id' | 'displayedVersionId'>
) => {
  if (!projectId || !userId) return;
  const versionId = file.displayedVersionId || null;
  const key = `${userId}:${file.id}:${versionId || 'latest'}`;
  if (pendingFileViews.has(key) || (lastFileViewAt.get(key) || 0) + VIEW_DEBOUNCE_MS > Date.now()) return;
  pendingFileViews.add(key);
  void (async () => {
    try {
      const { error } = await supabase.rpc('record_file_open', {
        p_file_id: file.id, p_file_version_id: versionId,
      });
      if (error) throw error;
      lastFileViewAt.set(key, Date.now());
    } catch {
      // A failed request must not suppress a later genuine opening.
      console.warn('Не удалось записать открытие файла в журнал');
    } finally {
      pendingFileViews.delete(key);
    }
  })();
};

const mapRow = (row: any): ActivityLog => {
  const actorRow = Array.isArray(row.actor) ? row.actor[0] : row.actor;
  const snapshotName = row.details?.server_event_version && typeof row.details?.actorName === 'string' ? row.details.actorName : '';
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    userId: row.user_id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    details: row.details && typeof row.details === 'object' ? row.details : {},
    createdAt: row.created_at,
    actor: actorRow || snapshotName
      ? {
          id: actorRow?.id || row.user_id || row.details?.actorId,
          name: snapshotName || actorRow?.name || 'Участник',
          avatarUrl: actorRow?.avatar_url,
        }
      : undefined,
  };
};

const isAdminLogRow = (row: any) => {
  const actorRow = Array.isArray(row.actor) ? row.actor[0] : row.actor;
  return isAdminActorRole(actorRow?.role);
};

export const fetchProjectActivityLogs = async (projectId: string, before?: ActivityLog): Promise<ActivityLog[]> => {
  const cursor = before ? `created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})` : 'id.not.is.null';
  const withActor = await supabase
    .from('activity_logs')
    .select('id, organization_id, project_id, user_id, action, entity_type, entity_id, details, created_at, actor:profiles!user_id(id, name, avatar_url, role)')
    .eq('project_id', projectId)
    .or(cursor).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1000);

  if (!withActor.error) {
    return (withActor.data || []).filter((row) => !isAdminLogRow(row)).map(mapRow);
  }

  const { data, error } = await supabase
    .from('activity_logs')
    .select('id, organization_id, project_id, user_id, action, entity_type, entity_id, details, created_at')
    .eq('project_id', projectId)
    .or(cursor).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1000);
  if (error) throw error;

  const rows = data || [];
  const ids = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
  let names: Record<string, { name: string; avatar_url?: string; role?: string }> = {};
  if (ids.length > 0) {
    const { data: profiles } = await supabase.from('profiles').select('id, name, avatar_url, role').in('id', ids);
    names = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
  }
  return rows
    .filter((row) => !isAdminActorRole(row.user_id ? names[row.user_id]?.role : null))
    .map((row) => mapRow({
      ...row,
      actor: row.user_id ? names[row.user_id] : null,
    }));
};
