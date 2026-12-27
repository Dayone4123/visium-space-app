import { supabase } from './supabase';
import type { ProcurementOption, ProcurementSnapshot } from './procurementService';
export interface LibraryProduct {
  projectId: string; projectName: string; versionId: string; name: string;
  unit: ProcurementSnapshot['unit']; option: ProcurementOption;
  fileId?: string;
}
export interface LibraryFilters {context?: string; projectId: string; query: string; order: string; priced: boolean}
export async function readLibraryProjects(context?:string):Promise<{id:string;name:string}[]> {
  const {data,error}=await supabase.rpc('procurement_library_projects',{p_context:context||null});
  if(error)throw error;return data||[];
}
export async function browseLibrary(filters:LibraryFilters,offset:number):Promise<LibraryProduct[]> {
  const {data,error}=await supabase.rpc('procurement_library_browse',{
    p_context:filters.context||null,p_project_id:filters.projectId||null,p_query:filters.query.trim(),
    p_order:filters.order,p_priced:filters.priced,p_offset:offset,
  });
  if(error)throw error;return data||[];
}
export async function readProcurementLibrary(projectId: string, query: string, all: boolean, offset = 0): Promise<LibraryProduct[]> {
  const { data, error } = await supabase.rpc('procurement_library', {
    p_project_id: projectId, p_query: query.trim(), p_all: all, p_offset: offset,
  });
  if (error) throw error;
  return data || [];
}
