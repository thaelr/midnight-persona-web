import {useServerQuery} from './lib/queries';
import {PanelAccess} from './PanelAccess';
import type {PurchaseRequest} from './Account';
import './panel-access.css';
import {useNearViewport} from './lib/nearViewport';
import {useEffect,useRef,useState} from 'react';
import type {Gateway} from './lib/gateway';
import type {Gallery,PhotoPanel,VideoAvailability,VideoDelivery} from './lib/types';
import {safeUrl} from './lib/config';
import {useCopy} from './lib/localization';
import type {PhotoLightboxSource} from './PhotoLightbox';
import {ChatVideo} from './ChatVideo';
import {OpenArrow} from './components/ArrowButton';

type Slide={kind:'source-photo'|'video';delivery:VideoDelivery};
type Props={gateway:Gateway;chatCode:string;sceneSessionId:string|null;mediaId:string;anchor?:string;photoUrl?:string;text?:string;access?:Gallery['media'][number];gallery:Gallery['media'];deliveries:VideoDelivery[];storageScope:string|null;videoBusy:boolean;onVideoStatus:(message:string|null)=>void;onOpen:(id:string,url:string,source:PhotoLightboxSource)=>void;onUnlock:(id:string,sku:string)=>Promise<void>;onAnimate:(state:VideoAvailability)=>void;onPurchase:(request:PurchaseRequest)=>void;onChanged:()=>void};
const pending=(d:VideoDelivery)=>d.status==='queued'||d.status==='sending';
const alternate=(d:VideoDelivery)=>d.same_photo===false||Boolean(d.source_photo_uuid&&d.source_photo_uuid!==d.requested_photo_uuid);
const at=(date:string|null|undefined)=>date?Date.parse(date):0;

export function PhotoPanelCard(p:Props){
 const {ref,near}=useNearViewport(),t=useCopy();
 const [panel,setPanel]=useState<PhotoPanel|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [availability,setAvailability]=useState<VideoAvailability|null>(null);
 const [slide,setSlide]=useState<{id:string;kind:Slide['kind']}|null>(null);
 const [revealed,setRevealed]=useState<VideoDelivery|null>(null),[readyId,setReadyId]=useState<string|null>(null);
 const [positions,setPositions]=useState<Record<string,number>>({});
 const selectedId=panel?.media_id??p.mediaId,unlocked=panel?.unlocked??p.access?.unlocked??Boolean(p.photoUrl);
 const activePanel=Boolean(p.sceneSessionId&&(panel?.scene_session_id??p.access?.scene_session_id)===p.sceneSessionId);
 const latest=p.deliveries.at(-1);
 const generation=useRef(0),alive=useRef(true),authorized=useRef(p.access?.unlocked?p.mediaId:undefined);
 const props=useRef(p);props.current=p;
 const manual=useRef(false),sourceLoadedAt=useRef(0),requestIds=useRef<Record<string,string>>({});
 const watching=useRef<string|null>(null);
 const select=(s:Slide|undefined)=>setSlide(s?{id:s.delivery.delivery_id,kind:s.kind}:null);
 const remember=(value:PhotoPanel)=>{if(value.position!=null){const pos=value.position;setPositions(old=>old[value.media_id]===pos?old:{...old,[value.media_id]:pos});}};
 const accept=(value:PhotoPanel)=>{if(!alive.current)return;if(value.unlocked)authorized.current=value.media_id;remember(value);setPanel(value);setError('');};
 const reload=async(current?:string)=>{if(!p.anchor)return;const version=++generation.current;try{const result=await p.gateway.photoPanel(p.chatCode,p.anchor,current??authorized.current);if(version===generation.current)accept(result);}catch{if(alive.current&&version===generation.current)setError(t('Не удалось обновить фотопанель.','Could not refresh the photo panel.'));}};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;if(watching.current)props.current.onVideoStatus(null);};},[]);
 useEffect(()=>{if(near&&p.anchor&&p.access?.unlocked)void reload(latest?.requested_photo_uuid??p.mediaId);},[near,p.gateway,p.chatCode,p.anchor,p.mediaId,p.access?.unlocked,latest?.delivery_id,p.sceneSessionId]);
 useEffect(()=>{const target=panel?.offer?.media_id??(panel&&!panel.unlocked?panel.media_id:undefined);if(target&&p.gallery.some(m=>m.media_id===target&&m.unlocked))void reload(target);},[p.gallery]);

 // Resolve only previously animated positions. Ordinary ordering belongs to the panel API.
 const earlierAnchors=Array.from(new Set(p.deliveries.slice(0,-1).map(d=>d.requested_photo_uuid).filter((id):id is string=>!!id))).join(',');
 useEffect(()=>{let live=true;if(near&&p.anchor)for(const id of earlierAnchors.split(',').filter(Boolean)){
  if(positions[id]!=null||id===latest?.requested_photo_uuid)continue;
  void p.gateway.photoPanel(p.chatCode,p.anchor,id).then(value=>{if(live)remember(value);}).catch(()=>{});
 }return()=>{live=false;};},[earlierAnchors,near,p.gateway,p.chatCode,p.anchor]);

 useEffect(()=>{
  if(!latest||!near)return;
  const d=latest;
  let live=true,timer:number|undefined;
  manual.current=false;sourceLoadedAt.current=0;setRevealed(null);setReadyId(null);setSlide(null);
  if(d.status==='delivered'){select({kind:'video',delivery:d});return;}
  if(!pending(d))return;
  watching.current=d.delivery_id;
  const status=(message:string|null)=>{if(live&&!manual.current)props.current.onVideoStatus(message);};
  const wait=(fn:()=>void,delay:number)=>{timer=window.setTimeout(fn,Math.max(0,delay));};
  const finish=async()=>{
   try{const value=await p.gateway.videoDelivery(d.delivery_id);if(!live)return;
    if(value.status==='delivered'){
     watching.current=null;setReadyId(d.delivery_id);status(null);if(!manual.current)select({kind:'video',delivery:d});props.current.onChanged();
    }else if(pending(value))wait(finish,1000);
    else {watching.current=null;status(null);setError(t('Видео не удалось показать. Фотографии остались доступны.','The video could not be shown. Your photos are still available.'));}
   }catch{if(live)wait(finish,2000);}
  };
  const reveal=async()=>{
   try{
    const value=d.source_photo_url?d:await p.gateway.videoDelivery(d.delivery_id);
    if(!live)return;
    if(!value.source_photo_url){if(pending(value)){wait(reveal,1000);return;}void finish();return;}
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
  return()=>{live=false;window.clearTimeout(timer);if(watching.current===d.delivery_id){watching.current=null;props.current.onVideoStatus(null);}};
 },[near,p.gateway,latest?.delivery_id]);

 const slides:Slide[]=[];
 for(const delivery of p.deliveries){
  const isLatest=delivery.delivery_id===latest?.delivery_id;
  const isReady=(delivery.status==='delivered'&&watching.current!==delivery.delivery_id)||readyId===delivery.delivery_id;
  const source=isLatest&&revealed?.delivery_id===delivery.delivery_id?revealed:delivery;
  if(alternate(source)&&source.source_photo_url&&(isReady||(isLatest&&revealed?.delivery_id===delivery.delivery_id)))slides.push({kind:'source-photo',delivery:source});
  if(isReady)slides.push({kind:'video',delivery});
 }
 const extrasFor=(id:string)=>slides.filter(s=>s.delivery.requested_photo_uuid===id);
 const local=extrasFor(selectedId),index=local.findIndex(s=>s.delivery.delivery_id===slide?.id&&s.kind===slide.kind);
 const selected=local[index];
 useEffect(()=>{let live=true;setAvailability(null);
  if(near&&activePanel&&unlocked&&!selected&&!p.deliveries.some(pending))void p.gateway.videoAvailability(p.chatCode,selectedId).then(value=>{
   if(live&&value.media_id===selectedId&&value.scene_session_id===p.sceneSessionId)setAvailability(value);
  }).catch(()=>{});
  return()=>{live=false;};
 },[near,p.gateway,p.chatCode,p.sceneSessionId,activePanel,unlocked,selectedId,selected?.kind,latest?.delivery_id,latest?.status,p.gallery]);
 const serverAction=async(kind:'photo_prev'|'photo_next'|'photo_regen',fromId=authorized.current)=>{
  if(!p.anchor||busy||(kind==='photo_regen'&&!activePanel))return;setBusy(true);setError('');const version=++generation.current;
  try{
   if(panel&&!panel.unlocked&&kind==='photo_prev'&&authorized.current){const result=await p.gateway.photoPanel(p.chatCode,p.anchor,authorized.current);if(version===generation.current)accept(result);return;}
   const key=[p.storageScope??'mp','photo-action',p.chatCode,p.anchor,fromId??'',kind].join('.');
   let id:string|null=requestIds.current[key]??null;if(!id)try{id=sessionStorage.getItem(key);}catch{}if(!id){id=crypto.randomUUID();try{sessionStorage.setItem(key,id);}catch{}}requestIds.current[key]=id;
   const result=await p.gateway.photoPanelAction(p.chatCode,p.anchor,{client_message_id:id,action:kind,...(fromId?{current_media_id:fromId}:{})});
   if(version===generation.current){accept(result);select(kind==='photo_prev'?extrasFor(result.media_id).at(-1):undefined);delete requestIds.current[key];try{sessionStorage.removeItem(key);}catch{}p.onChanged();}
  }catch{if(alive.current&&version===generation.current)setError(t('Действие не подтверждено. Повтор использует тот же запрос.','The action is unconfirmed. Retrying uses the same request.'));}
  finally{if(alive.current)setBusy(false);}
 };
 const action=(kind:'photo_prev'|'photo_next'|'photo_regen')=>{
  manual.current=true;p.onVideoStatus(null);
  if(kind==='photo_next'&&index+1<local.length){select(local[index+1]);return;}
  if(kind==='photo_prev'&&index>=0){select(local[index-1]);return;}
  if(panel?.count===1&&local.length&&kind!=='photo_regen'){select(kind==='photo_prev'?local.at(-1):undefined);return;}
  void serverAction(kind);
 };
 const lockedOffer=panel?.offer??(p.access&&!p.access.unlocked?p.access:undefined);
 const bonus=useServerQuery('entitlements',signal=>p.gateway.entitlements(signal),{enabled:near&&activePanel&&Boolean(lockedOffer),staleTime:15_000});
 const photoAction=(free:boolean)=>free?t('Получить фото','Get photo'):(bonus.data?.balances?.free_photo_unlocks??0)>0?t('Использовать бонус на фото','Use a photo benefit'):t('Посмотреть условия','View offer');
 const before=slides.filter(s=>positions[s.delivery.requested_photo_uuid??'']<(panel?.position??0)).length;
 const position=panel?.position==null?null:panel.position+before+index+1,count=(panel?.count??0)+slides.length;
 const source=selected?.kind==='source-photo'?selected.delivery:null;
 const photo=source?safeUrl(source.source_photo_url):unlocked?safeUrl(panel?.photo_url??p.photoUrl):undefined;
 const photoId=source?.source_photo_uuid??selectedId;
 const canPrevious=Boolean(panel?.actions.previous||local.length),canNext=Boolean(panel?.actions.next||local.length);
 const hasVisual=selected?.kind==='video'||Boolean(photo);
 const navigation=(canPrevious||canNext)?<nav className={hasVisual?'chat-media-nav':'chat-media-nav-row'} aria-label={t('Действия фотопанели','Photo panel actions')}>
  {canPrevious&&<button type="button" className="chat-media-nav-button chat-media-nav-prev" disabled={busy} onClick={()=>action('photo_prev')} aria-label={t('Предыдущий элемент','Previous item')}><OpenArrow className="chat-arrow" direction="back"/></button>}
  {canNext&&<button type="button" className="chat-media-nav-button chat-media-nav-next" disabled={busy} onClick={()=>action('photo_next')} aria-label={t('Следующий элемент','Next item')}><OpenArrow className="chat-arrow" direction="forward"/></button>}
 </nav>:null;
 const media=selected?.kind==='video'?<ChatVideo key={selected.delivery.delivery_id} gateway={p.gateway} deliveryId={selected.delivery.delivery_id}/>:photo?<button className="chat-photo-button" data-photo-id={photoId} onClick={event=>p.onOpen(photoId,photo,{id:photoId,url:photo,element:event.currentTarget,image:event.currentTarget.querySelector('img')})} aria-label={t('Открыть фотографию','Open photo')}><img key={source?.delivery_id??photoId} src={photo} alt={t('Фотография из диалога','Conversation photo')} loading="lazy" onLoad={()=>{if(source?.delivery_id&&source.delivery_id===watching.current)sourceLoadedAt.current=Date.now();}} onError={()=>{if(source?.delivery_id===watching.current)sourceLoadedAt.current=Date.now();}}/></button>:<div className="chat-locked"><span aria-hidden="true">⌑</span><strong>{unlocked?t('Фотография загружается','Loading photo'):t('Фотография для тебя','A photo for you')}</strong>{lockedOffer&&activePanel&&<button disabled={busy} onClick={()=>void p.onUnlock(lockedOffer.media_id,lockedOffer.sku)}>{photoAction(lockedOffer.conditions.price_required===0)} ↗</button>}</div>;
 return <div ref={ref} className="chat-photo-panel">
  {hasVisual?<div className="chat-media-frame">
   {media}
   {position!=null&&count>1&&<div className="chat-media-progress" aria-hidden="true"><span style={{transform:`scaleX(${position/count})`}}/></div>}
   {navigation}
  </div>:media}
  {position!=null&&<span className="chat-sr-only" aria-label={t('Номер фотографии','Photo position')}>{position}/{count}</span>}
  {hasVisual?null:navigation}
  {p.text?.trim()&&<p className="chat-media-text" dir="auto">{p.text}</p>}
  {!selected&&activePanel&&panel?.actions.more&&<button className="chat-photo-more" disabled={busy||Boolean(panel.offer)} onClick={()=>action('photo_regen')}>{t('Ещё фото','More photos')}</button>}
  {!selected&&activePanel&&panel?.offer&&panel.offer.media_id!==selectedId&&<div className="chat-locked chat-next-photo-offer"><strong>{t('Следующая фотография','Next photo')}</strong><button disabled={busy} onClick={()=>void p.onUnlock(panel.offer!.media_id,panel.offer!.sku)}>{photoAction(panel.offer.conditions.price_required===0)} ↗</button></div>}
  {near&&!selected&&activePanel&&p.sceneSessionId&&<PanelAccess key={`${p.sceneSessionId}:${selectedId}`} gateway={p.gateway} chatCode={p.chatCode} sceneId={p.sceneSessionId}
    availability={unlocked&&availability?.media_id===selectedId?availability:null} busy={p.videoBusy||busy} onAnimate={p.onAnimate} onPurchase={p.onPurchase}/>}
  {error&&<p className="chat-panel-error" role="alert">{error}<button onClick={()=>void reload()}>{t('Обновить','Refresh')}</button></p>}
 </div>;
}
