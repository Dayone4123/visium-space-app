import React from 'react';

// Presentational only; the actual data sources own loading and error states.
export const SkeletonBlock = ({className='',style}:{className?:string;style?:React.CSSProperties}) =>
  <span aria-hidden="true" className={'vz-skeleton-block '+className} style={style}/>;
export const MediaSkeleton = ({label='Загрузка изображения',className='',page=false,dark=false}:{label?:string;className?:string;page?:boolean;dark?:boolean}) =>
  <span role="status" aria-label={label} className={'vz-skeleton-media pointer-events-none '+(dark?'vz-skeleton-dark ':'')+className}>
    <SkeletonBlock className={page?'vz-skeleton-sheet':'w-full h-full rounded-none'}/>
  </span>;
type Kind='projects'|'materials'|'products'|'rows'|'brief'|'analytics'|'project';
export function ContentSkeleton({kind,label,count,heading=false,className=''}:{kind:Kind;label:string;count?:number;heading?:boolean;className?:string}){
 const n=count??(kind==='rows'?5:kind==='brief'?3:4);
 const line=(width:string,height=12)=><SkeletonBlock style={{width,height}} className="rounded-full"/>;
 const rows=Array.from({length:n},(_,i)=>i);
 return <div role="status" aria-label={label} className={'vz-content-skeleton '+className}>
  <div aria-hidden="true">
   {heading&&<div className="mb-5 space-y-3">{line('54%',24)}{line('78%',12)}</div>}
   {kind==='projects'?<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">{rows.map(i=><div key={i} className="vz-skeleton-project">
    <SkeletonBlock className="h-52 w-full rounded-none"/>
    <div className="vz-skeleton-project-copy"><div className="grid grid-cols-2 gap-4 pb-4 border-b" style={{borderColor:'var(--vz-line,#e8e3dd)'}}>{[0,1].map(j=><div key={j} className="space-y-2">{line('55%',10)}{line('80%',15)}</div>)}</div>
    <div className="flex items-center gap-3 pt-4"><SkeletonBlock className="w-10 h-10 shrink-0 rounded-full"/><div className="flex-1 min-w-0 space-y-2">{line('65%')}{line('85%',10)}</div></div></div>
   </div>)}</div>:
   kind==='materials'||kind==='products'?<div className={kind==='materials'?'grid grid-cols-2 xl:grid-cols-3 gap-4':'grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3'}>{rows.map(i=><div key={i} className="min-w-0 space-y-2"><SkeletonBlock className="w-full aspect-[4/3] rounded-xl"/>{line(i%2?'78%':'90%',14)}{line('48%',12)}{kind==='products'&&line('75%',10)}</div>)}</div>:
   kind==='rows'?<div className="space-y-2">{rows.map(i=><div key={i} className="vz-skeleton-row"><SkeletonBlock className="w-10 h-10 rounded-full shrink-0"/><div className="flex-1 min-w-0 space-y-2">{line(i%2?'62%':'76%',13)}{line('48%',10)}</div>{line('15%',12)}</div>)}</div>:
   kind==='brief'?<div className="max-w-[860px] mx-auto space-y-4"><div className="vz-skeleton-panel space-y-3">{line('48%',25)}{line('35%')}{line('100%',5)}{line('90%')}{line('65%')}{line('44%',40)}</div>{rows.map(i=><div key={i} className="space-y-2">{line('70%',16)}<div className="grid grid-cols-2 gap-2">{[0,1,2,3].map(j=><span key={j} aria-hidden="true" className="vz-skeleton-block h-11 rounded-xl"/>)}</div></div>)}</div>:
   kind==='analytics'?<div className="space-y-4"><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{rows.map(i=><div key={i} className="vz-skeleton-panel space-y-3">{line('75%',12)}{line('48%',28)}{line('60%',10)}</div>)}</div><div className="vz-skeleton-panel space-y-4">{line('48%',18)}<div className="flex items-end gap-3 h-40">{[35,60,45,80,54,94,71].map((h,i)=><span key={i} aria-hidden="true" className="vz-skeleton-block flex-1 rounded-md" style={{height:h+'%'}}/>)}</div></div></div>:
   <div className="space-y-4"><div className="flex items-center gap-3"><SkeletonBlock className="h-10 w-10 rounded-xl"/>{line('64%',20)}</div><SkeletonBlock className="w-full h-40 md:h-56 rounded-2xl"/><div className="grid grid-cols-2 gap-3">{rows.map(i=><div key={i} className="vz-skeleton-panel space-y-3">{line('68%',14)}{line('48%',20)}</div>)}</div></div>}
  </div>
 </div>;
}
