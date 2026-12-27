import { ContentSkeleton } from './ui/LoadingSkeleton';
import React, { useEffect, useMemo, useState } from 'react';
import { FolderOpen, Plus, Search, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Project, ProjectFile, TabId, User } from '../types';
import { FileUploader } from './FileUploader';
import { MaterialReviewCard } from './MaterialReviewCard';
import { ProcurementRoom } from '../services/procurementService';
import { addDrawingType, classifyDrawing, DRAWING_TYPES, DrawingClassification, DrawingType, fetchDrawingOrganization, fetchDrawingRooms, drawingUsesRooms, drawingMatches } from '../services/drawingsService';
import { getFileDeletionMode } from '../services/orgPermissions';

export interface DrawingUploadSelection { typeKey: string | null; roomIds: string[]; floorLabel: string | null }
export function DrawingsBoard({ project, currentUser, canEdit, onUpload, onOpen, onDelete }: {
  project: Project; currentUser: User; canEdit: boolean;
  onUpload: (files: File[], selection: DrawingUploadSelection) => Promise<void>;
  onOpen: (file: ProjectFile) => void; onDelete?: (id: string) => void;
}) {
  const [custom,setCustom]=useState<DrawingType[]>([]),[metadata,setMetadata]=useState<DrawingClassification[]>([]),[rooms,setRooms]=useState<ProcurementRoom[]>([]);
  const [type,setType]=useState(''),[room,setRoom]=useState(''),[floor,setFloor]=useState(''),[query,setQuery]=useState('');
  const [adding,setAdding]=useState(false),[name,setName]=useState(''),[customRooms,setCustomRooms]=useState(false);
  const [editing,setEditing]=useState<string|null>(null),[selection,setSelection]=useState<DrawingUploadSelection>({typeKey:null,roomIds:[],floorLabel:null});
  const [uploadType,setUploadType]=useState(''),[uploadRooms,setUploadRooms]=useState<string[]>([]),[uploadFloor,setUploadFloor]=useState('');
  const [busy,setBusy]=useState(false),[ready,setReady]=useState(false),[loadError,setLoadError]=useState(false),[revision,setRevision]=useState(0);
  useEffect(()=>{setType('');setRoom('');setFloor('');setQuery('');setEditing(null);setCustom([]);setMetadata([]);setRooms([]);setUploadFloor('');setAdding(false);},[project.id,currentUser.id]);
  useEffect(()=>{let live=true;setReady(false);setLoadError(false);
    Promise.all([fetchDrawingOrganization(project.id),fetchDrawingRooms(project)]).then(([data,list])=>{if(live){setCustom(data.types);setMetadata(data.classifications);setRooms(list);setReady(true);}}).catch(()=>{if(live)setLoadError(true);});return()=>{live=false;};
  },[project.id,currentUser.id,project.files,revision]);
  const types=useMemo(()=>[...DRAWING_TYPES.map(([id,name])=>({id:String(id),name:String(name)})),...custom],[custom]);
  const usesRooms=drawingUsesRooms(type,custom);
  useEffect(()=>{if(!usesRooms)setRoom('');},[usesRooms,type]);
  useEffect(()=>{setUploadType(type);setUploadRooms(usesRooms&&room?[room]:[]);},[type,room,usesRooms]);
  const files=project.files.filter(f=>f.tabId===TabId.DRAWINGS);
  const classification=(file:ProjectFile):DrawingClassification=>{
    const saved=metadata.find(m=>m.file_id===file.id);if(saved)return saved;
    const matches=rooms.filter(r=>r.aliases.some(a=>a.trim().toLocaleLowerCase('ru')===(file.room||'').trim().toLocaleLowerCase('ru')));
    return{file_id:file.id,type_key:null,room_ids:matches.length===1?[matches[0].id]:[],floor_label:null};
  };
  const floors=[...new Set(files.map(f=>classification(f).floor_label).filter((v):v is string=>!!v))].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
  useEffect(()=>{if(floor&&!floors.includes(floor))setFloor('');},[floor,floors.join('|')]);
  const filtered=files.filter(f=>drawingMatches(f.name,classification(f),{type,room,floor,query},custom));
  const reset=()=>{setType('');setRoom('');setFloor('');setQuery('');};
  const field='block min-w-0 max-w-full w-full min-h-[44px] border border-brand-200 rounded-lg px-3 py-2 bg-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-200 focus:border-brand-500';
  const roomChoices=(ids:string[],change:(ids:string[])=>void)=><div className="flex flex-wrap gap-x-4 gap-y-1">{rooms.map(r=><label key={r.id} className="inline-flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" checked={ids.includes(r.id)} onChange={e=>change(e.target.checked?[...ids,r.id]:ids.filter(id=>id!==r.id))}/>{r.name}</label>)}</div>;
  const typeOptions=<><option value="">Выберите тип</option>{types.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}<option value="__none__">Без категории</option></>;
  const save=async()=>{if(!editing)return;setBusy(true);try{await classifyDrawing(editing,selection.typeKey,selection.roomIds,selection.floorLabel);setMetadata(old=>[...old.filter(m=>m.file_id!==editing),{file_id:editing,type_key:selection.typeKey,room_ids:selection.roomIds,floor_label:selection.floorLabel}]);setEditing(null);toast.success('Классификация сохранена');}catch{toast.error('Не удалось сохранить. Данные формы сохранены.');}finally{setBusy(false);}};
  if(loadError)return <div role="alert" className="text-sm">Не удалось загрузить типы чертежей. <button className="underline min-h-[44px]" onClick={()=>setRevision(n=>n+1)}>Повторить</button></div>;
  return <section className="space-y-3">
    <div>
      <label htmlFor="drawing-type" className="block text-sm mb-1.5">Тип чертежа</label>
      <div className="flex items-center gap-2 min-w-0">
        <select id="drawing-type" className={field+' flex-1'} value={type} onChange={e=>{setType(e.target.value);setRoom('');}}><option value="">Все чертежи ({files.length})</option>{types.map(t=><option key={t.id} value={t.id}>{t.name} ({files.filter(f=>classification(f).type_key===t.id).length})</option>)}<option value="__none__">Без категории ({files.filter(f=>!classification(f).type_key).length})</option></select>
        {canEdit&&<button type="button" aria-expanded={adding} className="shrink-0 whitespace-nowrap min-h-[44px] text-sm text-brand-600 px-2 focus-visible:ring-2 focus-visible:ring-brand-300 rounded-lg" onClick={()=>setAdding(v=>!v)}><Plus size={15} className="inline mr-1"/>Добавить тип</button>}
      </div>
    </div>
    {(usesRooms||floors.length>0)&&<div className="flex flex-wrap gap-2">{usesRooms&&<label className="min-w-0 flex-1 text-sm sm:max-w-xs">Помещение<select className={field+' mt-1'} value={room} onChange={e=>setRoom(e.target.value)}><option value="">Все помещения</option>{rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}{floors.length>0&&<label className="min-w-0 flex-1 text-sm sm:max-w-xs">Этаж<select className={field+' mt-1'} value={floor} onChange={e=>setFloor(e.target.value)}><option value="">Все этажи</option>{floors.map(f=><option key={f} value={f}>{f}</option>)}</select></label>}</div>}
    {canEdit&&adding&&<form className="space-y-2" onSubmit={async e=>{e.preventDefault();setBusy(true);try{const id=await addDrawingType(project.id,name,customRooms);setCustom(old=>[...old.filter(t=>t.id!==id),{id,name:name.trim(),uses_rooms:customRooms}]);setType(id);setRoom('');setName('');setAdding(false);}catch{toast.error('Не удалось добавить тип');}finally{setBusy(false);}}}><div className="flex flex-wrap gap-2"><input className={field+' sm:w-auto sm:flex-1'} aria-label="Название типа чертежа" maxLength={120} required value={name} onChange={e=>setName(e.target.value)}/><button disabled={busy||!name.trim()} className="min-h-[44px] rounded-lg border px-3">Добавить</button><button type="button" className="min-h-[44px] px-3" onClick={()=>setAdding(false)}>Отмена</button></div><label className="inline-flex items-center gap-2 min-h-[44px] text-sm"><input type="checkbox" checked={customRooms} onChange={e=>setCustomRooms(e.target.checked)}/>Относится к помещениям</label></form>}
    {canEdit&&<details className="text-sm"><summary className="cursor-pointer list-none w-full sm:w-auto flex sm:inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg bg-brand-50 border border-brand-300 text-brand-900"><Plus size={17}/>Добавить чертежи</summary><div className="pt-2 space-y-2">
      <label className="block">Тип чертежа<select className={field+' mt-1'} value={uploadType} onChange={e=>{setUploadType(e.target.value);if(!drawingUsesRooms(e.target.value,custom))setUploadRooms([]);}}>{typeOptions}</select></label>
      {drawingUsesRooms(uploadType,custom)&&<div><p>Помещения в файле</p>{roomChoices(uploadRooms,setUploadRooms)}{!rooms.length&&<p className="text-xs text-brand-500">Помещения пока не добавлены в проект.</p>}</div>}
      <details><summary className="cursor-pointer min-h-[36px] text-brand-500">{uploadFloor?'Этаж: '+uploadFloor:'Указать этаж (необязательно)'}</summary><input className={field} aria-label="Этаж чертежа" placeholder="Например, 1 этаж" maxLength={60} value={uploadFloor} onChange={e=>setUploadFloor(e.target.value)}/></details>
      <FileUploader disabled={!ready||!uploadType} onUpload={async uploads=>{await onUpload(uploads,{typeKey:uploadType==='__none__'?null:uploadType,roomIds:drawingUsesRooms(uploadType,custom)?uploadRooms:[],floorLabel:uploadFloor.trim()||null});setRevision(n=>n+1);}}/>
    </div></details>}
    <label className="block min-w-0 text-sm">Поиск<div className="relative mt-1.5"><Search size={16} className="absolute left-3 top-3.5 text-brand-400"/><input className={field+' pl-9'} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Найти чертёж"/></div></label>
    {!ready?<ContentSkeleton kind="materials" label="Загрузка чертежей"/>:filtered.length===0?<div className="py-6 text-center text-brand-500"><FolderOpen className="mx-auto mb-2"/><p>{!files.length?'Чертежи пока не добавлены':query.trim()||room||floor?'Ничего не найдено':'В этом разделе пока нет чертежей'}</p>{files.length>0&&<button type="button" className="min-h-[44px] underline text-sm" onClick={reset}>Сбросить фильтры</button>}</div>:<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{filtered.map(f=>{
      const meta=classification(f),edit=editing===f.id;
      return <div key={f.id} className="min-w-0"><MaterialReviewCard file={f} onOpen={()=>onOpen(f)} onDelete={onDelete&&getFileDeletionMode(currentUser)!=='hidden'?()=>onDelete(f.id):undefined}/>
        <p className="mt-2 text-xs text-brand-500 break-words">{types.find(t=>t.id===meta.type_key)?.name||(meta.type_key==='register'?'Прежний тип — назначьте другой':'Без категории')}{meta.floor_label?' · '+meta.floor_label:''}{drawingUsesRooms(meta.type_key,custom)&&meta.room_ids.length?' · '+meta.room_ids.map(id=>rooms.find(r=>r.id===id)?.name||'Помещение недоступно').join(', '):''}</p>
        {canEdit&&<button className="min-h-[44px] text-sm text-brand-600" onClick={()=>{setEditing(edit?null:f.id);setSelection({typeKey:meta.type_key,roomIds:meta.room_ids,floorLabel:meta.floor_label||null});}}>Классификация</button>}
        {canEdit&&edit&&<div className="space-y-2 border-t border-brand-200 pt-2"><label className="block text-sm">Тип чертежа<select className={field+' mt-1'} value={selection.typeKey==='register'?'':selection.typeKey||'__none__'} onChange={e=>setSelection(s=>({...s,typeKey:e.target.value==='__none__'?null:e.target.value}))}>{typeOptions}</select></label>{drawingUsesRooms(selection.typeKey,custom)&&roomChoices(selection.roomIds,ids=>setSelection(s=>({...s,roomIds:ids})))}<label className="block text-sm">Этаж (необязательно)<input className={field+' mt-1'} maxLength={60} placeholder="Например, 1 этаж" value={selection.floorLabel||''} onChange={e=>setSelection(s=>({...s,floorLabel:e.target.value}))}/></label><div className="flex gap-2"><button disabled={busy} className="min-h-[44px] rounded-lg border px-3" onClick={()=>void save()}>Сохранить</button><button disabled={busy} className="min-h-[44px] px-3" onClick={()=>setEditing(null)}><X size={16}/><span className="sr-only">Отмена</span></button></div></div>}
      </div>;
    })}</div>}
  </section>;
}
