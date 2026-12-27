import { productLinkIdentity } from './procurementIdentity.ts';
const cache=new Map<string,{expires:number;value:string|null}>(),pending=new Map<string,Promise<string|null>>();
export function allowedTarget(value:string) {
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['ozon.ru','www.ozon.ru'].includes(u.hostname);}catch{return false;}
}
// Shared existing Ozon HEAD resolver. Stops at a stable product ID, preserves variant parameters.
export async function resolveProductShortLink(link:string,deps:{fetch:typeof fetch;beforeRequest?:(url:string)=>Promise<void>}={fetch}):Promise<string|null>{
 const hit=cache.get(link);if(hit&&hit.expires>Date.now())return hit.value;
 const running=pending.get(link);if(running)return running;
 const task=(async()=>{let current=link,result:string|null=null;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);
 try{for(let hop=0;hop<=3;hop++){
  if(!allowedTarget(current))break;if(productLinkIdentity(current)){result=current;break;}
  await deps.beforeRequest?.(current);if(controller.signal.aborted)break;
  const response=await deps.fetch(current,{method:'HEAD',redirect:'manual',credentials:'omit',signal:controller.signal});
  const location=response.headers.get('location');await response.body?.cancel();
  if(response.status<300||response.status>399||!location||hop===3)break;
  const next=new URL(location,current),origin=new URL(current);
  for(const [key,value]of origin.searchParams)if(!next.searchParams.has(key))next.searchParams.append(key,value);
  if(!next.hash)next.hash=origin.hash;current=next.href;
 }}catch{/* Unverified remains separate; no anti-bot bypass. */}finally{clearTimeout(timer);}
 if(cache.size>=1000)cache.delete(cache.keys().next().value!);
 cache.set(link,{value:result,expires:Date.now()+(result?86400000:300000)});return result;})();
 pending.set(link,task);try{return await task;}finally{pending.delete(link);}
}
