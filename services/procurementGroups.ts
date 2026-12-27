import type { ProcurementVersion, ProcurementOption } from './procurementService';
import { calculation } from './procurementBudget';
import { productLinkIdentity } from '../supabase/functions/_shared/procurementIdentity';

export interface ProductGroup {
  key: string; model: string; option?: ProcurementOption; rows: ProcurementVersion[];
  quantity: number; approvedQuantity: number; unit: string; known: bigint;
  unknown: number; needsChoice: number; differentPrices: boolean; newest: string;
}
export function productIdentity(v:ProcurementVersion,o:ProcurementOption){
  // The server used this exact anchor for copies of a legacy option without
  // itemKey. Resolve the source to the same anchor; never guess from its name.
  const link = productLinkIdentity(v.procurement_resolved_links?.[o.id] || o.link);
  return link ? 'link:' + link : v.procurement_group_keys?.[o.id]||o.itemKey||`${v.id}:${o.id}`;
}
export function groupUnitPrice(g: ProductGroup): string {
  const prices = g.rows.flatMap(v => { const p = calculation(v).option?.price; return p == null ? [] : [p]; });
  if (!prices.length) return 'Уточняется';
  const min = Math.min(...prices), max = Math.max(...prices);
  const format = (n:number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return (min === max ? format(min) : format(min) + '–' + format(max)) + ' ₽' + (g.unknown ? ' · часть цен уточняется' : '');
}
export function productGroups(rows: ProcurementVersion[]): ProductGroup[] {
  const groups = new Map<string, ProductGroup>();
  for (const v of rows) {
    const s=v.procurement_snapshot,c=calculation(v),o=c.option;
    // Identity is server-issued/explicitly confirmed; matching a name is never enough.
    const identity=o ? productIdentity(v,o) : undefined;
    const normalize=(text:string)=>text.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
    const key=identity ? JSON.stringify([identity,s.unit,normalize(o?.model||''),normalize(o?.characteristics||'')]) : v.file_id;
    let g=groups.get(key);
    if(!g){g={key,model:o?.model||s.name,option:o,rows:[],quantity:0,approvedQuantity:0,unit:s.unit,known:0n,unknown:0,needsChoice:0,differentPrices:false,newest:v.uploaded_at};groups.set(key,g);}
    g.rows.push(v);g.quantity=(Math.round(g.quantity*1000)+Math.round(s.quantity*1000))/1000;
    if(!g.option?.photoVersionId&&o?.photoVersionId)g.option=o;
    if(v.decision_status==='approved')g.approvedQuantity=(Math.round(g.approvedQuantity*1000)+Math.round(s.quantity*1000))/1000;
    if(c.needsChoice)g.needsChoice++;else if(c.cost===null)g.unknown++;else g.known+=c.cost;
    if(v.uploaded_at>g.newest)g.newest=v.uploaded_at;
    g.differentPrices=new Set(g.rows.map(r=>calculation(r).option?.price)).size>1;
  }
  return [...groups.values()];
}
export function sortGroups(groups:ProductGroup[],order:string){
 return [...groups].sort((a,b)=>{
  if(order==='new')return (b.newest||'').localeCompare(a.newest||'');
  if(order==='az'||order==='za')return a.model.localeCompare(b.model,'ru')*(order==='za'?-1:1);
  const unknownA=a.unknown>0||a.needsChoice>0,unknownB=b.unknown>0||b.needsChoice>0;
  if(unknownA!==unknownB)return unknownA?1:-1;
  return (a.known<b.known?-1:a.known>b.known?1:0)*(order==='cost-desc'?-1:1);
 });
}
export function exportRows(versions:ProcurementVersion[],options:{includeDrafts:boolean;approvedOnly:boolean;roomId?:string;roomName?:string}){
 const rows=new Map<string,ProcurementVersion[]>();for(const v of versions)rows.set(v.file_id,[...(rows.get(v.file_id)||[]),v]);
 const result:ProcurementVersion[]=[];
 for(const list of rows.values()){
  list.sort((a,b)=>b.sequence_no-a.sequence_no);
  const v=options.includeDrafts&&!options.approvedOnly?list[0]:list.find(v=>v.review_state!=='DRAFT');
  if(v&&(!options.approvedOnly||v.decision_status==='approved')&&(!options.roomId&&!options.roomName||v.procurement_snapshot.roomId===options.roomId||(!v.procurement_snapshot.roomId&&v.procurement_snapshot.room===options.roomName)))result.push(v);
 }
 return result;
}
