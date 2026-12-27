import { FileLifecycleStatus } from '../types';
import { supabase } from './supabase';

const rpcOrThrow = async (fn: string, args: Record<string, string>) => {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw error;
};

export const handleRequestDeletion = async (fileId: string, _projectId: string) => {
  await rpcOrThrow('request_file_deletion', { p_file_id: fileId });
};

export const handleRejectDeletion = async (fileId: string, _projectId: string) => {
  await rpcOrThrow('reject_file_deletion', { p_file_id: fileId });
};

export const handleApproveDeletion = async (
  fileId: string,
  filePath: string | undefined,
  _projectId: string,
  lifecycle: string,
) => {
  void filePath;
  if (lifecycle !== FileLifecycleStatus.PENDING_DELETION) {
    const denied = new Error('deletion_not_requested');
    (denied as Error & { code: string }).code = 'deletion_not_requested';
    throw denied;
  }
  const { data, error } = await supabase.functions.invoke('approve-file-deletion', {
    body: { fileId },
  });
  if (error || !data?.success) throw error || new Error(data?.error || 'Не удалось удалить файл');
};

export const fetchRequesterNames = async (userIds: string[]): Promise<Record<string, string>> => {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return {};
  const { data, error } = await supabase.from('profiles').select('id, name, email').in('id', ids);
  if (error || !data) return {};
  return Object.fromEntries(data.map((row) => [row.id, row.name || row.email || 'Сотрудник']));
};
