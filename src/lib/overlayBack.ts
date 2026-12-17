import {useEffect,useRef} from 'react';

function overlayPath(state:Record<string,unknown>|null):string[]{
 return Array.isArray(state?.mpOverlayPath)?state.mpOverlayPath.filter((value):value is string=>typeof value==='string'):typeof state?.mpOverlay==='string'?[state.mpOverlay]:[];
}
function closingPath(state:Record<string,unknown>|null):string[]{
 return Array.isArray(state?.mpOverlayClosing)?state.mpOverlayClosing.filter((value):value is string=>typeof value==='string'):[];
}

/** Give each transient overlay one history entry, including nested/replaced overlays. */
export function useOverlayBack(open:boolean,onClose:()=>void,restoreKey?:string){
 const close=useRef(onClose);close.current=onClose;
 const state=useRef({marker:'',generation:0});
 const afterBack=useRef<(()=>void)|null>(null);
 useEffect(()=>{
  if(!open)return;
  const local=state.current,generation=++local.generation;
  if(!local.marker)local.marker=restoreKey??crypto.randomUUID();
  const marker=local.marker,current=history.state;
  const path=overlayPath(current),closing=closingPath(current);
  if(path.at(-1)===marker||(restoreKey&&path.includes(marker))){
   // On reload a restored parent can already have a child entry above it.
   history.replaceState({...current,mpOverlayClosing:closing.filter(value=>value!==marker)},'',location.href);
  }else if(closing.includes(path.at(-1)??'')){
   // A same-commit replacement (for example offer -> purchase) inherits the
   // outgoing entry instead of leaving a dead overlay in browser history.
   while(path.length&&closing.includes(path.at(-1)!))path.pop();
   history.replaceState({...current,mpOverlay:marker,mpOverlayPath:[...path,marker],mpOverlayClosing:closing.filter(value=>path.includes(value))},'',location.href);
  }else history.pushState({...current,mpOverlay:marker,mpOverlayPath:[...path,marker],mpOverlayClosing:closing},'',location.href);
  let consumed=false;
  const pop=()=>{
   // Back from a child returns to its still-open parent; it must not close it.
   if(consumed||overlayPath(history.state).includes(marker))return;
   consumed=true;local.marker='';
   const next=afterBack.current;afterBack.current=null;
   if(next)next();else close.current();
  };
  window.addEventListener('popstate',pop);
  return()=>{
   window.removeEventListener('popstate',pop);
   if(consumed)return;
   const current=history.state;
   if(overlayPath(current).includes(marker))history.replaceState({...current,mpOverlayClosing:[...closingPath(current),marker]},'',location.href);
   queueMicrotask(()=>{
    if(local.generation!==generation)return;
    const current=history.state;
    if(current?.mpOverlay===marker){
     const path=overlayPath(current),closing=closingPath(current);
     let count=0;
     // Unmounting an entire nested tree removes its entries in one traversal.
     for(let i=path.length-1;i>=0&&closing.includes(path[i]);i--)count++;
     if(count)history.go(-count);
    }
    local.marker='';
   });
  };
 },[open,restoreKey]);
 // Consume this overlay's entry before starting a browser navigation. Otherwise
 // its unmount cleanup can traverse history while an OAuth redirect is in flight.
 return (next:()=>void)=>{
  if(afterBack.current)return;
  if(!state.current.marker||history.state?.mpOverlay!==state.current.marker){next();return;}
  afterBack.current=next;history.back();
 };
}
