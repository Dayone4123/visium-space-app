import { FileRemark, RequiredAction } from '../types';
import { supabase } from './supabase';
import { uploadObject } from './s3Service';
import { extensionForMime } from './voiceMessage';

const mapRemark = (row: any): FileRemark => ({
  audioPath: row.audio_path,
  audioDurationSeconds: row.audio_duration_seconds,
  transcript: row.transcript,
  transcriptionStatus: row.transcription_status,
  id: row.id,
  fileId: row.file_id,
  fileVersionId: row.file_version_id,
  projectId: row.project_id,
  authorUserId: row.author_user_id,
  authorRole: row.author_role,
  body: row.body,
  status: row.status,
  sourceRemarkId: row.source_remark_id ?? null,
  createdAt: row.created_at,
  lastChangedAt: row.last_changed_at,
});

export const createVoiceFileRemark = async (context: { versionId: string; userId: string; projectId: string; tabId: string }, audio: File, duration: number, requestId: string) => {
  if (audio.size > 10 * 1024 * 1024 || audio.size < 400) throw new Error('invalid_voice_size');
  const ext = extensionForMime(audio.type);
  const path = `${context.userId}/projects/${context.projectId}/${context.tabId}/voice-remarks/${requestId}.${ext}`;
  // A new random path is immutable; a retry can reuse the already verified object.
  const { data: existing, error: readError } = await supabase.from('file_remarks').select('*').eq('voice_request_id', requestId).maybeSingle();
  if (readError) throw readError;
  if (existing) return mapRemark(existing);
  // upload=false conflict is acceptable only after server validation is found.
  try { await uploadObject('project-files', path, audio, { upsert: false }); }
  catch (error) {
    const { data: validation, error: validationError } = await supabase.functions.invoke('validate-storage-object', { body: { bucket: 'project-files', path } });
    if (validationError || !['FORMAT_VERIFIED', 'SCREENED'].includes(validation?.status || '')) throw error;
  }
  const { data, error } = await supabase.rpc('create_voice_file_remark', {
    p_file_version_id: context.versionId, p_audio_path: path, p_duration: Math.max(1, Math.round(duration)), p_request_id: requestId,
  });
  if (error) throw error;
  const created = mapRemark(data);
  void supabase.functions.invoke('notify-file-remark', { body: { remark_id: created.id } });
  return created;
};

export const requestVoiceRemarkTranscription = async (remarkId: string) => {
  const { data, error } = await supabase.rpc('request_voice_remark_transcription', { p_remark_id: remarkId });
  if (error) throw error;
  return mapRemark(data);
};

export const fetchFileRemarks = async (fileId: string): Promise<FileRemark[]> => {
  const { data, error } = await supabase
    .from('file_remarks')
    .select('*')
    .eq('file_id', fileId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).map(mapRemark);
};

export const createFileRemark = async (fileVersionId: string, body: string, sourceRemarkId?: string | null) => {
  const { data, error } = await supabase.rpc('create_file_remark', {
    p_file_version_id: fileVersionId,
    p_body: body.trim(),
    p_source_remark_id: sourceRemarkId ?? null,
  });
  if (error) throw error;
  const created = mapRemark(data);
  void supabase.functions.invoke('notify-file-remark', { body: { remark_id: created.id } });
  return created;
};

export const changeFileRemarkStatus = async (
  remarkId: string,
  status: 'OPEN' | 'DONE',
  resolutionVersionId?: string | null,
) => {
  const requestId = crypto.randomUUID();
  const { data, error } = await supabase.rpc('change_file_remark_status', {
    p_remark_id: remarkId,
    p_status: status,
    p_resolution_version_id: resolutionVersionId ?? null,
    p_note: null,
    p_request_id: requestId,
  });
  if (error) throw error;
  const changed = mapRemark(data);
  void supabase.functions.invoke('notify-file-remark', { body: { remark_id: changed.id } });
  return changed;
};

export const fetchNextRequiredAction = async (projectId?: string | null): Promise<RequiredAction | null> => {
  const { data, error } = await supabase.rpc('get_next_required_action', {
    p_project_id: projectId ?? null,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return null;
  return {
    actionType: row.action_type,
    priority: Number(row.priority),
    projectId: row.project_id,
    tabId: row.tab_id,
    fileId: row.file_id ?? null,
    fileVersionId: row.file_version_id ?? null,
    remarkId: row.remark_id ?? null,
    title: row.title,
    detail: row.detail,
    requiredSince: row.required_since,
  } as RequiredAction;
};

export const fetchRequiredActions = async (projectId?: string | null): Promise<RequiredAction[]> => {
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.rpc('get_required_actions', { p_project_id: projectId ?? null }).range(offset, offset + 499);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 500) break;
  }
  return rows.map((row: Record<string, unknown>) => ({
    actionType: row.action_type as RequiredAction['actionType'],
    priority: Number(row.priority), projectId: String(row.project_id),
    projectName: String(row.project_name || 'Проект'), tabId: row.tab_id as RequiredAction['tabId'],
    fileId: row.file_id as string | null, fileVersionId: row.file_version_id as string | null,
    remarkId: row.remark_id as string | null, title: String(row.title), detail: String(row.detail),
    requiredSince: String(row.required_since),
  }));
};

export const requiredActionKey = (action: RequiredAction) =>
  `${action.projectId}:${action.actionType}:${action.remarkId || action.fileVersionId || action.fileId || 'brief'}`;

export const requiredActionPath = (action: RequiredAction) => {
  const params = new URLSearchParams({ tab: action.tabId });
  if (action.fileId) params.set('material', action.fileId);
  if (action.fileVersionId) params.set('version', action.fileVersionId);
  params.set('focus', action.actionType === 'OPEN_REMARK' ? 'remarks' : action.actionType === 'MATERIAL_REVIEW' ? 'review' : 'questionnaire');
  return `/project/${action.projectId}?${params.toString()}`;
};
