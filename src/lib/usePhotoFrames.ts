import {useEffect,useLayoutEffect,useRef,useState} from 'react';

export type PhotoCandidate<T>={id:string;url:string;info:T};
type Frame<T>=PhotoCandidate<T>&{image:HTMLImageElement;key:number};
type Layers<T>={
 current?:Frame<T>;
 previous?:Frame<T>&{filter:string};
 motion?:'first'|'switch';
};
type WaitPhase='blur'|'star'|null;
const reducedMotionQuery='(prefers-reduced-motion: reduce)';

export function usePhotoFrames<T>(candidate:PhotoCandidate<T>|null,enabled:boolean,waitingForRequest:boolean,
 allowed:(frame:PhotoCandidate<T>)=>boolean,onError:()=>void){
 const [layers,setLayers]=useState<Layers<T>>({});
 const [phase,setPhase]=useState<WaitPhase>(null);
 const [failed,setFailed]=useState<string|null>(null);
 const [retry,setRetry]=useState(0);
 const serial=useRef(0);
 const live=useRef({candidate,allowed,onError});
 live.current={candidate,allowed,onError};
 const snapshot=useRef<{id:string;info:T}|undefined>(undefined);
 const current=layers.current&&allowed(layers.current)?layers.current:undefined;
 const previous=layers.previous&&allowed(layers.previous)?layers.previous:undefined;
 const id=candidate?.id,url=candidate?.url;
 const key=id&&url?JSON.stringify([id,url]):null;
 const decoding=Boolean(enabled&&key&&key!==failed&&(id!==current?.id||url!==current?.url));
 const waiting=enabled&&(waitingForRequest||(decoding&&id!==current?.id));

 useLayoutEffect(()=>{
  if(candidate&&current?.id===candidate.id)snapshot.current={id:candidate.id,info:candidate.info};
 });
 useLayoutEffect(()=>{
  const motion=key&&current?layers.motion:undefined;
  const retained=motion?previous:undefined;
  if(current===layers.current&&retained===layers.previous&&motion===layers.motion)return;
  setLayers({current,previous:retained,motion});
 },[key,current,previous,layers]);
 useEffect(()=>{
  if(!decoding||!id||!url)return;
  const image=new Image();
  let active=true;
  let committed=false;
  image.src=url;
  void image.decode().then(()=>{
   const latest=live.current;
   const next=latest.candidate;
   if(!active||next?.id!==id||next.url!==url||!latest.allowed(next))return;
   const old=current&&latest.allowed(current)?current:undefined;
   const changed=old?.id!==id;
   const reduced=matchMedia(reducedMotionQuery).matches;
   const filter=old?.image.isConnected?getComputedStyle(old.image).filter:'none';
   const frame={...next,image,key:++serial.current};
   committed=true;
   setFailed(null);
   setLayers({current:frame,
    previous:old&&changed&&!reduced?{...old,filter}:undefined,
    motion:changed&&!reduced?(old?'switch':'first'):undefined});
  }).catch(()=>{
   if(!active||live.current.candidate?.id!==id||live.current.candidate.url!==url)return;
   setFailed(key);live.current.onError();
  });
  return ()=>{active=false;if(!committed)image.removeAttribute('src');};
 },[decoding,id,url,retry]);

 useEffect(()=>{
  if(!waiting)return;
  const blur=window.setTimeout(()=>setPhase('blur'),150);
  const star=window.setTimeout(()=>setPhase('star'),800);
  return ()=>{window.clearTimeout(blur);window.clearTimeout(star);setPhase(null);};
 },[waiting]);
 useEffect(()=>{
  const preference=matchMedia(reducedMotionQuery);
  const finishIfReduced=()=>{
   if(preference.matches)setLayers(value=>value.motion?{current:value.current}:value);
  };
  preference.addEventListener('change',finishIfReduced);
  return ()=>preference.removeEventListener('change',finishIfReduced);
 },[]);

 const finish=(key:number)=>setLayers(value=>value.current?.key===key?{current:value.current}:value);
 const retryPhoto=()=>{setFailed(null);setRetry(value=>value+1);};
 const info=current&&candidate?.id===current.id?candidate.info:current&&snapshot.current?.id===current.id
  ?snapshot.current.info:current?.info;
 return {current,previous,info,waiting,failed:Boolean(key&&key===failed),phase:waiting?phase:null,motion:layers.motion,finish,retryPhoto};
}
