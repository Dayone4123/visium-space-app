import { ContentSkeleton, MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, List, SlidersHorizontal, Image as ImageIcon } from 'lucide-react';
import { browseLibrary, readLibraryProjects, LibraryFilters, LibraryProduct } from '../services/procurementLibrary';
import { loadProcurementPhoto, peekProcurementPhoto } from '../services/procurementPhotoCache';

export function LibraryPhoto({row,account}:{row:LibraryProduct;account:string}) {
 const host=useRef<HTMLDivElement>(null),image=useRef<HTMLImageElement>(null),photo=row.option.photoVersionId;
 const [url,setUrl]=useState<string|null>(null),[failed,setFailed]=useState(false),[loadedSrc,setLoadedSrc]=useState('');
 const loaded=!!url&&loadedSrc===url;
 useLayoutEffect(()=>{if(url&&image.current?.complete&&image.current.naturalWidth>0)setLoadedSrc(url);},[url]);
 useEffect(()=>{
  let active=true;setFailed(false);setLoadedSrc('');setUrl(photo?peekProcurementPhoto(account,row.projectId,photo)?.url||null:null);
  if(!photo||!host.current)return;
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void loadProcurementPhoto(account,row.projectId,photo).then(value=>{if(active){setUrl(value.url);if(!value.url)setFailed(true);}}).catch(()=>{if(active)setFailed(true);});}},{rootMargin:'120px'});
  observer.observe(host.current);return()=>{active=false;observer.disconnect();};
 },[account,row.projectId,photo]);
 return <div ref={host} className="vz-library-photo relative aspect-[4/3] flex items-center justify-center overflow-hidden">{url&&<img ref={image} src={url} alt="" loading="lazy" className={`w-full h-full object-contain ${loaded?'opacity-100':'opacity-0'}`} onLoad={()=>setLoadedSrc(url)} onError={()=>{setUrl(null);setFailed(true);}}/>}{photo&&!failed&&!loaded?<MediaSkeleton className="absolute inset-0" label="Загрузка фото товара"/>:(!photo||failed)&&<ImageIcon size={24} className="text-brand-300"/>}</div>;
}
export function ProductLibraryBrowser({account,context,onChoose,picker=false,compactMobile=false}:{account:string;context?:string;onChoose:(row:LibraryProduct)=>void;picker?:boolean;compactMobile?:boolean}) {
 const [filtersOpen,setFiltersOpen]=useState(false);
 const [outerScroll,setOuterScroll]=useState(false);
 const [query,setQuery]=useState(''),[debounced,setDebounced]=useState(''),[projectId,setProjectId]=useState('');
 const [order,setOrder]=useState('new'),[priced,setPriced]=useState(false),[mode,setMode]=useState<'cards'|'list'>(picker?'list':'cards');
 const [projects,setProjects]=useState<{id:string;name:string}[]>([]),[projectsError,setProjectsError]=useState(false);
 const [rows,setRows]=useState<LibraryProduct[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(false),[hasMore,setHasMore]=useState(true);
 const scroller=useRef<HTMLDivElement>(null),sentinel=useRef<HTMLDivElement>(null),generation=useRef(0),pending=useRef(false),offset=useRef(0);
 // In the mobile cabinet the title and filters share the page's native scroll.
 // Picker dialogs and desktop keep the existing independent scroll root.
 useEffect(()=>{
  if(!compactMobile||picker)return;
  const mobile=window.matchMedia('(max-width:767px)'),reduced=window.matchMedia('(prefers-reduced-motion:reduce)');
  const sync=()=>setOuterScroll(mobile.matches&&!reduced.matches&&!!scroller.current?.closest('[data-app-shell][data-vz-auto-header="cabinet"]'));
  sync();mobile.addEventListener('change',sync);reduced.addEventListener('change',sync);
  return()=>{mobile.removeEventListener('change',sync);reduced.removeEventListener('change',sync);};
 },[compactMobile,picker]);
 const getScrollRoot=useCallback(()=>outerScroll?(scroller.current?.closest<HTMLElement>('.vz-library-page')??scroller.current):scroller.current,[outerScroll]);
 const filters=useMemo<LibraryFilters>(()=>({context,projectId,query:debounced,order,priced}),[context,projectId,debounced,order,priced]);
 useEffect(()=>{const timer=window.setTimeout(()=>setDebounced(query),300);return()=>window.clearTimeout(timer);},[query]);
 useEffect(()=>{let active=true;setProjects([]);setProjectsError(false);void readLibraryProjects(context).then(data=>{if(active)setProjects(data);}).catch(()=>{if(active)setProjectsError(true);});return()=>{active=false;};},[context,account]);
 const loadPage=useCallback(async(value:LibraryFilters,revision:number)=>{
  if(pending.current||revision!==generation.current)return;pending.current=true;setLoading(true);setError(false);
  try{const data=await browseLibrary(value,offset.current);if(revision!==generation.current)return;offset.current+=data.length;setHasMore(data.length===30);setRows(old=>[...new Map([...old,...data].map(row=>[row.versionId+':'+row.option.id,row])).values()]);}
  catch{if(revision===generation.current)setError(true);}
  finally{if(revision===generation.current){pending.current=false;setLoading(false);}}
 },[]);
 useEffect(()=>{const revision=++generation.current;pending.current=false;offset.current=0;setRows([]);setHasMore(true);setError(false);getScrollRoot()?.scrollTo({top:0,behavior:'instant'});void loadPage(filters,revision);return()=>{generation.current++;};},[filters,account,loadPage,getScrollRoot]);
 useEffect(()=>{if(!hasMore||loading||error||!sentinel.current)return;const revision=generation.current;const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))void loadPage(filters,revision);},{root:getScrollRoot(),rootMargin:'160px'});observer.observe(sentinel.current);return()=>observer.disconnect();},[rows.length,hasMore,loading,error,filters,loadPage,getScrollRoot]);
 const field='vz-material-field w-full min-w-0 min-h-[44px] rounded-lg border border-brand-200 bg-white px-3 py-2 text-base';
 return <div className="vz-library flex flex-col flex-1 min-h-0 overflow-hidden">
  <div className="vz-material-panel vz-library-filters shrink-0 space-y-1" data-compact-mobile={compactMobile&&!picker?true:undefined} data-filters-open={filtersOpen}>
   <div className="vz-library-filter-top grid grid-cols-1 sm:grid-cols-2 gap-2">
    <label className="vz-library-extra-filter vz-library-project-filter block min-w-0 text-xs text-brand-500"><span className="sr-only">{picker?'Искать в':'Проект'}</span><select aria-label="Проект библиотеки" className={field} value={projectId} onChange={e=>setProjectId(e.target.value)}><option value="">Все мои проекты</option>{projects.map(p=><option key={p.id} value={p.id}>{context===p.id?'Этот проект — ':''}{p.name}</option>)}</select></label>
    <label className="block min-w-0 text-xs text-brand-500"><span className="sr-only">Поиск</span><input type="search" aria-label="Найти товар в библиотеке" maxLength={200} className={field} placeholder="Название, модель или ссылка" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {compactMobile&&!picker&&<button type="button" className="vz-library-filter-toggle hidden" aria-label="Фильтры товаров" aria-expanded={filtersOpen} title={filtersOpen?'Свернуть фильтры':'Развернуть фильтры'} onClick={()=>setFiltersOpen(v=>!v)}><SlidersHorizontal size={19} aria-hidden="true"/>{(projectId||priced||order!=='new')&&<span className="vz-library-filter-dot" aria-label="Фильтры применены"/>}</button>}
   </div>
   <div className="vz-library-extra-filter flex items-center gap-2 min-w-0"><select aria-label="Сортировка товаров" className={field+' flex-1'} value={order} onChange={e=>setOrder(e.target.value)}><option value="new">Сначала новые</option><option value="name">По названию</option><option value="price">Цена по возрастанию</option><option value="price-desc">Цена по убыванию</option></select><div role="group" aria-label="Вид товаров" className="vz-material-switch flex shrink-0">{(['cards','list'] as const).map(value=><button type="button" key={value} aria-label={value==='cards'?'Карточки':'Список'} aria-pressed={mode===value} className={'vz-material-segment w-11 h-11 flex items-center justify-center '+(mode===value?'bg-brand-100 text-brand-900':'text-brand-500')} onClick={()=>setMode(value)}>{value==='cards'?<LayoutGrid size={18}/>:<List size={18}/>}</button>)}</div></div>
   {!picker&&<label className="vz-library-extra-filter flex items-center gap-2 text-xs min-h-[44px]"><input type="checkbox" checked={priced} onChange={e=>setPriced(e.target.checked)}/>Только с указанной ценой</label>}
   {projectsError&&<p className="text-xs text-red-700" role="alert">Не удалось загрузить список проектов.</p>}
  </div>
  <div ref={scroller} data-modal-scroll tabIndex={0} aria-label="Товары библиотеки" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-3" onScroll={()=>{const el=scroller.current;if(el&&hasMore&&!error&&el.scrollHeight-el.scrollTop-el.clientHeight<180)void loadPage(filters,generation.current);}}>
   <div className={mode==='cards'?'vz-library-grid grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3':'divide-y divide-brand-100'}>{rows.map(row=><button type="button" key={row.versionId+':'+row.option.id} onClick={()=>onChoose(row)} className={mode==='cards'?'vz-library-card vz-material-card min-w-0 text-left flex flex-col items-stretch':'vz-library-list-item w-full min-w-0 py-3 text-left'}>{mode==='cards'&&<LibraryPhoto row={row} account={account}/>}<span className={mode==='cards'?'vz-library-copy':'block'}><span className={'vz-material-name block break-words '+(mode==='cards'?'vz-library-name':'')}>{row.name}{row.option.model!==row.name?' — '+row.option.model:''}</span><span className="vz-material-price block mt-1">{row.option.price===null?'Цена уточняется':row.option.price.toLocaleString('ru-RU')+' ₽'} / {row.unit}</span><span className="vz-material-meta block break-words mt-1">{row.projectName}</span></span></button>)}</div>
   {loading&&<ContentSkeleton kind={mode==='cards'?'products':'rows'} count={rows.length?2:4} className={rows.length?'mt-3':''} label="Загрузка товаров"/>}
   {!loading&&!error&&!rows.length&&<p className="py-3 text-sm text-brand-500">Товары не найдены</p>}
   {error&&<div role="alert" className="py-3 text-sm text-red-700">Не удалось загрузить товары. <button type="button" className="underline min-h-[44px]" onClick={()=>void loadPage(filters,generation.current)}>Повторить</button></div>}
   {!loading&&!error&&!hasMore&&rows.length>0&&<p className="py-3 text-xs text-brand-400">Все найденные товары показаны</p>}
   <div ref={sentinel} className="h-px" aria-hidden="true"/>
  </div>
 </div>;
}
