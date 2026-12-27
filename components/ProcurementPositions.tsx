import { ContentSkeleton, MediaSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Project, ProjectFile, User, UserRole } from '../types';
import { supabase } from '../services/supabase';
import { logFileViewActivity } from '../services/activityLogService';
import { fetchProcurement, saveProcurement, submitProcurement, decideProcurement, ProcurementVersion, ProcurementSnapshot, ProcurementOption, ProcurementRoom, fetchProcurementRooms, addProcurementProjectRoom, selectCalculationOption, copyProcurementRooms, readProcurementSnapshot } from '../services/procurementService';
import { calculation, budgetRows, totals, money as budgetMoney, positionCost, reusedOption, sortPositions } from '../services/procurementBudget';
import { productGroups, productIdentity, groupUnitPrice, sortGroups, exportRows } from '../services/procurementGroups';
import { loadProcurementPhoto, peekProcurementPhoto, subscribePhotoCache } from '../services/procurementPhotoCache';
import { readPresentation, savePresentation, matchesProcurementSearch, ProcurementPresentation } from '../services/procurementPresentation';
import { parseQuantity } from '../services/procurementInputs';
import { canEditProjectTab } from '../services/orgPermissions';
import { TabId } from '../types';
import { ROOM_TYPES } from '../data/defaultQuestionnaire';
import { Modal } from './Modal';
import { uploadProjectFile } from '../services/dataService';
import { AutoPhotoGate, fetchProcurementLinkProduct, discardTemporaryProcurementPhoto } from '../services/procurementAutoPhoto';
import { photoShop } from '../supabase/functions/_shared/productPhoto';
import { ProcurementLibrary } from './ProcurementLibrary';
import type { LibraryProduct } from '../services/procurementLibrary';
import { toast } from 'react-hot-toast';
import { Loader2, Plus, Info, Image as ImageIcon, ChevronDown, History, AlertCircle, Copy, Layers, LayoutGrid, List } from 'lucide-react';

function Hint({ text, label = 'Подробнее' }: { text: string; label?: string }) {
  return <details className="text-xs text-sky-700">
    <summary className="cursor-pointer flex w-fit items-center gap-1.5 min-h-[32px] focus-visible:outline-2 focus-visible:outline-sky-600"><Info size={15} aria-hidden="true" />{label}</summary>
    <p className="pt-1 pb-2 leading-relaxed text-brand-500">{text}</p>
  </details>;
}
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); };

const emptyOption = (): ProcurementOption => ({ id: crypto.randomUUID(), model: '', characteristics: '', price: null, checkedAt: today(), link: '', photoVersionId: null });
const emptyPosition = (): ProcurementSnapshot => ({ name: '', room: '', quantity: 1, unit: 'шт.', options: [emptyOption()] });
const money = (n: number | null) => n === null ? 'Цена уточняется' : `${n.toLocaleString('ru-RU')} ₽`;
const labels: Record<string, string> = { DRAFT: 'Черновик', SUBMITTED: 'Ожидает решения', SUPERSEDED: 'Предложение заменено', approved: 'Согласовано', edits: 'Запрошена замена', rejected: 'Отклонено' };

const PhotoScope=React.createContext({account:'',project:''});
function PositionPhoto({ versionId, compact = false }: { versionId: string | null; compact?: boolean }) {
 const scope=React.useContext(PhotoScope),key=scope.account+':'+scope.project+':'+versionId;
 const cached=versionId?peekProcurementPhoto(scope.account,scope.project,versionId):undefined;
 const [photo,setPhoto]=useState<{key:string;url:string}|null>(cached?{key,url:cached.url}:null),[open,setOpen]=useState(false),[failed,setFailed]=useState(false);
 const url=failed?null:photo?.key===key?photo.url:cached?.url||null;
 useEffect(()=>{let active=true;setOpen(false);setFailed(false);const hit=versionId?peekProcurementPhoto(scope.account,scope.project,versionId):undefined;setPhoto(hit?{key,url:hit.url}:null);
  if(versionId)void loadProcurementPhoto(scope.account,scope.project,versionId).then(p=>{if(active)setPhoto({key,url:p.url});}).catch(()=>{if(active)setFailed(true);});
  const unsub=subscribePhotoCache(()=>{if(active){const p=versionId?peekProcurementPhoto(scope.account,scope.project,versionId):undefined;setPhoto(p?{key,url:p.url}:null);}});return()=>{active=false;unsub();};
 },[scope.account,scope.project,versionId,key]);
  if(!versionId)return null;
  if(compact)return <span className="relative w-12 h-12 shrink-0 flex items-center justify-center bg-brand-50 rounded overflow-hidden">{url?<img src={url} alt="" className="w-full h-full object-contain" onError={()=>setFailed(true)}/>:failed?<ImageIcon size={16}/>:<MediaSkeleton className="absolute inset-0" label="Загрузка фото товара"/>}</span>;
  return <><button type="button" aria-label="Увеличить фото товара" disabled={!url} onClick={()=>setOpen(true)} className="vz-material-photo relative w-24 h-24 sm:w-32 sm:h-32 shrink-0 overflow-hidden flex items-center justify-center focus-visible:outline-2 focus-visible:outline-brand-500">
    {url?<img src={url} alt="Фото товара" className="w-full h-full object-contain" onError={()=>{setPhoto(null);setFailed(true);}}/> : failed?<span className="text-xs text-brand-500 p-2">Фото недоступно</span>:<MediaSkeleton className="absolute inset-0" label="Загрузка фото товара"/>}
    </button><Modal isOpen={open} onClose={()=>setOpen(false)} title="Фото товара" maxWidth="max-w-4xl">{url&&<img src={url} alt="Фото товара крупно" className="w-full max-h-[70dvh] object-contain"/>}</Modal></>;
}
function PhotoField({option,busy,onUpload,onRemove,auto,onRetry}:{option:ProcurementOption;busy:boolean;onUpload:(file:File)=>void;onRemove:()=>void;auto?:'loading'|'error';onRetry:()=>void}) {
 return <div className="space-y-2"><span className="block text-sm">Фото товара</span><div className="flex flex-wrap items-center gap-3">
 {option.photoVersionId&&<PositionPhoto versionId={option.photoVersionId}/>}<div className="min-w-0">
 <label className="inline-flex items-center gap-2 min-h-[44px] px-3 border border-brand-200 rounded-lg text-sm cursor-pointer focus-within:ring-2 focus-within:ring-brand-300"><ImageIcon size={17}/>{busy?'Загрузка и проверка…':option.photoVersionId?'Заменить':'Добавить фото'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)onUpload(file);}}/></label>
 {option.photoVersionId&&<button type="button" disabled={busy} className="block min-h-[44px] text-sm text-brand-500" onClick={onRemove}>Убрать</button>}
 </div></div>{auto==='loading'&&<p role="status" className="inline-flex items-center gap-1.5 text-xs text-brand-500"><Loader2 size={13} className="animate-spin"/>Загружаем фото…</p>}
 {auto==='error'&&<p role="status" className="text-xs text-brand-500">{photoShop(option.link)==='ozon'?'Ozon не позволил загрузить фото автоматически. Добавьте фото вручную':'Не удалось загрузить фото по ссылке. Добавьте вручную'}</p>}
 {!option.photoVersionId&&photoShop(option.link)&&auto!=='loading'&&<button type="button" disabled={busy} className="min-h-[44px] text-xs text-brand-600 underline" onClick={onRetry}>Загрузить из ссылки</button>}
 </div>;
}

export function ProcurementPositions({ project, currentUser, canEdit, onFileAdded, exportRequest = 0, targetFileId = null, targetVersionId = null }: { project: Project; currentUser: User; canEdit: boolean; onFileAdded?: (file:ProjectFile)=>void; exportRequest?:number; targetFileId?:string|null; targetVersionId?:string|null }) {
  const [versions, setVersions] = useState<ProcurementVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [room, setRoom] = useState('');
  const [editing, setEditing] = useState<ProcurementVersion | null>(null);
  const [draft, setDraft] = useState<ProcurementSnapshot | null>(null);
  const draftRef = useRef(draft); draftRef.current = draft;
  const photoGate = useRef(new AutoPhotoGate());
  const temporaryPhotos = useRef(new Map<string, {projectId:string;versionId:string}>());
  const [autoPhotos, setAutoPhotos] = useState<Record<string, 'loading'|'error'>>({});
  const runningPhotos = useRef(new Map<string,string>());
  const cleanupTemporaryPhotos = async (keep = new Set<string>()) => {
    const rows = [...temporaryPhotos.current];
    for (const [fileId, photo] of rows) {
      if (keep.has(photo.versionId)) { temporaryPhotos.current.delete(fileId); continue; }
      try { await discardTemporaryProcurementPhoto(photo.projectId, fileId); temporaryPhotos.current.delete(fileId); }
      catch { console.warn('Temporary product photo cleanup incomplete'); }
    }
  };
  const cancelDraft = () => { photoGate.current.close(); setAutoPhotos({}); setDraft(null); void cleanupTemporaryPhotos(); };
  const invalidateAutoPhoto = (optionId: string) => {
    photoGate.current.invalidate(optionId);
    setAutoPhotos(old => { const next = {...old}; delete next[optionId]; return next; });
  };
  const removePhoto = (option: ProcurementOption) => {
    invalidateAutoPhoto(option.id); photoGate.current.mark(option.id, option.link);
    setDraft(d => d ? {...d, options:d.options.map(o=>o.id===option.id?{...o,photoVersionId:null}:o)} : d);
  };
  const [quantityText, setQuantityText] = useState('1');
  const [quantityTouched, setQuantityTouched] = useState(false);
  const quantityInput = useRef<HTMLInputElement | null>(null);
  const [projectRooms, setProjectRooms] = useState<ProcurementRoom[]>([]);
  const [roomsError, setRoomsError] = useState(false);
  const [addingRoom, setAddingRoom] = useState(false);
  const [choosingRoom, setChoosingRoom] = useState(false);
  const roomSelect = useRef<HTMLSelectElement>(null);
  const advanced = useRef<HTMLDetailsElement>(null);
  const [formError, setFormError] = useState('');
  const [nameText, setNameText] = useState('');
  const [roomLabel, setRoomLabel] = useState('');
  const [history, setHistory] = useState<Record<string, string>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [sort,setSort]=useState('new');
  const [presentation,setPresentation]=useState<ProcurementPresentation>(()=>readPresentation(currentUser.id));
  const [search,setSearch]=useState('');
  const [detailId,setDetailId]=useState<string|null>(null);
  const openedTarget=useRef('');
  useEffect(()=>{
    if (!targetFileId) { openedTarget.current=''; return; }
    if (loading || loadError || loadedScope.current !== `${project.id}:${currentUser.id}`) return;
    const key=project.id+':'+currentUser.id+':'+targetFileId+':'+(targetVersionId||'');
    if (openedTarget.current===key) return;
    const target=versions.find(v=>v.file_id===targetFileId&&(!targetVersionId||v.id===targetVersionId));
    if (!target) {openedTarget.current=key;toast.error('Позиция или предложение недоступны');return;}
    openedTarget.current=key;setDetailId(targetFileId);
    if(targetVersionId)setHistory(p=>({...p,[targetFileId]:targetVersionId}));
  },[loading,loadError,versions,targetFileId,targetVersionId,project.id,currentUser.id]);
  useEffect(()=>{setPresentation(readPresentation(currentUser.id));setSearch('');setDetailId(null);},[currentUser.id,project.id]);
  const choosePresentation=(value:ProcurementPresentation)=>{setPresentation(value);savePresentation(currentUser.id,value);};
  const [view,setView]=useState<'rooms'|'groups'>('rooms');
  const [exportOpen,setExportOpen]=useState(false),[exportAll,setExportAll]=useState(false),[exportApproved,setExportApproved]=useState(false),[exportDrafts,setExportDrafts]=useState(false);
  const lastExportRequest=useRef(exportRequest);
  useEffect(()=>{if(lastExportRequest.current!==exportRequest){lastExportRequest.current=exportRequest;setExportOpen(true);setExportAll(!room);setExported(null);setFormError('');}},[exportRequest]);
  const [exported,setExported]=useState<{blob:Blob;name:string}|null>(null);
  const [historyOpen,setHistoryOpen]=useState<Record<string,boolean>>({});
  const [copying,setCopying]=useState<ProcurementVersion|null>(null);
  const [destinations,setDestinations]=useState<Record<string,string>>({});
  const [suggestOpen,setSuggestOpen]=useState(false),[suggestIndex,setSuggestIndex]=useState(0);
  const [reuseNotice,setReuseNotice]=useState('');
  const [libraryOpen,setLibraryOpen]=useState(false);
  const busyRef = useRef(false);
  const client = currentUser.role === UserRole.CLIENT;
  const scope = `${project.id}:${currentUser.id}`;
  const activeScope = useRef(scope);
  const loadedScope = useRef('');
  activeScope.current = scope;
  const beginDraft = (current: ProcurementVersion | null, selected?: ProcurementRoom) => {
    const value = current ? structuredClone(current.procurement_snapshot) : emptyPosition();
    if (!value.roomId && value.room) {
      const matches = projectRooms.filter(r => r.source === 'brief' && r.aliases.some(a => a.trim().toLocaleLowerCase('ru') === value.room.trim().toLocaleLowerCase('ru')));
      if (matches.length === 1) value.roomId = matches[0].id;
    }
    if (!current && selected) { value.roomId = selected.id; value.room = selected.name; }
    photoGate.current.open(value.options, !!current); setAutoPhotos({});
    setNameText(current && value.options[0]?.model && value.options[0].model !== value.name ? value.name + ' — ' + value.options[0].model : value.name);
    setFormError(''); setReuseNotice(''); setSuggestOpen(false); setChoosingRoom(false);
    setEditing(current); setQuantityText(String(value.quantity)); setQuantityTouched(false); setAddingRoom(false); draftRef.current=value; setDraft(value);
  };
  useEffect(() => {
    let active = true;
    setRoomsError(false);
    void fetchProcurementRooms(project).then(rows => { if (active) setProjectRooms(rows); }).catch(() => { if (active) setRoomsError(true); });
    return () => { active = false; };
  }, [project]);
  const quantityResult = parseQuantity(quantityText, draft?.unit || 'шт.');
  useEffect(() => { quantityInput.current?.setCustomValidity(draft ? quantityResult.error : ''); }, [draft, quantityResult.error]);
  const canAddRoom = canEditProjectTab(currentUser, TabId.QUESTIONNAIRE);
  const resolveRoom = async (id: string): Promise<ProcurementRoom> => {
    const selected = projectRooms.find(r => r.id === id);
    if (!selected) throw new Error('Выберите существующее помещение или создайте новое.');
    if (selected.source === 'brief') return selected;
    const matches = projectRooms.filter(r => r.source === 'brief' && r.aliases.some(a => a.trim().toLocaleLowerCase('ru') === selected.name.trim().toLocaleLowerCase('ru')));
    if (matches.length > 1) throw new Error('Название относится к нескольким помещениям. Выберите конкретное помещение из списка.');
    if (!canAddRoom) throw new Error('Для добавления помещения из альбома нужно право редактирования анкеты.');
    const type = ROOM_TYPES.find(t => t.label.toLocaleLowerCase('ru') === selected.name.toLocaleLowerCase('ru'));
    const roomId = await addProcurementProjectRoom(project.id, type?.key || 'other', type ? '' : selected.name);
    const rows = await fetchProcurementRooms(project); setProjectRooms(rows);
    const result = rows.find(r => r.id === roomId);
    if (!result) throw new Error('Не удалось обновить список помещений.');
    return result;
  };
  const startNew = async (id = room) => {
    if (!id) { setChoosingRoom(true); roomSelect.current?.focus(); return; }
    await perform(async () => { const selected = await resolveRoom(id); setRoom(selected.id); beginDraft(null, selected); }, false);
  };
  const addRoom = async () => {
    if (!roomLabel.trim()) return;
    await perform(async () => {
      const name = roomLabel.trim();
      const type = ROOM_TYPES.find(t => t.label.toLocaleLowerCase('ru') === name.toLocaleLowerCase('ru'));
      const id = await addProcurementProjectRoom(project.id, type?.key || 'other', type ? '' : name);
      const rows = await fetchProcurementRooms(project); setProjectRooms(rows); setRoom(id);
      setAddingRoom(false); setRoomLabel('');
      if (choosingRoom) { const selected = rows.find(r => r.id === id); if (selected) beginDraft(null, selected); }
    }, false);
  };
  const uploadPhoto = async (file: File, optionId: string) => {
    if (!draft || !canEdit || busyRef.current) return;
    invalidateAutoPhoto(optionId);
    const initial = draft.options.find(o => o.id === optionId);
    if (initial) photoGate.current.mark(optionId, initial.link);
    const formTicket = photoGate.current.formTicket();
    await perform(async () => {
      const uploaded = await uploadProjectFile(project.id, file, TabId.PROCUREMENT, currentUser, draft.room, undefined, 'PRODUCT_PHOTO');
      const id = uploaded.currentVersionId || '';
      temporaryPhotos.current.set(uploaded.id, {projectId:project.id,versionId:id});
      if (!id) throw new Error('Не удалось получить проверенную версию фото.');
      if (activeScope.current !== scope || photoGate.current.formTicket() !== formTicket || !draftRef.current?.options.some(o=>o.id===optionId)) { try { await discardTemporaryProcurementPhoto(project.id,uploaded.id); temporaryPhotos.current.delete(uploaded.id); } catch { console.warn('Temporary product photo cleanup incomplete'); } return; }
      setDraft(d => d ? { ...d, options: d.options.map(o => o.id === optionId ? { ...o, photoVersionId: id } : o) } : d);
    }, false);
  };
  const loadAutoPhoto = async (optionId: string, link: string) => {
    const current = draftRef.current, option = current?.options.find(o=>o.id===optionId);
    if (!current || !option || option.photoVersionId || option.link.trim()!==link.trim() || !canEdit || client || busyRef.current) return;
    photoGate.current.mark(optionId, link);
    const ticket = photoGate.current.ticket(optionId), formRoom = current.room;
    if (runningPhotos.current.get(optionId) === ticket) return;
    runningPhotos.current.set(optionId, ticket);
    const currentRequest = () => activeScope.current===scope && photoGate.current.valid(optionId,ticket)
      && draftRef.current?.options.some(o=>o.id===optionId&&!o.photoVersionId&&o.link.trim()===link.trim()) === true;
    setAutoPhotos(old=>({...old,[optionId]:'loading'}));
    try {
      const product = await fetchProcurementLinkProduct(project.id, link.trim());
      const image = product.file;
      if (!currentRequest()) return;
      const uploaded = await uploadProjectFile(project.id,image,TabId.PROCUREMENT,currentUser,formRoom,undefined,'PRODUCT_PHOTO');
      temporaryPhotos.current.set(uploaded.id,{projectId:project.id,versionId:uploaded.currentVersionId || ''});
      if (!uploaded.currentVersionId) throw new Error('photo_version_unavailable');
      if (!currentRequest()) { try { await discardTemporaryProcurementPhoto(project.id,uploaded.id); temporaryPhotos.current.delete(uploaded.id); } catch { console.warn('Temporary product photo cleanup incomplete'); } return; }
      setDraft(d=>d?{...d,options:d.options.map(o=>o.id===optionId&&!o.photoVersionId&&o.link.trim()===link.trim()&&photoGate.current.valid(optionId,ticket)?{...o,photoVersionId:uploaded.currentVersionId!,...(o.price===null&&product.price!==null?{price:product.price,checkedAt:today()}: {})}:o)}:d);
      if(product.price!==null)setReuseNotice('Цена получена со страницы магазина. Проверьте её перед отправкой предложения.');
    } catch { if (currentRequest()) setAutoPhotos(old=>({...old,[optionId]:'error'})); }
    finally { if(runningPhotos.current.get(optionId)===ticket)runningPhotos.current.delete(optionId); if (photoGate.current.valid(optionId,ticket)) setAutoPhotos(old=>{if(old[optionId]==='error')return old;const next={...old};delete next[optionId];return next;}); }
  };
  const photoLinks = draft?.options.map(o=>`${o.id}:${o.link}:${o.photoVersionId||''}`).join('|') || '';
  useEffect(()=>{
    if (!draft || !canEdit || client || busy) return;
    const timers = draft.options.filter(o=>!o.photoVersionId&&photoShop(o.link)&&photoGate.current.shouldTry(o.id,o.link)).map(o=>window.setTimeout(()=>void loadAutoPhoto(o.id,o.link),800));
    return ()=>timers.forEach(window.clearTimeout);
  },[photoLinks,canEdit,client,busy]);
  useEffect(()=>()=>{ photoGate.current.close(); void cleanupTemporaryPhotos(); },[scope]);
  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const rows = await fetchProcurement(project.id);
      if (activeScope.current === scope) { loadedScope.current=scope; setVersions(rows); }
    }
    catch { if (activeScope.current === scope) { setLoadError(true); setVersions([]); } }
    finally { if (activeScope.current === scope) setLoading(false); }
  }, [project.id, scope]);
  useEffect(() => {
    setLoading(true); setVersions([]); setHistory({}); setComments({}); setDraft(null); setLibraryOpen(false); setRoom(''); setChoosingRoom(false); setAddingRoom(false); setCopying(null); setExportOpen(false);setExported(null); setSuggestOpen(false);
    void load();
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    // Poll current authorized projection; no new Realtime publication or draft channel.
    const timer = window.setInterval(refresh, 15000);
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer); };
  }, [load]);
  const perform = async (action: () => Promise<unknown>, notify = true) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { await action(); await load(); if (notify) toast.success('Сохранено'); }
    catch (e) { const message = e instanceof Error ? e.message : 'Действие не выполнено. Проверьте права и актуальность предложения.'; setFormError(message); toast.error(message); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const latest = versions.filter((v, i) => versions.findIndex(x => x.file_id === v.file_id) === i);
  const matchingRoom = (s: ProcurementSnapshot) => {
    if (s.roomId) return s.roomId;
    const matches = projectRooms.filter(r => r.aliases.some(a => a.trim().toLocaleLowerCase('ru') === s.room.trim().toLocaleLowerCase('ru')));
    return matches.length === 1 ? matches[0].id : `legacy:${s.room}`;
  };
  const legacyRooms = [...new Set(latest.filter(v => matchingRoom(v.procurement_snapshot).startsWith('legacy:')).map(v => v.procurement_snapshot.room))];
  const inRoom=(v:ProcurementVersion)=>!room||matchingRoom(v.procurement_snapshot)===room;
  const shown=sortPositions(latest.filter(inRoom),sort);
  const grouped=budgetRows(versions), publishedTotal=totals(shown),draftTotal=totals(grouped.drafts.filter(inRoom));
  const candidates: {v:ProcurementVersion;o:ProcurementOption;rooms:string[]}[]=[];
  if(canEdit&&!client)for(const v of latest)for(const o of v.procurement_snapshot.options){
    if(!((v.procurement_snapshot.name+' '+o.model).toLocaleLowerCase('ru').includes(nameText.trim().toLocaleLowerCase('ru'))))continue;
    const key=productIdentity(v,o);
    const same=key&&candidates.find(c=>productIdentity(c.v,c.o)===key&&c.o.model===o.model&&c.o.link===o.link&&c.o.photoVersionId===o.photoVersionId&&c.o.characteristics===o.characteristics&&c.o.price===o.price&&c.o.checkedAt===o.checkedAt&&c.v.procurement_snapshot.unit===v.procurement_snapshot.unit);
    if(same){if(!same.rooms.includes(v.procurement_snapshot.room))same.rooms.push(v.procurement_snapshot.room);}else candidates.push({v,o,rooms:[v.procurement_snapshot.room]});
  }
  const suggestions=candidates.slice(0,8);
  const applySuggestion=(v:ProcurementVersion,o:ProcurementOption)=>{
    const reused = reusedOption(v,o);
    photoGate.current.open([reused], true); setAutoPhotos({});
    setDraft(d=>d?{...d,name:v.procurement_snapshot.name,unit:v.procurement_snapshot.unit,options:[reused],priceNeedsReview:true}:d);
    setNameText(v.procurement_snapshot.name===o.model?o.model:v.procurement_snapshot.name+' — '+o.model);
    setReuseNotice('Данные подставлены. Проверьте количество и актуальность цены');setSuggestOpen(false);
  };
  const applyLibraryProduct=async(row:LibraryProduct)=>{
    if(busyRef.current)return;
    if(!draftRef.current){
      if(!room){setLibraryOpen(false);setChoosingRoom(true);toast('Выберите помещение и снова откройте библиотеку.');return;}
      try{const selected=await resolveRoom(room);beginDraft(null,selected);}catch{toast.error('Не удалось выбрать помещение.');return;}
    }
    setLibraryOpen(false);
    photoGate.current.close();setAutoPhotos({});
    const formTicket=photoGate.current.formTicket();
    const option:ProcurementOption={...row.option,id:crypto.randomUUID(),reuseVersionId:row.versionId,reuseOptionId:row.option.id};
    // Photos stay within their project lifecycle; copy the verified blob through the usual uploader.
    await perform(async()=>{
      if(option.photoVersionId&&row.projectId!==project.id){
        try{
          const photo=await loadProcurementPhoto(currentUser.id,row.projectId,option.photoVersionId);
          const ext=photo.blob.type==='image/png'?'png':photo.blob.type==='image/webp'?'webp':'jpg';
          const uploaded=await uploadProjectFile(project.id,new File([photo.blob],`product.${ext}`,{type:photo.blob.type}),TabId.PROCUREMENT,currentUser,draftRef.current?.room,undefined,'PRODUCT_PHOTO');
          option.photoVersionId=uploaded.currentVersionId||null;
          temporaryPhotos.current.set(uploaded.id,{projectId:project.id,versionId:option.photoVersionId||''});
        }catch{option.photoVersionId=null;toast.error('Фото не скопировано. Его можно добавить вручную.');}
      }
      if(activeScope.current!==scope||photoGate.current.formTicket()!==formTicket){void cleanupTemporaryPhotos();return;}
      photoGate.current.open([option],true);setAutoPhotos({});
      setDraft(d=>d?{...d,name:row.name,unit:row.unit,options:[option],priceNeedsReview:true}:d);
      setNameText(row.name===option.model?row.name:row.name+' — '+option.model);
      setReuseNotice('Товар добавлен из библиотеки. Проверьте количество и актуальность цены.');
    },false);
  };
  const visible=shown.filter(v=>matchesProcurementSearch(v,search));
  const groupCurrent=sortGroups(productGroups(shown),sort).filter(g=>g.rows.some(v=>matchesProcurementSearch(v,search)));
  const detailPosition=latest.find(v=>v.file_id===detailId);
  const detailVersion = detailPosition && (versions.find(v => v.file_id === detailPosition.file_id && v.id === history[detailPosition.file_id]) || detailPosition);
  useEffect(() => {
    if (!detailVersion || loading || loadError || loadedScope.current !== `${project.id}:${currentUser.id}`) return;
    logFileViewActivity(project.id, currentUser.id, { id: detailVersion.file_id, displayedVersionId: detailVersion.id });
  }, [detailVersion?.id, loading, loadError, project.id, currentUser.id]);
  const renderGroups=(groups:ReturnType<typeof productGroups>,title:string)=><div className="space-y-3"><h3 className="text-sm font-medium text-brand-600">{title}</h3>{groups.map(g=><article key={g.key} className="vz-material-card vz-position-card p-4 min-w-0">
    <div className="flex gap-3"><PositionPhoto versionId={g.option?.photoVersionId||null}/><div className="min-w-0 text-sm space-y-1"><h4 className="vz-position-name font-semibold break-words">{g.model}</h4><p>{g.quantity} {g.unit}</p><p>Известная стоимость: {budgetMoney(g.known)}</p><p>Цена за единицу: {groupUnitPrice(g)}</p>{g.unknown>0&&<p>Без цены: {g.unknown} позиции</p>}{g.needsChoice>0&&<p>Требуется выбор варианта: {g.needsChoice}</p>}<p>Согласовано {g.approvedQuantity} из {g.quantity} {g.unit}</p></div></div>
    <details className="mt-2 text-sm"><summary className="min-h-[44px] flex items-center gap-1 cursor-pointer">Распределение и согласования<ChevronDown size={15}/></summary>{g.rows.map(v=><div key={v.id} className="py-2 border-t border-brand-100">{v.procurement_snapshot.room} — {v.procurement_snapshot.quantity} {g.unit} · {money(calculation(v).option?.price??null)} · {labels[v.decision_status||v.review_state]}</div>)}</details>
  </article>)}</div>;
  const createExcel=async()=>{
    const snapshot=await readProcurementSnapshot(project.id);const selected=projectRooms.find(r=>r.id===room);
    const rows=exportRows(snapshot.versions,{includeDrafts:exportDrafts&&canEdit&&!client,approvedOnly:exportApproved,roomId:exportAll?undefined:selected?.id,roomName:exportAll?undefined:selected?.name||room.replace(/^legacy:/,'')||undefined});
    const {createProcurementWorkbook}=await import('../services/procurementExcel');
    const blob=await createProcurementWorkbook({projectName:snapshot.projectName,generatedAt:snapshot.generatedAt,roomOrder:projectRooms.map(r=>r.name),scope:(exportAll||!room?'Весь проект':selected?.name||room.replace(/^legacy:/,''))+(exportApproved?' · только согласованные':'')+(exportDrafts&&canEdit&&!client?' · с черновиками':''),rows,
      photo:async id=>{
        const p=await loadProcurementPhoto(currentUser.id,project.id,id);const image=new Image();image.src=p.url;await image.decode();const canvas=document.createElement('canvas');const ratio=Math.min(1,160/image.naturalWidth,120/image.naturalHeight);canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));const ctx=canvas.getContext('2d');if(!ctx)return null;ctx.drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/png');
      }});
    if(activeScope.current!==scope)return;
    const name='Комплектация_'+new Date(snapshot.generatedAt).toISOString().slice(0,10)+'.xlsx';setExported({blob,name});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),10000);
  };
  const field='vz-material-field block mt-1.5 min-w-0 max-w-full w-full min-h-[44px] border border-brand-200 rounded-lg px-3 py-2 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-500';
  const action='vz-material-action min-h-[44px] px-3 rounded-lg border border-brand-200 text-sm text-brand-700 hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-300';
  const renderPosition=(current:ProcurementVersion)=>{
        const list=versions.filter(v=>v.file_id===current.file_id),v=list.find(v=>v.id===history[current.file_id])||current,s=v.procurement_snapshot,c=calculation(v);
        return <article key={current.file_id} className="vz-material-card vz-position-card min-w-0 overflow-hidden">
          <div className="p-4 flex flex-wrap justify-between gap-2 items-start"><div className="min-w-0"><h3 className="vz-material-name break-words">{s.name}</h3><p className="text-xs text-brand-500">{s.room}</p></div><span className="vz-material-status">{labels[v.decision_status||v.review_state]}</span></div>
          {s.options.map((o,i)=><div key={o.id} className="px-3 sm:px-4 pb-3 flex items-start gap-3">
            <PositionPhoto versionId={o.photoVersionId}/><div className="min-w-0 flex-1 text-sm space-y-1">
              {(o.model!==s.name||s.options.length>1)&&<h4 className="vz-position-name font-medium break-words">{s.options.length>1?'Вариант '+(i+1)+': ':''}{o.model}</h4>}
              <p>{s.quantity} {s.unit} × {money(o.price)}</p><p className="vz-material-price">Стоимость: {o.price===null?'Уточняется':budgetMoney(positionCost(s.quantity,o.price)!)}</p>
              <p className="text-xs text-brand-500">{o.checkedAt?'Цена проверена '+o.checkedAt.split('-').reverse().join('.'):'Цена не проверена'}</p>
              {s.priceNeedsReview&&<p className="text-xs text-amber-700">Скопированную цену стоит проверить</p>}
              {s.options.length>1&&/^https?:\/\//i.test(o.link)&&<a className="inline-flex min-h-[44px] items-center text-brand-500 underline" href={o.link} target="_blank" rel="noopener noreferrer">Открыть товар</a>}
              {o.characteristics&&<details className="text-xs text-brand-500"><summary className="cursor-pointer py-1">Характеристики</summary><p className="whitespace-pre-wrap break-words">{o.characteristics}</p></details>}
              {s.options.length>1&&<>{v.decision_status==='approved'? v.procurement_option_id===o.id&&<p className="text-xs text-brand-600">Выбран клиентом · учтён в расчёте</p>:<>{c.option?.id===o.id?<p className="text-xs text-brand-600">Учтён в расчёте</p>:canEdit&&!client&&v.id===current.id&&<button type="button" disabled={busy} className="min-h-[36px] text-xs text-brand-700 underline" onClick={()=>void perform(()=>selectCalculationOption(v.id,o.id),false)}>Использовать в расчёте</button>}</>}</>}
              {client&&v.id===current.id&&v.review_state==='SUBMITTED'&&<button disabled={busy} className={action+' bg-brand-50'} onClick={()=>void perform(()=>decideProcurement(v.id,o.id,false,''))}>Согласовать этот вариант</button>}
            </div>
          </div>)}
          {s.options.length>1&&c.needsChoice&&<p className="px-3 pb-2 text-xs text-amber-700">Требуется выбор варианта · в сумму не включено</p>}
          <div className="px-3 sm:px-4 pb-3 space-y-2">
            {v.decision_comment&&<p className="text-sm whitespace-pre-wrap break-words">Комментарий клиента: {v.decision_comment}</p>}
            {v.decided_at&&<p className="text-xs text-brand-500">Решение: {new Date(v.decided_at).toLocaleString('ru-RU')}</p>}
            {client&&v.id===current.id&&v.review_state==='SUBMITTED'&&<><Hint label="О согласовании" text="Согласование сохраняет выбранный вариант и не означает поручение купить товар."/><textarea className={field} placeholder="Что заменить и почему?" maxLength={4000} value={comments[v.id]||''} onChange={e=>setComments(p=>({...p,[v.id]:e.target.value}))}/><button disabled={busy||!comments[v.id]?.trim()} className={action} onClick={()=>void perform(()=>decideProcurement(v.id,null,true,comments[v.id]))}>Попросить замену</button></>}
            {(list.length>1||(s.options.length===1&&/^https?:\/\//i.test(s.options[0].link)))&&<div className="flex items-center justify-between gap-3 min-w-0">
              {s.options.length===1&&/^https?:\/\//i.test(s.options[0].link)?<a className="inline-flex min-h-[44px] items-center text-sm text-brand-500 underline" href={s.options[0].link} target="_blank" rel="noopener noreferrer">Открыть товар</a>:<span/>}
              {list.length>1&&<button type="button" aria-expanded={!!historyOpen[current.file_id]} className="min-h-[44px] inline-flex items-center gap-1.5 text-sm text-brand-500 shrink-0 focus-visible:outline-2 focus-visible:outline-brand-300" onClick={()=>setHistoryOpen(p=>({...p,[current.file_id]:!p[current.file_id]}))}><History size={15}/>История</button>}
            </div>}
            {historyOpen[current.file_id]&&<select aria-label={'История '+s.name} className={field} value={v.id} onChange={e=>setHistory(p=>({...p,[current.file_id]:e.target.value}))}>{list.map(x=><option key={x.id} value={x.id}>Предложение {x.sequence_no} · {labels[x.decision_status||x.review_state]}</option>)}</select>}
            <div className="flex flex-wrap items-center gap-2">
              {canEdit&&!client&&<><div className="grid grid-cols-2 gap-2 w-full min-w-0"><button disabled={busy} className={action+' w-full min-w-0 h-full py-2 leading-snug break-words'} onClick={()=>beginDraft(current)}>{current.review_state==='DRAFT'?'Редактировать':'Уточнить предложение'}</button><button type="button" disabled={busy} className={action+' w-full min-w-0 h-full py-2 flex items-center justify-center gap-1 leading-snug'} onClick={()=>{setCopying(v);setDestinations({});setFormError('');}}><Copy size={15} className="shrink-0"/><span className="min-w-0 break-words">Добавить в другое помещение</span></button></div>{v.id===current.id&&v.review_state==='DRAFT'&&<button disabled={busy} className={action+' bg-brand-50 border-brand-400'} onClick={()=>void perform(()=>submitProcurement(v.id))}>Отправить клиенту</button>}</>}
            </div>
          </div>
        </article>;
  };
  const renderList=()=> <div className="divide-y divide-brand-200">
    {view==='groups'?groupCurrent.map(g=><details key={g.key} className="vz-position-row py-3 text-sm leading-5 min-w-0">
      <summary className="cursor-pointer list-none grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 focus-visible:outline-2 focus-visible:outline-brand-300"><span className="vz-position-name font-medium break-words">{g.model}</span><span className="vz-position-price text-right whitespace-nowrap font-medium">{g.unknown||g.needsChoice?'Известно: ':''}{budgetMoney(g.known)}</span><span className="col-span-2 text-xs leading-5 text-brand-500 break-words">{g.quantity} {g.unit} · Согласовано {g.approvedQuantity} из {g.quantity} {g.unit} · Распределение по помещениям <ChevronDown size={13} className="inline"/></span></summary>
      <div className="pt-2 space-y-1">{g.differentPrices&&<p>Цены отличаются</p>}{g.unknown>0&&<p>Без цены: {g.unknown}</p>}{g.needsChoice>0&&<p>Требуется выбор варианта: {g.needsChoice}</p>}{g.rows.map(v=>renderListRow(v))}</div>
    </details>):visible.map(v=>renderListRow(v))}
  </div>;
  const renderListRow=(v:ProcurementVersion)=>{const s=v.procurement_snapshot,c=calculation(v),o=c.option;const title=o?.model&&o.model!==s.name?s.name+' — '+o.model:s.name;
    return <div key={v.file_id} className="vz-position-row py-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 items-start text-sm leading-5 min-w-0">
      <button type="button" className="vz-position-name min-w-0 p-0 text-left font-medium leading-5 break-words text-brand-900 focus-visible:outline-2 focus-visible:outline-brand-300" onClick={()=>setDetailId(v.file_id)}>{title}</button>
      <span className="vz-position-price text-right whitespace-nowrap font-medium leading-5">{c.needsChoice?'Выберите вариант':c.cost===null?'Уточняется':budgetMoney(c.cost)}</span>
      <p className="col-span-2 text-xs leading-5 text-brand-500 break-words">{s.room} · {s.quantity} {s.unit} · <span className="text-brand-600">{labels[v.decision_status||v.review_state]}</span></p>
      <div className="col-span-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs leading-5 text-brand-500">
        <span>{o?money(o.price)+' / '+s.unit:'Требуется выбор варианта'}</span>
        {o&&/^https?:\/\//i.test(o.link)&&<a className="text-brand-600 underline focus-visible:outline-2 focus-visible:outline-brand-300" href={o.link} target="_blank" rel="noopener noreferrer">Открыть товар</a>}
      </div>
    </div>;
  };
  return <PhotoScope.Provider value={{account:currentUser.id,project:project.id}}><section className="vz-procurement min-w-0">
    <div className="vz-procurement-room flex items-end gap-2 mb-2">
      <label className="min-w-0 flex-1 text-xs text-brand-500">Помещение<select ref={roomSelect} aria-label="Помещение комплектации" value={room} onChange={e => { setRoom(e.target.value); if (choosingRoom && e.target.value) void startNew(e.target.value); }} className={field}><option value="">Все помещения</option>{projectRooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}{legacyRooms.map(name => <option key={'legacy:'+name} value={'legacy:'+name}>{name} · связь не определена</option>)}</select></label>
      {canEdit && !client && <>
        {canAddRoom && <button type="button" disabled={busy} aria-label="Новое помещение" className="vz-secondary-action vz-compact-action shrink-0 px-3 inline-flex items-center gap-1" onClick={() => { setAddingRoom(v => !v); setRoomLabel(''); }}><Plus size={15} />Добавить</button>}

      </>}
    </div>
    {choosingRoom && <p role="status" className="text-sm text-brand-600 mb-2">Выберите помещение выше — форма откроется для него.</p>}
    {addingRoom && <div className="flex flex-wrap gap-2 items-end mb-3">
      <label className="min-w-0 flex-1 text-sm">Название помещения<input autoFocus className={field} maxLength={120} value={roomLabel} placeholder="Например: Гостиная" onChange={e => setRoomLabel(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addRoom(); } }} /></label>
      <button type="button" disabled={busy || !roomLabel.trim()} className="min-h-[44px] px-3 rounded-lg bg-brand-900 text-white text-sm" onClick={() => void addRoom()}>Добавить</button>
      <button type="button" disabled={busy} className="min-h-[44px] px-3 text-sm text-brand-600" onClick={() => { setAddingRoom(false); setRoomLabel(''); }}>Отмена</button>
    </div>}
    {canEdit&&!client&&<div className="vz-procurement-actions mb-2 flex flex-wrap gap-2"><button type="button" aria-label="Добавить позицию" disabled={busy} className="vz-primary-action vz-compact-action flex-1 min-w-0 px-2 flex items-center justify-center gap-1" onClick={()=>void startNew()}><Plus size={15} className="shrink-0"/>Позиция</button><button type="button" aria-label="Библиотека товаров" disabled={busy} className="vz-secondary-action vz-compact-action flex-1 min-w-0 px-2" onClick={()=>setLibraryOpen(true)}>Библиотека</button></div>}
    {roomsError && <p role="alert" className="text-sm text-red-700">Не удалось получить помещения проекта. Повторите открытие раздела.</p>}

    <div className="vz-budget vz-budget-compact my-2">
      <div className="vz-budget-top"><div className="min-w-0"><h3 className="vz-budget-label">{room?'Бюджет комнаты':'Бюджет проекта'}</h3><p className="vz-material-meta">Известная стоимость</p></div><p className="vz-budget-value">{budgetMoney(publishedTotal.known)}</p></div>{publishedTotal.approved>0n&&<p className="vz-material-meta">Согласовано: {budgetMoney(publishedTotal.approved)}</p>}
      {(publishedTotal.unknown>0||publishedTotal.choices>0)&&<p>{publishedTotal.unknown>0?'Без цены: '+publishedTotal.unknown+' позиции':''}{publishedTotal.choices? ' · Требуется выбор варианта: '+publishedTotal.choices:''}</p>}
      {!client&&canEdit&&grouped.drafts.filter(inRoom).length>0&&<p>Из них черновики — клиенту не видны: {budgetMoney(draftTotal.known)} · без цены: {draftTotal.unknown}{draftTotal.choices?' · без расчётного варианта: '+draftTotal.choices:''}</p>}
      <p className="text-xs text-brand-500 leading-relaxed">Ориентировочно, без доставки и монтажа. Цены и наличие могут измениться.</p>
    </div>
    <div className="vz-material-panel vz-procurement-filters space-y-1 mb-3 min-w-0">
      <label className="block min-w-0 text-xs text-brand-500"><span className="sr-only">Найти предмет</span><input aria-label="Найти предмет" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Название или модель" className={field} /></label>
      <div className="flex items-end gap-2 min-w-0">
        <label className="min-w-0 flex-1 text-xs text-brand-500"><span className="sr-only">Сортировка</span><select aria-label="Сортировка позиций" value={sort} onChange={e=>setSort(e.target.value)} className={field}><option value="new">Сначала новые</option><option value="az">Название: А–Я</option><option value="za">Название: Я–А</option><option value="cost-asc">Стоимость: по возрастанию</option><option value="cost-desc">Стоимость: по убыванию</option></select></label>
        <div className="vz-material-switch flex shrink-0" role="group" aria-label="Вид позиций">{(['cards','list'] as const).map(value=><button key={value} type="button" aria-label={value==='cards'?'Карточки':'Список'} title={value==='cards'?'Карточки':'Список'} aria-pressed={presentation===value} onClick={()=>choosePresentation(value)} className={'vz-material-segment w-11 h-11 shrink-0 flex items-center justify-center '+(presentation===value?'bg-brand-100 text-brand-900':'text-brand-500 hover:bg-brand-50')}>{value==='cards'?<LayoutGrid size={19} aria-hidden="true"/>:<List size={19} aria-hidden="true"/>}</button>)}</div>
      </div>
      <div className="flex justify-end"><button type="button" aria-pressed={view==='groups'} className={'min-h-[44px] px-2 py-1 rounded-lg text-xs text-brand-700 inline-flex items-center justify-center gap-1.5 focus-visible:ring-2 focus-visible:ring-brand-300 '+(view==='groups'?'bg-brand-100':'hover:bg-brand-50')} onClick={()=>setView(v=>v==='groups'?'rooms':'groups')}><Layers size={15} className="shrink-0"/><span>{view==='groups'?'Разделить по помещениям':'Объединить одинаковые'}</span></button></div>
    </div>
    {loading?<ContentSkeleton kind={presentation==='list'?'rows':'products'} label="Загрузка комплектации"/>:loadError?<p role="alert">Не удалось получить позиции. <button onClick={()=>void load()}>Повторить</button></p>:shown.length===0?<p className="text-sm text-brand-500 py-2">{canEdit&&!client?(latest.length?'В выбранном помещении позиций пока нет.':'Позиций пока нет. Добавьте первый предмет'):'Отправленных позиций пока нет.'}</p>:(view==='groups'?groupCurrent.length===0:visible.length===0)?<p className="text-sm text-brand-500 py-3" role="status">Предметы не найдены</p>:presentation==='list'?renderList():view==='groups'?<div className="space-y-4"><p className="text-xs text-brand-500">Область: {room?projectRooms.find(r=>r.id===room)?.name||room.replace(/^legacy:/,''):'Весь проект'}</p>{renderGroups(groupCurrent,'Позиции по товарам')}</div>:<div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
      {visible.map(renderPosition)}
    </div>}
    <Modal panelClassName="vz-material-modal" followVisualViewport isOpen={!!detailPosition} onClose={()=>setDetailId(null)} title="Подробности позиции" maxWidth="max-w-2xl">{detailPosition&&renderPosition(detailPosition)}</Modal>
    <Modal panelClassName="vz-material-modal" followVisualViewport isOpen={exportOpen} onClose={()=>{if(!busy)setExportOpen(false);}} title="Скачать Excel"><div className="space-y-3 text-sm">
      <label className="block">Область<select className={field} value={exportAll?'all':'room'} onChange={e=>setExportAll(e.target.value==='all')}><option value="all">Весь проект</option>{room&&<option value="room">Текущее помещение</option>}</select></label>
      <label className="flex gap-2 min-h-[44px] items-center"><input type="checkbox" checked={exportApproved} onChange={e=>setExportApproved(e.target.checked)}/>Только согласованные позиции</label>
      {canEdit&&!client&&!exportApproved&&<label className="flex gap-2 min-h-[44px] items-center"><input type="checkbox" checked={exportDrafts} onChange={e=>setExportDrafts(e.target.checked)}/>Включить черновики (клиенту не видны)</label>}
      <p className="text-xs text-brand-500">Два листа: «По помещениям» и «Общий список». Данные фиксируются на момент формирования. Файл не добавляется в проект автоматически.</p>
      {formError&&<p role="alert" className="text-red-700">{formError}</p>}<button className={action+' bg-brand-50 w-full'} disabled={busy} onClick={()=>void perform(createExcel,false)}>{busy?'Формирование…':'Скачать .xlsx'}</button>
      {exported&&canEdit&&!client&&<button disabled={busy} className={action+' w-full'} onClick={()=>void perform(async()=>{const saved=await uploadProjectFile(project.id,new File([exported.blob],exported.name,{type:exported.blob.type}),TabId.PROCUREMENT,currentUser);onFileAdded?.(saved);toast.success('Копия сохранена в Файлы');},false)}>Сохранить копию в Файлы</button>}
    </div></Modal>
    <Modal panelClassName="vz-material-modal" followVisualViewport isOpen={!!copying} onClose={()=>{if(!busy)setCopying(null);}} title="Добавить в другое помещение">
      {copying&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void perform(async()=>{
        const rows=[];for(const id of Object.keys(destinations)){const q=parseQuantity(destinations[id],copying.procurement_snapshot.unit);if(q.value===null)throw new Error(q.error);const selected=await resolveRoom(id);rows.push({roomId:selected.id,room:selected.name,quantity:q.value});}
        if(!rows.length)throw new Error('Выберите помещение');await copyProcurementRooms(copying.id,rows);setCopying(null);
      });}}>
        <p className="text-sm">Будут созданы независимые черновики. Прежняя дата цены сохраняется; цену стоит проверить. Решения клиента не копируются.</p>
        {projectRooms.filter(r=>r.id!==matchingRoom(copying.procurement_snapshot)).map(r=><div key={r.id} className="flex gap-2 items-center min-w-0"><label className="flex-1 min-w-0 text-sm flex gap-2 items-center min-h-[44px]"><input type="checkbox" checked={r.id in destinations} onChange={e=>setDestinations(p=>{const next={...p};if(e.target.checked)next[r.id]='1';else delete next[r.id];return next;})}/>{r.name}</label>{r.id in destinations&&<input aria-label={'Количество для '+r.name} className={field+' !w-24'} inputMode="decimal" value={destinations[r.id]} onChange={e=>setDestinations(p=>({...p,[r.id]:e.target.value}))}/>}</div>)}
        {formError&&<p role="alert" className="text-sm text-red-700">{formError}</p>}
        <button disabled={busy||!Object.keys(destinations).length} className={action+' w-full bg-brand-50'}>Создать черновики</button>
      </form>}
    </Modal>
    {libraryOpen&&canEdit&&!client&&<ProcurementLibrary account={currentUser.id} projectId={project.id} onClose={()=>setLibraryOpen(false)} onChoose={row=>void applyLibraryProduct(row)}/>}
    <Modal panelClassName="vz-material-modal" followVisualViewport isOpen={draft !== null&&!libraryOpen} onClose={() => { if (!busy) cancelDraft(); }} title={editing ? 'Уточнить предложение' : 'Новая позиция'}>
      {draft && <form className="min-w-0 space-y-3" onInvalidCapture={e => { const target = e.target as HTMLInputElement; if (advanced.current?.contains(target)) advanced.current.open = true; requestAnimationFrame(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' })); }} onSubmit={e => {
        e.preventDefault(); setQuantityTouched(true); setFormError('');
        if (quantityResult.value === null) { quantityInput.current?.focus(); return; }
        photoGate.current.close(); setAutoPhotos({});
        void perform(async () => { const saved = { ...draft, quantity: quantityResult.value! }; await saveProcurement(project.id, editing, saved); setDraft(null); void cleanupTemporaryPhotos(new Set(saved.options.map(o=>o.photoVersionId).filter((id):id is string=>!!id))); });
      }}>
        <p className="text-sm text-brand-500">Помещение: <span className="font-medium text-brand-900">{draft.room}</span></p>
        {!editing&&canEdit&&!client&&<button type="button" className="min-h-[44px] text-sm text-brand-600 underline underline-offset-4" onClick={()=>setLibraryOpen(true)}>Выбрать из библиотеки товаров</button>}
        <div className="relative"><label className="block text-sm">Наименование / модель<input required maxLength={200} role="combobox" aria-expanded={suggestOpen&&suggestions.length>0&&!editing} aria-controls="procurement-suggestions" aria-autocomplete="list" aria-activedescendant={!editing&&suggestOpen&&suggestions.length?'procurement-suggestion-'+suggestIndex:undefined} className={field} value={nameText} onChange={e=>{setNameText(e.target.value);setSuggestOpen(true);setSuggestIndex(0);const name=e.target.value;setDraft(d=>d?{...d,name,options:d.options.map((o,i)=>i===0?{...o,model:name}:o)}:d);}} onBlur={()=>window.setTimeout(()=>setSuggestOpen(false),150)} onKeyDown={e=>{
          if(editing||!suggestions.length)return;if(e.key==='Escape'){setSuggestOpen(false);e.stopPropagation();}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setSuggestOpen(true);setSuggestIndex(i=>(i+(e.key==='ArrowDown'?1:suggestions.length-1))%suggestions.length);}else if(e.key==='Enter'&&suggestOpen){e.preventDefault();const c=suggestions[suggestIndex]||suggestions[0];applySuggestion(c.v,c.o);}
        }}/></label>
        {!editing&&canEdit&&!client&&suggestOpen&&nameText.trim()&&suggestions.length>0&&<div id="procurement-suggestions" role="listbox" aria-label="Предметы этого проекта" className="mt-2 max-h-60 overflow-y-auto border border-brand-200 rounded-lg bg-white">
          {suggestions.map((c,i)=><button id={'procurement-suggestion-'+i} key={c.v.id+':'+c.o.id} type="button" role="option" aria-selected={suggestIndex===i} className={'w-full min-h-[56px] p-2 flex gap-2 text-left border-b border-brand-100 '+(i===suggestIndex?'bg-brand-50':'')} onMouseDown={e=>e.preventDefault()} onClick={()=>applySuggestion(c.v,c.o)}><PositionPhoto compact versionId={c.o.photoVersionId}/><span className="text-sm min-w-0"><strong className="block break-words">{c.v.procurement_snapshot.name===c.o.model?c.o.model:c.v.procurement_snapshot.name+' — '+c.o.model}</strong><span className="block text-xs text-brand-500">{money(c.o.price)} / {c.v.procurement_snapshot.unit} · {c.rooms.join(', ')}</span></span></button>)}
        </div>}{reuseNotice&&<p role="status" className="text-xs text-brand-500 mt-2">{reuseNotice}</p>}</div>

        {draft.options.slice(0,1).map(o => {
          const change = (patch: Partial<ProcurementOption>) => { if ('link' in patch) invalidateAutoPhoto(o.id); setDraft(d=>d?{...d,options:d.options.map(x=>x.id===o.id?{...x,...patch}:x)}:d); };
          return <React.Fragment key={o.id}>
            <label className="block text-sm">Ссылка на товар<input type="url" pattern="https?://.*" placeholder="https://" className={field} value={o.link} onChange={e => change({ link: e.target.value })} /></label>
            <PhotoField option={o} busy={busy} auto={autoPhotos[o.id]} onUpload={f=>void uploadPhoto(f,o.id)} onRemove={()=>removePhoto(o)} onRetry={()=>void loadAutoPhoto(o.id,o.link)}/>
            <div className="grid min-w-0 grid-cols-2 gap-2"><label className="min-w-0 text-sm">Количество<input ref={quantityInput} required type="text" inputMode={draft.unit === 'шт.' || draft.unit === 'комплект' ? 'numeric' : 'decimal'} pattern="[0-9]+([.,][0-9]+)?" aria-invalid={quantityTouched && !!quantityResult.error} aria-describedby="procurement-quantity-error" className={field} value={quantityText} onInvalid={() => setQuantityTouched(true)} onBlur={() => setQuantityTouched(true)} onChange={e => { setQuantityText(e.target.value); setQuantityTouched(true); }} /></label><label className="min-w-0 text-sm">Единица<select className={field} value={draft.unit} onChange={e => setDraft(d=>d?{...d,unit:e.target.value as ProcurementSnapshot['unit']}:d)}>{['шт.','комплект','м','пог. м','м²'].map(u => <option key={u}>{u}</option>)}</select></label></div>
            {quantityTouched && quantityResult.error && <p id="procurement-quantity-error" role="alert" className="text-sm text-red-700">{quantityResult.error}</p>}
            <label className="block text-sm">Цена за {draft.unit}, ₽<div className="relative min-w-0"><input type="number" inputMode="decimal" min="0" max="100000000" step="0.01" className={field+' pr-10'} value={o.price ?? ''} placeholder="Уточняется" onChange={e => change({ price: e.target.value === '' ? null : Number(e.target.value) })} /><span aria-hidden="true" className="pointer-events-none absolute right-3 top-2.5 text-brand-500">₽</span></div></label>
            <label className="block min-w-0 text-sm">Дата проверки цены<input type="date" required={o.price !== null} style={{ width:'100%', maxWidth:'100%', minWidth:0, boxSizing:'border-box' }} className={field+' appearance-none'} value={o.checkedAt || ''} onChange={e => change({ checkedAt:e.target.value || null })} /></label>
          </React.Fragment>;
        })}
        <details ref={advanced} className="min-w-0 group"><summary className="cursor-pointer min-h-[44px] flex justify-between items-center gap-2 text-sm font-medium text-brand-600"><span>Дополнительно: характеристики и альтернативы<span className="block text-xs font-normal text-brand-500">{draft.options.some(o=>o.characteristics)?'Есть характеристики':''}{draft.options.length>1?' · '+(draft.options.length-1)+' альтернативы':''}</span></span><ChevronDown size={18} className="shrink-0 group-open:rotate-180"/></summary>
          <label className="block text-sm">Характеристики<textarea maxLength={2000} className={field} value={draft.options[0].characteristics} onChange={e => { const value = e.target.value; setDraft(d => d ? { ...d, options: d.options.map((o,i) => i === 0 ? { ...o, characteristics:value } : o) } : d); }} /></label>
          {draft.options.slice(1).map(o => {
            const change = (patch: Partial<ProcurementOption>) => { if ('link' in patch) invalidateAutoPhoto(o.id); setDraft(d=>d?{...d,options:d.options.map(x=>x.id===o.id?{...x,...patch}:x)}:d); };
            return <fieldset key={o.id} className="min-w-0 mt-3 space-y-2 border border-brand-200 rounded-lg p-3"><legend className="text-sm">Альтернатива</legend>
              <label className="block text-sm">Наименование / модель<input required maxLength={200} className={field} value={o.model} onChange={e => change({model:e.target.value})} /></label>
              <label className="block text-sm">Характеристики<textarea className={field} maxLength={2000} value={o.characteristics} onChange={e => change({characteristics:e.target.value})} /></label>
              <label className="block text-sm">Ссылка на товар<input type="url" pattern="https?://.*" className={field} value={o.link} onChange={e => change({link:e.target.value})} /></label>
              <PhotoField option={o} busy={busy} auto={autoPhotos[o.id]} onUpload={f=>void uploadPhoto(f,o.id)} onRemove={()=>removePhoto(o)} onRetry={()=>void loadAutoPhoto(o.id,o.link)}/>
              <label className="block text-sm">Цена за {draft.unit}, ₽<input type="number" min="0" max="100000000" step="0.01" className={field} value={o.price ?? ''} placeholder="Уточняется" onChange={e => change({price:e.target.value === '' ? null : Number(e.target.value)})} /></label>
              <label className="block min-w-0 text-sm">Дата проверки цены<input type="date" required={o.price !== null} className={field+' appearance-none'} style={{width:'100%',maxWidth:'100%',minWidth:0}} value={o.checkedAt || ''} onChange={e => change({checkedAt:e.target.value || null})} /></label>
              <button type="button" className="min-h-[44px] text-sm text-brand-500" onClick={() => setDraft(d=>d?{...d,options:d.options.filter(x=>x.id!==o.id)}:d)}>Убрать альтернативу</button>
            </fieldset>;
          })}
          {draft.options.length < 10 && <button type="button" className="min-h-[44px] mt-2 text-sm text-brand-600" onClick={() => { const option = emptyOption(); setDraft(d => d ? { ...d, options:[...d.options,option] } : d); }}>+ Добавить альтернативу</button>}
        </details>
        <Hint label="О сохранении" text="Добавление сохраняет приватный черновик. Клиент увидит позицию и новые фото только после явной отправки." />
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        <button type="submit" disabled={busy} className="vz-primary-action p-3 w-full">{busy ? 'Сохранение…' : editing ? 'Сохранить' : 'Добавить'}</button>
      </form>}

    </Modal>
  </section></PhotoScope.Provider>;
}
