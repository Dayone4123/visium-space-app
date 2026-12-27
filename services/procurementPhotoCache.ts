import { supabase } from './supabase';

type Photo = { url: string; blob: Blob };
const entries = new Map<string, Promise<Photo>>();
const loaded = new Map<string, Photo>();
let epoch = 0;
const listeners = new Set<() => void>();
const keyFor = (account: string, project: string, version: string) => `${account}:${project}:${version}`;
export const peekProcurementPhoto = (account: string, project: string, version: string) => loaded.get(keyFor(account,project,version));
export const subscribePhotoCache = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export function clearProcurementPhotoCache(project?: string) {
  epoch++;
  for (const [key,p] of loaded) if (!project || key.split(':')[1] === project) { URL.revokeObjectURL(p.url); loaded.delete(key); }
  for (const key of entries.keys()) if (!project || key.split(':')[1] === project) entries.delete(key);
  listeners.forEach(fn => fn());
}
export function loadProcurementPhoto(account: string, project: string, version: string): Promise<Photo> {
  const key = keyFor(account,project,version), existing = entries.get(key);
  if (existing) return existing;
  const generation = epoch;
  const promise = (async () => {
    const { data,error } = await supabase.from('file_versions').select('storage_path,files!file_versions_file_id_fkey!inner(project_id)').eq('id',version).eq('files.project_id',project).single();
    if (error || !data?.storage_path) throw new Error('Фото недоступно');
    const signed = await supabase.storage.from('project-files').createSignedUrl(data.storage_path,300);
    if (signed.error || !signed.data?.signedUrl) throw new Error('Фото недоступно');
    const response = await fetch(signed.data.signedUrl, { cache:'no-store' });
    if (!response.ok) throw new Error('Фото недоступно');
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('Формат фото недоступен');
    if (generation !== epoch) throw new Error('Доступ изменился');
    const photo = { blob,url:URL.createObjectURL(blob) }; loaded.set(key,photo); return photo;
  })();
  entries.set(key,promise);
  void promise.catch(() => { if(entries.get(key)===promise)entries.delete(key); });
  return promise;
}
