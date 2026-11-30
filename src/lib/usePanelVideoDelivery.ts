import {useEffect,useRef,useState} from 'react';
import type {Gateway} from './gateway';
import {useCopy} from './localization';
import type {VideoDelivery} from './types';

type Slide={kind:'source-photo'|'video';delivery:VideoDelivery};
export const pendingDelivery=(d:VideoDelivery)=>d.status==='queued'||d.status==='sending';
const alternate=(d:VideoDelivery)=>d.same_photo===false||Boolean(d.source_photo_uuid&&d.source_photo_uuid!==d.requested_photo_uuid);
const at=(date:string|null|undefined)=>date?Date.parse(date):0;

export function usePanelVideoDelivery(gateway:Gateway, deliveries:VideoDelivery[], near:boolean, sceneId:string|null,
  onStatus:(status:string|null)=>void, onChanged:()=>void, onError:(error:string)=>void) {
 const t=useCopy(),latest=deliveries.at(-1);
 const [slide,setSlide]=useState<{id:string;kind:Slide['kind']}|null>(null);
 const [revealed,setRevealed]=useState<VideoDelivery|null>(null),[readyId,setReadyId]=useState<string|null>(null);
 const manual=useRef(false),sourceLoadedAt=useRef(0),watching=useRef<string|null>(null);
 const callbacks=useRef({onStatus,onChanged,onError});
 callbacks.current={onStatus,onChanged,onError};
 const select=(s:Slide|undefined)=>setSlide(s?{id:s.delivery.delivery_id,kind:s.kind}:null);
 useEffect(()=>{
  if(!near)return;
  const d=latest;
  let live=true,timer:number|undefined;
  const controller=new AbortController();
  manual.current=false;sourceLoadedAt.current=0;setRevealed(null);setReadyId(null);setSlide(null);
  if(!d)return;
  if(d.status==='delivered'){select({kind:'video',delivery:d});return;}
  if(!pendingDelivery(d) || (d.scene_session_id && d.scene_session_id!==sceneId))return;
  watching.current=d.delivery_id;
  const status=(message:string|null)=>{if(live&&!manual.current)callbacks.current.onStatus(message);};
  const wait=(fn:()=>void,delay:number)=>{timer=window.setTimeout(fn,Math.max(0,delay));};
  const finish=async()=>{
   try{const value=await gateway.videoDelivery(d.delivery_id,controller.signal);if(!live||value.delivery_id!==d.delivery_id)return;
    if(value.status==='delivered'){
     watching.current=null;setReadyId(d.delivery_id);status(null);if(!manual.current)select({kind:'video',delivery:d});callbacks.current.onChanged();
    }else if(pendingDelivery(value))wait(finish,1000);
    else {watching.current=null;status(null);callbacks.current.onError(t('Видео не удалось показать. Фотографии остались доступны.','The video could not be shown. Your photos are still available.'));}
   }catch{if(live)wait(finish,2000);}
  };
  const reveal=async()=>{
   try{
    const value=d.source_photo_url?d:await gateway.videoDelivery(d.delivery_id,controller.signal);
    if(!live||value.delivery_id!==d.delivery_id)return;
    if(!value.source_photo_url){if(pendingDelivery(value)){wait(reveal,1000);return;}void finish();return;}
    setRevealed(value);if(!manual.current)select({kind:'source-photo',delivery:d});
    status(t('Оживляем фото','Animating photo'));
    // A person browsing another slide should still be able to return to the completed delivery.
    const afterPhoto=()=>{if(!live)return;const start=sourceLoadedAt.current;
     if(!start&&!manual.current){wait(afterPhoto,100);return;}
     wait(finish,Math.max(at(d.ready_at),(start||Date.now())+5000)-Date.now());
    };afterPhoto();
   }catch{if(live)wait(reveal,2000);}
  };
  if(alternate(d)){status(t('Подготавливаем фото для оживления','Preparing a photo for animation'));wait(reveal,at(d.source_photo_reveal_at)-Date.now());}
  else {status(t('Оживляем фото','Animating photo'));wait(finish,at(d.ready_at)-Date.now());}
  return()=>{live=false;controller.abort();window.clearTimeout(timer);if(watching.current===d.delivery_id){watching.current=null;callbacks.current.onStatus(null);}};
 },[near,gateway,sceneId,latest?.delivery_id]);

 const slides:Slide[]=[];
 for(const delivery of deliveries){
  const isLatest=delivery.delivery_id===latest?.delivery_id;
  const isReady=(delivery.status==='delivered'&&watching.current!==delivery.delivery_id)||readyId===delivery.delivery_id;
  const source=isLatest&&revealed?.delivery_id===delivery.delivery_id?revealed:delivery;
  if(alternate(source)&&source.source_photo_url&&(isReady||(isLatest&&revealed?.delivery_id===delivery.delivery_id)))slides.push({kind:'source-photo',delivery:source});
  if(isReady)slides.push({kind:'video',delivery});
 }
 const navigateManually=()=>{manual.current=true;callbacks.current.onStatus(null);};
 const sourceLoaded=(id:string|undefined)=>{if(id && id===watching.current)sourceLoadedAt.current=Date.now();};
 return {slides,slide,select,navigateManually,sourceLoaded};
}
