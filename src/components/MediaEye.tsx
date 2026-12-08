import {animate,mix} from 'motion';
import {motion,useMotionValue,useTransform} from 'motion/react';
import {useContext,useEffect,useId,useRef} from 'react';
import {observeViewport} from '../lib/nearViewport';
import {MediaConfirmationContext} from './InlineMediaAction';
import eye from './eye-morph.json';

type EyeVariant=keyof typeof eye.pupil;
const apertureAt=mix(eye.eyePath.closed,eye.eyePath.open);
const reducedQuery='(prefers-reduced-motion: reduce)';
const hoverQuery='(hover: hover)';
const threshold=.6;

function useMediaControlProgress<T extends Element>(identity:string,forcedOpen=false){
 const {openedEyes}=useContext(MediaConfirmationContext)!;
 const icon=useRef<T>(null);
 const progress=useMotionValue(matchMedia(reducedQuery).matches||
  (!matchMedia(hoverQuery).matches&&openedEyes.has(identity))?1:0);

 useEffect(()=>{
  const row=icon.current?.closest('button');
  if(!row)return;
  const hover=matchMedia(hoverQuery);
  const reduced=matchMedia(reducedQuery);
  let observer:IntersectionObserver|undefined;
  let timer:number|undefined;
  let animation:ReturnType<typeof animate>|undefined;
  let target=progress.get();

  const show=(value:number,immediate=false)=>{
   if(!immediate&&target===value)return;
   target=value;
   animation?.stop();
   if(immediate){progress.jump(value);return;}
   animation=animate(progress,value,{duration:(value?eye.durationMs.open:eye.durationMs.close)/1000,ease:'easeOut'});
  };
  const clearTimer=()=>{window.clearTimeout(timer);timer=undefined;};
  const stopWatching=()=>{clearTimer();observer?.disconnect();observer=undefined;};
  const interactive=(open:boolean)=>{if(hover.matches&&!reduced.matches)show(Number(forcedOpen||open));};
  const enter=()=>interactive(true);
  const leave=()=>interactive(row.matches(':focus-visible'));
  const focus=()=>interactive(row.matches(':hover,:focus-visible'));
  const blur=()=>interactive(row.matches(':hover'));
  const sync=()=>{
   stopWatching();
   if(reduced.matches){show(1,true);return;}
   if(forcedOpen){show(1);return;}
   if(hover.matches){show(Number(row.matches(':hover,:focus-visible')));return;}
   if(openedEyes.has(identity)){show(1,true);return;}
   show(0,true);
   if(document.hidden)return;
   const isVisible=(entry:IntersectionObserverEntry)=>entry.isIntersecting&&entry.intersectionRatio>=threshold;
   const onVisibility=(entries:IntersectionObserverEntry[])=>{
    for(const entry of entries){
     if(!isVisible(entry)){clearTimer();continue;}
     if(timer!==undefined)continue;
     timer=window.setTimeout(()=>{
      if(document.hidden){clearTimer();return;}
      const pending=observer?.takeRecords()??[];
      if(pending.some(record=>!isVisible(record))){onVisibility(pending);return;}
      const alreadyOpened=openedEyes.has(identity);
      openedEyes.add(identity);
      stopWatching();
      show(1,alreadyOpened);
     },1000);
    }
   };
   observer=observeViewport(row,onVisibility,{threshold});
   if(!observer)show(1,true);
  };

  row.addEventListener('pointerenter',enter);
  row.addEventListener('pointerleave',leave);
  row.addEventListener('focus',focus);
  row.addEventListener('blur',blur);
  hover.addEventListener('change',sync);
  reduced.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  sync();
  return ()=>{
   stopWatching();
   animation?.stop();
   row.removeEventListener('pointerenter',enter);
   row.removeEventListener('pointerleave',leave);
   row.removeEventListener('focus',focus);
   row.removeEventListener('blur',blur);
   hover.removeEventListener('change',sync);
   reduced.removeEventListener('change',sync);
   document.removeEventListener('visibilitychange',sync);
  };
 },[identity,openedEyes,progress,forcedOpen]);

 return {icon,progress};
}

export function MediaFlame({identity}:{identity:string}){
 const {icon,progress}=useMediaControlProgress<HTMLSpanElement>(identity);
 return <motion.span ref={icon} className="panel-flame" aria-hidden="true" style={{opacity:progress}}/>;
}

export function MediaEye({variant,identity,forcedOpen=false}:{variant:EyeVariant;identity:string;forcedOpen?:boolean}){
 const {icon,progress}=useMediaControlProgress<SVGSVGElement>(identity,forcedOpen);
 const maskId=useId();
 const aperture=useTransform(progress,apertureAt);
 const apertureOpacity=useTransform(progress,value=>Number(value>0));
 const lidOpacity=useTransform(progress,value=>variant==='intimate'?1-value:Number(value===0));

 return <svg ref={icon} className="panel-eye" data-eye={variant} viewBox={eye.viewBox} aria-hidden="true" focusable="false">
  <defs><mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="24" style={{maskType:'luminance'}}>
   <motion.path d={aperture} fill="white"/>
   {variant==='intimate'&&<path d={eye.pupil.intimate.cutoutPath} fill="black"/>}
  </mask></defs>
  {variant==='intimate'
   ?<motion.path d={aperture} fill="currentColor" mask={`url(#${maskId})`} opacity={apertureOpacity}/>
   :<>
    <motion.path d={aperture} fill="none" stroke="currentColor" strokeWidth={eye.strokeWidth} strokeLinejoin="miter" opacity={apertureOpacity}/>
    <g mask={`url(#${maskId})`} fill="currentColor">
     {variant==='photo'?<circle {...eye.pupil.photo}/>:<path d={eye.pupil.video.path}/>}
    </g>
   </>}
  <motion.path d={eye.closedLid} fill="none" stroke="currentColor" strokeWidth={eye.strokeWidth} strokeLinecap="round" opacity={lidOpacity}/>
 </svg>;
}
