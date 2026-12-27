import { ProjectFile, User, UserRole, TabId } from '../types';
import { supabase } from './supabase';

type MaterialEvent = 'PDF_PAGE_SHOWN' | 'FILE_DOWNLOAD_REQUESTED' | 'FILE_ACKNOWLEDGED';
const pending = new Set<string>();
const successful = new Map<string, number>();

// Observations are best effort. Explicit acknowledgements always await server success.
export const recordClientMaterialEvent = async (
  user: Pick<User, 'id' | 'role'> | undefined, file: ProjectFile,
  event: MaterialEvent, page?: number, total?: number,
) => {
  if (user?.role !== UserRole.CLIENT || !file.displayedVersionId) return false;
  const key = `${user.id}:${file.displayedVersionId}:${event}:${page || 0}`;
  const debounce = event === 'FILE_DOWNLOAD_REQUESTED' ? 30000 : 15 * 60 * 1000;
  if (event !== 'FILE_ACKNOWLEDGED' && (pending.has(key) || (successful.get(key) || 0) + debounce > Date.now())) return false;
  pending.add(key);
  try {
    const { error } = await supabase.rpc('record_client_material_event', {
      p_file_id: file.id, p_file_version_id: file.displayedVersionId, p_event: event,
      p_page: page ?? null, p_total: total ?? null,
    });
    if (error) throw error;
    successful.set(key, Date.now());
    return true;
  } catch {
    if (event === 'FILE_ACKNOWLEDGED') throw new Error('Не удалось сохранить подтверждение. Попробуйте ещё раз.');
    console.warn('Не удалось записать действие клиента в журнал');
    return false;
  } finally { pending.delete(key); }
};

export const recordClientSectionOpen = (user: User, projectId: string, tab: TabId) => {
  if (user.role !== UserRole.CLIENT || tab === TabId.ACTIVITY_LOG) return;
  const key = `${user.id}:${projectId}:section:${tab}`;
  if (pending.has(key) || (successful.get(key) || 0) + 15 * 60 * 1000 > Date.now()) return;
  pending.add(key);
  void (async () => {
    try {
      const { error } = await supabase.rpc('record_client_section_open', { p_project_id: projectId, p_tab: tab });
      if (error) throw error;
      successful.set(key, Date.now());
    } catch { console.warn('Не удалось записать открытие раздела'); }
    finally { pending.delete(key); }
  })();
};
