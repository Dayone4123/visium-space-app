import { supabase } from './supabase';
import { rasterPhotoMime } from '../supabase/functions/_shared/productPhoto';

export async function fetchProcurementLinkPhoto(projectId: string, link: string): Promise<File> {
  const { data, error } = await supabase.functions.invoke('procurement-product-photo', { body: { projectId, link } });
  if (error || !(data instanceof Blob) || !data.size || data.size > 8 * 1024 * 1024) throw new Error('photo_unavailable');
  const mime = rasterPhotoMime(new Uint8Array(await data.slice(0, 16).arrayBuffer()));
  if (!mime) throw new Error('invalid_photo');
  const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp';
  return new File([data], `product-${crypto.randomUUID()}.${ext}`, { type: mime });
}
export async function fetchProcurementLinkProduct(projectId:string,link:string):Promise<{file:File;price:number|null}>{
  const {data,error}=await supabase.functions.invoke('procurement-product-photo',{body:{action:'product',projectId,link}});
  if(error||typeof data?.image!=='string'||data.image.length>12*1024*1024)throw new Error('product_unavailable');
  const bytes=Uint8Array.from(atob(data.image),c=>c.charCodeAt(0));
  const mime=rasterPhotoMime(bytes);
  if(!mime||!bytes.length||bytes.length>8*1024*1024)throw new Error('invalid_photo');
  const ext=mime==='image/jpeg'?'jpg':mime==='image/png'?'png':'webp';
  return {file:new File([bytes],`product-${crypto.randomUUID()}.${ext}`,{type:mime}),price:typeof data.price==='number'&&Number.isFinite(data.price)&&data.price>0&&data.price<=100000000?data.price:null};
}
export async function discardTemporaryProcurementPhoto(projectId: string, fileId: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('procurement-product-photo', { body: { action: 'discard', projectId, fileId } });
  if (error || data?.success !== true) throw new Error('temporary_photo_cleanup_failed');
}

/** Page/form memory only. An existing saved link is not retried just because the form reopened. */
export class AutoPhotoGate {
  private form = 0;
  private revisions = new Map<string, number>();
  private attempted = new Map<string, Set<string>>();
  open(options: { id: string; link: string }[], existing: boolean) {
    this.form++; this.revisions.clear(); this.attempted.clear();
    if (existing) for (const o of options) this.mark(o.id, o.link);
  }
  close() { this.form++; }
  formTicket() { return this.form; }
  invalidate(id: string) { this.revisions.set(id, (this.revisions.get(id) || 0) + 1); }
  mark(id: string, link: string) { const set = this.attempted.get(id) || new Set<string>(); set.add(link.trim()); this.attempted.set(id, set); }
  shouldTry(id: string, link: string) { return !this.attempted.get(id)?.has(link.trim()); }
  ticket(id: string) { return `${this.form}:${id}:${this.revisions.get(id) || 0}`; }
  valid(id: string, ticket: string) { return this.ticket(id) === ticket; }
}
