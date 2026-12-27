import { supabase } from './supabase';
import { ProcurementUnit } from './procurementInputs';
import { Project } from '../types';
import { ROOM_TYPES } from '../data/defaultQuestionnaire';
import { clearProcurementPhotoCache } from './procurementPhotoCache';
import { isSupportedShortLink } from '../supabase/functions/_shared/procurementIdentity';

export interface ProcurementOption {
  id: string;
  model: string;
  characteristics: string;
  price: number | null;
  checkedAt: string | null;
  link: string;
  photoVersionId: string | null;
  itemKey?: string;
  reuseVersionId?: string;
  reuseOptionId?: string;
}
export interface ProcurementSnapshot {
  name: string;
  room: string;
  roomId?: string | null;
  quantity: number;
  unit: ProcurementUnit;
  options: ProcurementOption[];
  priceNeedsReview?: boolean;
}
export interface ProcurementRoom { id: string; name: string; source: 'brief' | 'album'; aliases: string[] }
export const fetchProcurementRooms = async (project: Project, sharedRooms?: unknown): Promise<ProcurementRoom[]> => {
  let raw: unknown = sharedRooms;
  if (sharedRooms === undefined) {
    const { data, error } = await supabase.from('project_questionnaires').select('answers').eq('project_id', project.id).maybeSingle();
    if (error) throw error;
    raw = data?.answers?._selected_rooms;
  }
  const rooms: ProcurementRoom[] = [];
  if (Array.isArray(raw)) for (const r of raw) {
    if (!r || typeof r.id !== 'string' || typeof r.type !== 'string') continue;
    const type = ROOM_TYPES.find(t => t.key === r.type)?.label || r.type;
    const name = r.label ? (r.type === 'other' ? r.label : `${type} — ${r.label}`) : type;
    rooms.push({ id: r.id, name, source: 'brief', aliases: [name, r.label || type, r.label ? `${type} — ${r.label}` : type] });
  }
  const roomNameCounts = new Map<string, number>();
  for (const r of rooms) roomNameCounts.set(r.name, (roomNameCounts.get(r.name) || 0) + 1);
  for (const r of rooms) if ((roomNameCounts.get(r.name) || 0) > 1) r.name += ' · ' + (rooms.indexOf(r) + 1);
  const names = [...new Set([...(project.visualizationRooms || []), ...(project.layoutRooms || []), ...(project.drawingRooms || []), ...project.files.flatMap(f => f.room ? [f.room] : [])])];
  for (const name of names) {
    const matches = rooms.filter(r => r.aliases.some(a => a.trim().toLocaleLowerCase('ru') === name.trim().toLocaleLowerCase('ru')));
    if (matches.length === 1) continue;
    rooms.push({ id: `album:${name}`, name, source: 'album', aliases: [name] });
  }
  return rooms;
};
export const addProcurementProjectRoom = async (projectId: string, type: string, label: string): Promise<string> => {
  const { data, error } = await supabase.rpc('add_project_brief_room', { p_project_id: projectId, p_type: type, p_label: label.trim() });
  if (error) throw error;
  return data;
};
export interface ProcurementVersion {
  id: string;
  file_id: string;
  sequence_no: number;
  review_state: 'DRAFT' | 'SUBMITTED' | 'DECIDED' | 'SUPERSEDED';
  procurement_snapshot: ProcurementSnapshot;
  procurement_option_id: string | null;
  decision_status: string | null;
  decision_comment: string | null;
  decided_at: string | null;
  content_sha256: string | null;
  procurement_calc_option_id: string | null;
  uploaded_at: string;
  procurement_group_keys?: Record<string,string>;
  // Authorized, transient URL resolution metadata; never changes an approval snapshot.
  procurement_resolved_links?: Record<string,string>;
}
const linkResolutions = new Map<string, Promise<Record<string,string>>>();
async function enrichLinks(projectId: string, versions: ProcurementVersion[]) {
  const links = [...new Set(versions.flatMap(v => v.procurement_snapshot.options.map(o => o.link)).filter(isSupportedShortLink))].sort();
  if (!links.length) return versions;
  const { data: session } = await supabase.auth.getSession();
  const key = session.session?.user.id + ':' + projectId + ':' + JSON.stringify(links);
  let request = linkResolutions.get(key);
  if (!request) {
    request = (async () => {
      const resolved: Record<string,string> = {};
      for (let offset = 0; offset < links.length; offset += 12) {
        const { data, error } = await supabase.functions.invoke('procurement-link-identities', { body: { projectId, offset } });
        if (error) break;
        Object.assign(resolved, data?.links || {});
      }
      return resolved;
    })().catch(() => ({}));
    if (linkResolutions.size >= 100) linkResolutions.delete(linkResolutions.keys().next().value!);
    linkResolutions.set(key, request);
  }
  const resolved = await request;
  return versions.map(v => ({...v, procurement_resolved_links: Object.fromEntries(v.procurement_snapshot.options.flatMap(o => resolved[o.link] ? [[o.id,resolved[o.link]]] : []))}));
}
export interface ProcurementReadSnapshot { projectName: string; generatedAt: string; versions: ProcurementVersion[] }
export const readProcurementSnapshot = async(projectId:string):Promise<ProcurementReadSnapshot> => {
  const {data,error}=await supabase.rpc('procurement_read_snapshot',{p_project_id:projectId});
  if(error){if(error.code==='42501')clearProcurementPhotoCache(projectId);throw error;}
  const snapshot = data as ProcurementReadSnapshot;
  return {...snapshot, versions: await enrichLinks(projectId, snapshot.versions)};
};
export const fetchProcurement = async (projectId: string): Promise<ProcurementVersion[]> => {
  return (await readProcurementSnapshot(projectId)).versions;
};
export const linkProcurementIdentity = async(version:string,option:string,sourceVersion:string,sourceOption:string) => {
 const {error}=await supabase.rpc('procurement_link_identity',{p_version_id:version,p_option_id:option,p_source_version_id:sourceVersion,p_source_option_id:sourceOption});
 if(error)throw error;
};
export const selectCalculationOption = async (versionId: string, optionId: string) => {
  const { error } = await supabase.rpc('procurement_calculation_option', { p_version_id: versionId, p_option_id: optionId });
  if (error) throw error;
};
export const copyProcurementRooms = async (versionId: string, destinations: { roomId: string; room: string; quantity: number }[]) => {
  const { error } = await supabase.rpc('procurement_copy_rooms', { p_version_id: versionId, p_destinations: destinations });
  if (error) throw error;
};
export const saveProcurement = async (projectId: string, current: ProcurementVersion | null, snapshot: ProcurementSnapshot): Promise<string> => {
  const { data, error } = await supabase.rpc('procurement_save', {
    p_project_id: projectId, p_file_id: current?.file_id ?? null,
    p_expected_version_id: current?.id ?? null, p_snapshot: snapshot,
  });
  if (error) throw error;
  return data;
};
export const submitProcurement = async (versionId: string) => {
  const { error } = await supabase.rpc('procurement_submit', { p_version_id: versionId });
  if (error) throw error;
  // Delivery is optional and happens only after the server commits publication.
  void supabase.functions.invoke('notify-file-review', { body: { file_version_id: versionId } })
    .then(({error}) => { if (error) console.warn('Procurement review notification failed'); })
    .catch(() => console.warn('Procurement review notification failed'));
};
export const decideProcurement = async (versionId: string, optionId: string | null, replace: boolean, comment: string) => {
  const { data, error } = await supabase.rpc('procurement_decide', {
    p_version_id: versionId, p_option_id: optionId, p_replace: replace, p_comment: comment,
  });
  if (error) throw error;
  void (async () => {
    let fileId = data?.fileId;
    // The idempotent repeated-result path returns no fileId. Read only this authorized version.
    if (!fileId) {
      const { data: version, error: lookupError } = await supabase.from('file_versions').select('file_id').eq('id', versionId).maybeSingle();
      if (lookupError) throw lookupError;
      fileId = version?.file_id;
    }
    if (!fileId) return;
    const {error: notifyError} = await supabase.functions.invoke('notify-file-decision', { body: { file_id: fileId } });
    if (notifyError) throw notifyError;
  })().catch(() => console.warn('Procurement decision notification failed'));
};
