import { useLayoutEffect, useRef } from 'react';

// The global header is an independent overlay. Content uses native scroll
// with a fixed initial top reserve; visibility never changes its geometry.
const CABINET_SCROLLERS = '.vz-cabinet-section,.vz-chat-list-pane,.vz-library-page';
const PROJECT_SCROLLER = '[data-project-scroll-container]';
const EDITABLE = 'input,textarea,select,[contenteditable="true"]';
const HIDE_DISTANCE = 56;
const SHOW_DISTANCE = 36;
const HEIGHT = 60;
const clamp = (v:number,min:number,max:number)=>Math.min(max,Math.max(min,v));

export function useAdaptiveCabinetHeader(enabled:boolean,screen:string,mode:'cabinet'|'project'='cabinet',paused=false) {
  const pausedRef=useRef(paused);
  pausedRef.current=paused;
  const showRef=useRef<(()=>void)|null>(null);
  useLayoutEffect(()=>{if(paused)showRef.current?.();},[paused]);

  useLayoutEffect(()=>{
    if(!enabled)return;
    const shell=document.querySelector<HTMLElement>('[data-app-shell="cabinet"]');
    const header=shell?.querySelector<HTMLElement>(':scope > .vz-header');
    if(!shell||!header)return;
    const mobile=window.matchMedia('(max-width:767px)');
    const reduced=window.matchMedia('(prefers-reduced-motion:reduce)');
    const originalInert=header.inert;
    const selectors=mode==='project'?PROJECT_SCROLLER:CABINET_SCROLLERS;
    const allowed=(el:HTMLElement)=>el.matches(selectors)&&(mode==='project'||!!el.closest('.vz-dashboard-content'));
    const active=()=>mobile.matches&&!reduced.matches;
    const readTop=(el:HTMLElement)=>clamp(el.scrollTop,0,Math.max(0,el.scrollHeight-el.clientHeight));
    let hidden=false,previous=0,direction=0,travel=0,armedFrame=0;
    let target:HTMLElement|null=null;

    const setHidden=(next:boolean)=>{
      if(hidden===next)return;
      hidden=next;
      travel=0;
      shell.dataset.vzHeaderHidden=String(next);
      shell.style.setProperty('--vz-header-reveal',next?'0px':HEIGHT+'px');
      header.inert=originalInert||next;
    };
    const show=()=>{direction=0;travel=0;setHidden(false);};
    showRef.current=show;
    const reset=()=>{
      cancelAnimationFrame(armedFrame);
      hidden=false;direction=0;travel=0;
      delete shell.dataset.vzHeaderSettling;
      if(active()){
        shell.dataset.vzAutoHeader=mode;
        shell.dataset.vzHeaderHidden='false';
        shell.style.setProperty('--vz-header-reveal',HEIGHT+'px');
        header.inert=originalInert;
        target=Array.from(shell.querySelectorAll<HTMLElement>(selectors)).find(allowed)??null;
        previous=target?readTop(target):0;
        // Set the initial layout before arming transitions, including tab changes.
        armedFrame=requestAnimationFrame(()=>{
          armedFrame=requestAnimationFrame(()=>{if(active())shell.dataset.vzHeaderSettling='true';});
        });
      }else{
        delete shell.dataset.vzAutoHeader;delete shell.dataset.vzHeaderHidden;
        shell.style.removeProperty('--vz-header-reveal');header.inert=originalInert;
        target=null;previous=0;
      }
    };
    reset();

    const protectedUI=()=>pausedRef.current||!!document.querySelector('[role="dialog"],[aria-modal="true"]')||
      !!header.querySelector('[aria-expanded="true"]')||header.contains(document.activeElement)||
      !!document.activeElement?.matches(EDITABLE);
    const onScroll=(event:Event)=>{
      const el=event.target;
      if(!active()||!(el instanceof HTMLElement)||!shell.contains(el)||!allowed(el))return;
      const y=readTop(el);
      if(target!==el){target=el;previous=y;direction=0;travel=0;return;}
      const delta=y-previous;previous=y;
      if(protectedUI()||y<=4){show();return;}
      if(!shell.dataset.vzHeaderSettling||Math.abs(delta)<1)return;
      const nextDirection=Math.sign(delta);
      if(direction!==nextDirection){direction=nextDirection;travel=0;}
      travel+=Math.abs(delta);
      if(!hidden&&direction>0&&y>=HIDE_DISTANCE&&travel>=HIDE_DISTANCE&&el.scrollHeight-el.clientHeight>=120){
        setHidden(true);
      }else if(hidden&&direction<0&&travel>=SHOW_DISTANCE){
        setHidden(false);
      }
    };
    const onFocus=(event:FocusEvent)=>{
      const el=event.target;
      if(el instanceof HTMLElement&&(el.matches(EDITABLE)||el.closest('[role="dialog"]')||header.contains(el)))show();
    };
    const onKey=(event:KeyboardEvent)=>{if(event.key==='Tab'||event.key==='Escape')show();};
    const observer=new MutationObserver(()=>{if(protectedUI())show();});
    observer.observe(header,{subtree:true,attributes:true,attributeFilter:['aria-expanded']});
    observer.observe(document.body,{childList:true});
    mobile.addEventListener('change',reset);reduced.addEventListener('change',reset);
    document.addEventListener('scroll',onScroll,{capture:true,passive:true});
    document.addEventListener('focusin',onFocus);
    document.addEventListener('keydown',onKey,true);
    return ()=>{
      cancelAnimationFrame(armedFrame);observer.disconnect();showRef.current=null;
      mobile.removeEventListener('change',reset);reduced.removeEventListener('change',reset);
      document.removeEventListener('scroll',onScroll,true);
      document.removeEventListener('focusin',onFocus);document.removeEventListener('keydown',onKey,true);
      delete shell.dataset.vzAutoHeader;delete shell.dataset.vzHeaderHidden;delete shell.dataset.vzHeaderSettling;
      shell.style.removeProperty('--vz-header-reveal');header.inert=originalInert;
    };
  },[enabled,screen,mode]);
}
