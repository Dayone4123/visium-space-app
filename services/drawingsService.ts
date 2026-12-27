import { supabase } from './supabase';
import { Project } from '../types';
import { fetchProcurementRooms } from './procurementService';

export async function fetchDrawingRooms(project: Project) {
  const { data, error } = await supabase.rpc('read_drawing_project_rooms', { p_project_id: project.id });
  if (error) throw error;
  return fetchProcurementRooms(project, data || []);
}

export const DRAWING_TYPES = [
  ['measurement', 'Обмерный план'],
  ['furniture', 'План расстановки мебели с размерами'], ['walls', 'План монтажа стен'],
  ['structures', 'План монтажа конструкций'], ['floor_heating', 'Схема привязки тёплого пола'],
  ['plumbing', 'Схема привязки сантехнического оборудования'], ['flooring', 'План расположения напольных покрытий'],
  ['ceilings', 'План монтажа потолков'], ['lighting', 'План освещения с размерами'],
  ['lighting_groups', 'План освещения по группам включения'], ['electrical', 'План привязки электрофурнитуры с размерами'],
  ['elevations_register', 'Экспликация к развёрткам стен'], ['elevations', 'Развёртки стен'],
] as const;
export interface DrawingClassification { file_id: string; type_key: string | null; room_ids: string[]; floor_label?: string | null }
export interface DrawingType { id: string; name: string; uses_rooms?: boolean }
export const drawingUsesRooms = (type: string | null, types: DrawingType[]) => type === 'elevations' || types.some(t => t.id === type && t.uses_rooms === true);
export function drawingMatches(name: string, meta: DrawingClassification, filter: {type:string;room:string;floor:string;query:string}, types: DrawingType[]) {
  return (!filter.type || (filter.type === '__none__' ? !meta.type_key : meta.type_key === filter.type))
    && (!drawingUsesRooms(filter.type,types) || !filter.room || meta.room_ids.includes(filter.room))
    && (!filter.floor || meta.floor_label === filter.floor)
    && name.toLocaleLowerCase('ru').includes(filter.query.trim().toLocaleLowerCase('ru'));
}
export async function fetchDrawingOrganization(projectId: string) {
  const [types, classifications] = await Promise.all([
    supabase.from('project_drawing_types').select('id,name,uses_rooms').eq('project_id', projectId).order('name'),
    supabase.from('drawing_classifications').select('file_id,type_key,room_ids,floor_label').eq('project_id', projectId),
  ]);
  if (types.error) throw types.error;
  if (classifications.error) throw classifications.error;
  return { types: (types.data || []) as DrawingType[], classifications: (classifications.data || []) as DrawingClassification[] };
}
export async function addDrawingType(projectId: string, name: string, usesRooms = false): Promise<string> {
  const { data, error } = await supabase.rpc('configure_project_drawing_type', { p_project_id: projectId, p_name: name.trim(), p_uses_rooms: usesRooms });
  if (error) throw error;
  return data;
}
export async function classifyDrawing(fileId: string, typeKey: string | null, roomIds: string[], floorLabel: string | null = null) {
  const { error } = await supabase.rpc('classify_project_drawing_details', { p_file_id: fileId, p_type_key: typeKey, p_room_ids: roomIds, p_floor_label: floorLabel });
  if (error) throw error;
}
