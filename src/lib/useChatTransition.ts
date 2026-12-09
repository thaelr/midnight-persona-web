import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {useReducedMotion} from 'motion/react';
import {chatTransition,chatTransitionEasing,chatTransitionTiming} from './motion';

type Route={section:'characters'|'chats'|'profile';character:number|null;chat:string|null;access?:true};
function readRoute():Route{
 const [section,id]=location.hash.slice(1).split('/');
 if(section==='character')return {section:'characters',character:Number(id)||null,chat:null};
 if(section==='chats')return {section:'chats',character:null,chat:id||null};
 return {section:section==='profile'?'profile':'characters',character:null,chat:null,...(location.hash==='#profile/access'?{access:true as const}:{})};
}
type ChatEntry={route:Route|null;atSwap:boolean;origin?:string;hash?:string;isAccountCurrent?:()=>boolean};
type ChatSequence={ui:Animation[];timers:number[];cancels:(()=>void)[];holds:HTMLElement[];raf:number;entry?:ChatEntry;reveal?:{ready:boolean;begin?:()=>void}};
const worldLayer=()=>document.getElementById('ambient-backdrop');
const worldState=()=>{
 const el=worldLayer();
 if(!el)return{blur:0,opacity:1};
 const style=getComputedStyle(el);
 return{blur:Number(/blur\(([\d.]+)px\)/.exec(style.filter)?.[1]??0),opacity:Number(style.opacity)||0};
};
/** Everything that fades with the screen, never an ancestor of the local progressive blur. */
const transitionLayers=()=>{
 const detail=Boolean(document.querySelector('.catalog-detail'));
 const selectors=detail?['.detail-gallery-block','.detail-modes','.detail-bio']:['.view-container','.app-content.profile'];
 return [...selectors.flatMap(selector=>Array.from(document.querySelectorAll<HTMLElement>(selector))),...Array.from(document.querySelectorAll<HTMLElement>('.app-header,.main-nav'))].filter(el=>!el.closest('[hidden]'));
};
const restoreLocalBlur=()=>{
 const detail=document.querySelector<HTMLElement>('.catalog-detail');
 detail?.style.removeProperty('--detail-blur');
 detail?.style.removeProperty('--detail-dim');
};
const progressOf=(animation?:Animation)=>animation?.effect?.getComputedTiming().progress??1;

function cancelSequence(seq:ChatSequence){
 seq.timers.forEach(clearTimeout);
 if(seq.raf)cancelAnimationFrame(seq.raf);
 seq.cancels.forEach(cancel=>cancel());
 seq.ui.forEach(animation=>animation.cancel());
}

export function useChatTransition(ready:boolean,preloadChat:()=>void){
 const [route,setRoute]=useState(readRoute);
 const [destination,setDestination]=useState(readRoute);
 const sequence=useRef<ChatSequence|null>(null);
 // World animations outlive a sequence: an entered chat keeps the world hidden.
 const worldAnims=useRef<Animation[]>([]);
 const displayedRoute=useRef(route);
 const [transitioning,setTransitioning]=useState(false);
 const [waitingForChat,setWaitingForChat]=useState(false);
 // The world stays hidden until the resumed video has decoded a frame.
 const revealWorld=useCallback(()=>{const reveal=sequence.current?.reveal;if(!reveal)return;reveal.ready=true;reveal.begin?.();},[]);
 const clearWorld=()=>{worldAnims.current.forEach(animation=>animation.cancel());worldAnims.current=[];};
 const stopTransition=(restore=true)=>{
  const current=sequence.current;
  if(current){
   sequence.current=null;
   cancelSequence(current);
   current.holds.forEach(el=>{el.style.opacity='';});
  }
  clearWorld();
  if(restore){
   const world=worldLayer();
   world?.style.removeProperty('filter');
   world?.style.removeProperty('opacity');
   restoreLocalBlur();
   setWaitingForChat(false);
  }
 };
 const finishTransition=(seq:ChatSequence,keepWorld:boolean)=>{
  if(sequence.current!==seq)return;
  sequence.current=null;
  cancelSequence(seq);
  if(!keepWorld)clearWorld();
  seq.holds.forEach(el=>{el.style.opacity='';});
  restoreLocalBlur();
  setTransitioning(false);
 };
 /** The local blur yields to the growing global blur instead of stacking on it. */
 const followLocalBlur=(seq:ChatSequence,dimProgress:()=>number)=>{
  const detail=document.querySelector<HTMLElement>('.catalog-detail');
  if(!detail)return;
  const initial=parseFloat(getComputedStyle(detail).getPropertyValue('--detail-blur'))||0;
  const dim=parseFloat(getComputedStyle(detail).getPropertyValue('--detail-dim'))||0;
  if(!initial)return;
  const tick=()=>{
   seq.raf=0;
   if(sequence.current!==seq)return;
   const node=document.querySelector<HTMLElement>('.catalog-detail');
   if(!node)return;
   const {blur}=worldState();
   node.style.setProperty('--detail-blur',`${Math.sqrt(Math.max(0,initial*initial-blur*blur)).toFixed(2)}px`);
   node.style.setProperty('--detail-dim',`${(dim*Math.min(1,Math.max(0,dimProgress()))).toFixed(2)}%`);
   seq.raf=requestAnimationFrame(tick);
  };
  tick();
 };
 const revealChat=(seq:ChatSequence)=>{
  const deadline=performance.now()+600;
  let frame=0,held:HTMLElement|null=null;
  seq.cancels.push(()=>cancelAnimationFrame(frame));
  const step=()=>{
   if(sequence.current!==seq)return;
   const layer=document.querySelector<HTMLElement>('.app-content.chats > .view-container:not([hidden])');
   if(layer&&!held){held=layer;layer.style.opacity='0';seq.holds.push(layer);}
   // The chat mounts on its own timer; its composition may still be suspended.
   if(held&&(document.querySelector('.chat-shell')||performance.now()>deadline)){
    held.style.opacity='';
    const animation=held.animate([{opacity:0},{opacity:1}],{duration:chatTransition.uiFade,easing:chatTransitionEasing.opacity,fill:'both'});
    seq.ui.push(animation);
    void animation.finished.then(()=>finishTransition(seq,true)).catch(()=>{});
    return;
   }
   if(!held&&performance.now()>deadline){finishTransition(seq,true);return;}
   frame=requestAnimationFrame(step);
  };
  step();
 };
 const beginReveal=(seq:ChatSequence,targets:HTMLElement[],holds:Animation[],frozen:{blur:number;opacity:number})=>{
  if(sequence.current!==seq)return undefined;
  holds.forEach(animation=>animation.cancel());
  const world=worldLayer();
  if(world){
   worldAnims.current.push(world.animate([{filter:`blur(${frozen.blur}px)`},{filter:'blur(0px)'}],{duration:chatTransitionTiming.exit.blur[1],easing:chatTransitionEasing.blurReverse,fill:'forwards'}));
   worldAnims.current.push(world.animate([{opacity:frozen.opacity},{opacity:1}],{duration:chatTransitionTiming.exit.world[1],easing:chatTransitionEasing.opacity,fill:'forwards'}));
   world.style.removeProperty('filter');
   world.style.removeProperty('opacity');
  }
  const [delay,end]=chatTransitionTiming.exit.reveal;
  const reveal=targets.map(el=>{
   const animation=el.animate([{opacity:0},{opacity:1}],{duration:end-delay,delay,easing:chatTransitionEasing.opacity,fill:'both'});
   seq.ui.push(animation);
   return animation;
  });
  if(reveal.length)void reveal[0].finished.then(()=>finishTransition(seq,false)).catch(()=>{});
  else seq.timers.push(window.setTimeout(()=>finishTransition(seq,false),end));
  return reveal[0];
 };
 const reduceMotion=useReducedMotion()??false;
 const nav=useCallback((hash:string)=>{location.hash=hash;},[]);
 const showRoute=(next:Route)=>{displayedRoute.current=next;setRoute(next);};
 const cancelOpening=(seq:ChatSequence)=>{
  if(sequence.current!==seq)return;
  const entry=seq.entry;
  if(entry?.origin!==undefined&&entry.hash===location.hash){
   history.replaceState(history.state,'',entry.origin||location.pathname+location.search);
   setDestination(readRoute());
  }
  stopTransition();setTransitioning(false);
 };
 const swapChat=(seq:ChatSequence)=>{
  if(sequence.current!==seq||!seq.entry)return;
  const entry=seq.entry;
  if(entry.isAccountCurrent?.()===false){cancelOpening(seq);return;}
  entry.atSwap=true;
  if(!entry.route){
   if(entry.origin!==location.hash)return;
   if(entry.hash)nav(entry.hash);
   else setWaitingForChat(true);
   return;
  }
  if(entry.hash&&entry.hash!==location.hash)return;
  seq.entry=undefined;
  const next=entry.route;
  flushSync(()=>{setWaitingForChat(false);showRoute(next);});
  revealChat(seq);
 };
 const startTransition=(next:Route|null)=>{
  const entering=next===null||Boolean(next.chat);
  const seq:ChatSequence={ui:[],timers:[],cancels:[],holds:[],raf:0};
  if(entering){
   seq.entry={route:next,atSwap:reduceMotion,origin:next===null?location.hash:undefined};
   preloadChat();
  }
  if(reduceMotion){
   sequence.current=seq;
   return seq;
  }
  const interrupted=Boolean(sequence.current);
  const measured=worldState();
  // A fully opened conversation already hides the world behind the app; keep it
  // hidden instead of flashing the paused frame on the way out.
  const frozen=entering||interrupted?measured:{blur:chatTransition.blur,opacity:0};
  const layers=transitionLayers().map(el=>({el,opacity:Number(getComputedStyle(el).opacity)||0}));
  const world=worldLayer();
  if(world){world.style.filter=`blur(${frozen.blur}px)`;world.style.opacity=String(frozen.opacity);}
  stopTransition(false);
  sequence.current=seq;
  setTransitioning(true);
  const outgoing=layers.map(({el,opacity})=>{
   const animation=el.animate([{opacity},{opacity:0}],{duration:chatTransition.uiFade,easing:chatTransitionEasing.opacity,fill:'forwards'});
   seq.ui.push(animation);
   return animation;
  });
  if(entering){
   if(world){
    worldAnims.current.push(world.animate([{filter:`blur(${frozen.blur}px)`},{filter:`blur(${chatTransition.blur}px)`}],{duration:chatTransitionTiming.enter.blur[1],easing:chatTransitionEasing.blur,fill:'forwards'}));
    worldAnims.current.push(world.animate([{opacity:frozen.opacity},{opacity:0}],{duration:chatTransitionTiming.enter.world[1]-chatTransitionTiming.enter.world[0],delay:chatTransitionTiming.enter.world[0],easing:chatTransitionEasing.opacity,fill:'forwards'}));
    world.style.removeProperty('filter');
    world.style.removeProperty('opacity');
   }
   followLocalBlur(seq,()=>1-progressOf(outgoing[0]));
   seq.timers.push(window.setTimeout(()=>swapChat(seq),chatTransitionTiming.enter.swap));
  } else if(next){
   seq.timers.push(window.setTimeout(()=>{
    if(sequence.current!==seq)return;
    const readiness:NonNullable<ChatSequence['reveal']>={ready:false};
    seq.reveal=readiness;
    flushSync(()=>showRoute(next));
    if(sequence.current!==seq)return;
    const targets=transitionLayers();
    const holds=targets.map(el=>{
     const animation=el.animate([{opacity:0},{opacity:0}],{duration:1,fill:'both'});
     seq.ui.push(animation);
     return animation;
    });
    let reveal:Animation|undefined;
    followLocalBlur(seq,()=>reveal?progressOf(reveal):0);
    const begin=()=>{
     if(sequence.current!==seq||seq.reveal!==readiness)return;
     seq.reveal=undefined;
     reveal=beginReveal(seq,targets,holds,frozen);
    };
    readiness.begin=begin;
    if(readiness.ready)begin();
    // A stalled first frame must not hold the world closed forever.
    else seq.timers.push(window.setTimeout(begin,2000));
   },chatTransitionTiming.exit.swap));
  }
  return seq;
 };
 useEffect(()=>{
  const handler=(event:HashChangeEvent)=>{
   const entry=sequence.current?.entry;
   if(entry?.origin!==undefined&&new URL(event.newURL).hash!==entry.hash){
    stopTransition();
    setTransitioning(false);
   }
   setDestination(readRoute());
  };
  window.addEventListener('hashchange',handler);
  return()=>window.removeEventListener('hashchange',handler);
 },[]);
 useLayoutEffect(()=>{
  const current=sequence.current;
  const entry=current?.entry;
  if(current&&entry?.origin!==undefined&&(!ready||entry.isAccountCurrent?.()===false)){
   cancelOpening(current);
   return;
  }
  if(ready&&current&&entry?.origin!==undefined&&entry.hash&&entry.hash===location.hash&&destination.chat){
   if(reduceMotion){current.entry=undefined;stopTransition();setTransitioning(false);showRoute(destination);}
   else{
    entry.route=destination;
    if(entry.atSwap)current.timers.push(window.setTimeout(()=>swapChat(current),0));
   }
   return;
  }
  if(!ready||reduceMotion||Boolean(displayedRoute.current.chat)===Boolean(destination.chat)){
   stopTransition();
   setTransitioning(false);
   showRoute(destination);
   return;
  }
  startTransition(destination);
 },[destination,ready,reduceMotion]);
 useEffect(()=>()=>{stopTransition(false);},[]);
 const beginChatOpening=(isAccountCurrent:()=>boolean)=>{
   if(!ready||sequence.current||displayedRoute.current.chat)return;
   const seq=startTransition(null);
   const entry=seq.entry!;
   entry.isAccountCurrent=isAccountCurrent;
   const isCurrent=()=>sequence.current===seq&&location.hash===entry.origin&&isAccountCurrent();
   return {
    isCurrent,
    confirm(code:string){
     if(!isCurrent())return;
     entry.hash='#chats/'+code;
     if(entry.atSwap)nav(entry.hash);
    },
    cancel:()=>cancelOpening(seq),
   };
 };
 const resumeRoute=(hash:string)=>{
   if(location.hash==='#'+hash && displayedRoute.current.chat===readRoute().chat)return;
   location.hash=hash;
   const next=readRoute();
   stopTransition();setTransitioning(false);displayedRoute.current=next;setDestination(next);setRoute(next);
 };
 return {route,nav,resumeRoute,beginChatOpening,transitioning,waitingForChat,reduceMotion,revealWorld};
}
