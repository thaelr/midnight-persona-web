import {useEffect,useRef,useState} from 'react';
export function observeViewport(element:Element,onVisibility:IntersectionObserverCallback,options?:IntersectionObserverInit){
 if(typeof IntersectionObserver==='undefined')return;
 const observer=new IntersectionObserver(onVisibility,options);
 observer.observe(element);
 return observer;
}

/** Do not resolve private media or issue panel GETs for a long offscreen history. */
export function useNearViewport(){
 const ref=useRef<HTMLDivElement>(null),[near,setNear]=useState(typeof IntersectionObserver==='undefined');
 useEffect(()=>{
  if(near||!ref.current)return;
  const observer=observeViewport(ref.current,(entries,source)=>{
   if(entries.some(e=>e.isIntersecting)){setNear(true);source.disconnect();}
  },{rootMargin:'250px'});
  return ()=>observer?.disconnect();
 },[near]);
 return {ref,near};
}
