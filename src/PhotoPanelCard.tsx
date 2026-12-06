import {useServerQuery} from './lib/queries';
import {PanelAccess,type OpenPanelSubscriptions} from './PanelAccess';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import './panel-access.css';
import {useNearViewport} from './lib/nearViewport';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Gateway} from './lib/gateway';
import type {Gallery,Money,VideoAvailability,VideoDelivery} from './lib/types';
import {safeUrl} from './lib/config';
import {useCopy,useLocalization} from './lib/localization';
import {InlineMediaAction} from './components/InlineMediaAction';
import {DialogueText} from './components/DialogueText';
import {Icon} from './components/Icons';
import type {PhotoLightboxSource} from './PhotoLightbox';
import {ChatVideo} from './ChatVideo';
import {OpenArrow} from './components/ArrowButton';

import {usePhotoPanel} from './lib/usePhotoPanel';
import {usePanelVideoDelivery,pendingDelivery} from './lib/usePanelVideoDelivery';

type Props={gateway:Gateway;chatCode:string;sceneSessionId:string|null;mediaId:string;anchor?:string;photoUrl?:string;openingPhoto?:boolean;text?:string;timestamp:string;timeLabel:string;access?:Gallery['media'][number];gallery:Gallery['media'];deliveries:VideoDelivery[];storageScope:string|null;videoBusy:boolean;onVideoStatus:(message:string|null)=>void;onOpen:(id:string,url:string,source:PhotoLightboxSource)=>void;directPurchase?:PurchaseRequest|null;onUnlock:(id:string,sku:string)=>Promise<void>;onAnimate:(state:VideoAvailability)=>void;onPurchase:(request:PurchaseRequest)=>void;onOpenSubscriptions:OpenPanelSubscriptions;onChanged:()=>void};

export function PhotoPanelCard(p:Props){
 // Each panel owns its requests, timers, manual selection and media permissions.
 return <Panel key={JSON.stringify([p.storageScope,p.chatCode,p.access?.scene_session_id??p.sceneSessionId,p.access?.panel_id??p.anchor??p.mediaId])} {...p}/>;
}

function Panel(p:Props){
 const {ref,near}=useNearViewport(),t=useCopy(),{language}=useLocalization();
 const mediaFrame=useRef<HTMLDivElement>(null);
 const {panel,busy,error,setError,positions,selectedId,unlocked,photoUrl,activePanel,latest,reload,serverAction}=usePhotoPanel(p,near);
 const {slides,slide,select,navigateManually,sourceLoaded}=usePanelVideoDelivery(p.gateway,p.deliveries,near,p.sceneSessionId,p.onVideoStatus,p.onChanged,setError);
 const [availability,setAvailability]=useState<VideoAvailability|null>(null);
 const extrasFor=(id:string)=>slides.filter(s=>s.delivery.requested_photo_uuid===id);
 const local=extrasFor(selectedId),index=local.findIndex(s=>s.delivery.delivery_id===slide?.id&&s.kind===slide.kind);
 const selected=local[index];
 useEffect(()=>{let live=true;setAvailability(null);
  if(near&&activePanel&&unlocked&&!selected&&!p.deliveries.some(pendingDelivery))void p.gateway.videoAvailability(p.chatCode,selectedId).then(value=>{
   if(live&&value.media_id===selectedId&&value.scene_session_id===p.sceneSessionId)setAvailability(value);
  }).catch(()=>{});
  return()=>{live=false;};
 },[near,p.gateway,p.chatCode,p.sceneSessionId,activePanel,unlocked,selectedId,selected?.kind,latest?.delivery_id,latest?.status,p.gallery]);
 const action=(kind:'photo_prev'|'photo_next'|'photo_regen')=>{
  navigateManually();
  if(kind==='photo_next'&&index+1<local.length){select(local[index+1]);return;}
  if(kind==='photo_prev'&&index>=0){select(local[index-1]);return;}
  if(panel?.count===1&&local.length&&kind!=='photo_regen'){select(kind==='photo_prev'?local.at(-1):undefined);return;}
  void serverAction(kind,id=>select(kind==='photo_prev'?extrasFor(id).at(-1):undefined));
 };
 const pendingOffer=panel?.offer??(p.access&&!p.access.unlocked?p.access:undefined);
 const lockedOffer=pendingOffer&&!p.gallery.some(item=>item.media_id===pendingOffer.media_id&&
  item.scene_session_id===p.sceneSessionId&&item.unlocked)?pendingOffer:undefined;
 const bonus=useServerQuery('entitlements',signal=>p.gateway.entitlements(signal),{enabled:near&&activePanel&&Boolean(lockedOffer),staleTime:15_000});
 const commerceBusy=busy||p.directPurchase?.chatCode===p.chatCode;
 const photoButton=(offer:NonNullable<typeof lockedOffer>)=>{
  const price=offer.conditions.price as Money|null|undefined;
  const free=offer.conditions.price_required===0||(bonus.data?.balances?.free_photo_unlocks??0)>0;
  const credit=!free&&price?.currency==='CRD'&&Number(price.amount)>0?price:undefined;
  const label=free?t('Получить фото','Get photo'):credit?t('Открыть фото','Unlock photo'):t('Посмотреть условия','View offer');
  const request:PurchaseRequest={sku:offer.sku,mediaId:offer.media_id,chatCode:p.chatCode,
   photoPanelScene:p.sceneSessionId??undefined,expectedScene:p.sceneSessionId??undefined,shownCreditPrice:credit};
  return <InlineMediaAction identity={JSON.stringify([selectedId,offer,free,request])} disabled={commerceBusy} price={credit}
   onSelect={()=>free?void p.onUnlock(offer.media_id,offer.sku):p.onPurchase(request)}>
   <span>{label}</span>{credit?<bdi className="panel-price">{new Intl.NumberFormat(language).format(Number(credit.amount))} CRD</bdi>:
    !free&&<span className="command-row-arrow"><Icon name="upRight" size={18}/></span>}
  </InlineMediaAction>;
 };
 const before=slides.filter(s=>positions[s.delivery.requested_photo_uuid??'']<(panel?.position??0)).length;
 const position=panel?.position==null?null:panel.position+before+index+1,count=(panel?.count??0)+slides.length;
 const source=selected?.kind==='source-photo'?selected.delivery:null;
 const photo=source?safeUrl(source.source_photo_url):unlocked?safeUrl(photoUrl):undefined;
 const photoId=source?.source_photo_uuid??selectedId;
 const canPrevious=Boolean(panel?.actions.previous||local.length),canNext=Boolean(panel?.actions.next||local.length);
 const hasVisual=selected?.kind==='video'||Boolean(photo);
 useLayoutEffect(()=>{
  const panel=ref.current,frame=mediaFrame.current;
  if(!hasVisual||!panel||!frame)return;
  const updateWidth=()=>{
   const width=frame.getBoundingClientRect().width;
   if(width>0)panel.style.setProperty('--panel-media-width',`${width}px`);
   else panel.style.removeProperty('--panel-media-width');
  };
  updateWidth();
  const observer=new ResizeObserver(updateWidth);
  observer.observe(frame);
  return ()=>{
   observer.disconnect();
   panel.style.removeProperty('--panel-media-width');
  };
 },[hasVisual,ref]);
 const navigation=(canPrevious||canNext)?<nav className={hasVisual?'chat-media-nav':'chat-media-nav-row'} aria-label={t('Действия фотопанели','Photo panel actions')}>
  {canPrevious&&<button type="button" className="chat-media-nav-button chat-media-nav-prev" disabled={busy} onClick={()=>action('photo_prev')} aria-label={t('Предыдущий элемент','Previous item')}><OpenArrow className="chat-arrow" direction="back"/></button>}
  {canNext&&<button type="button" className="chat-media-nav-button chat-media-nav-next" disabled={busy} onClick={()=>action('photo_next')} aria-label={t('Следующий элемент','Next item')}><OpenArrow className="chat-arrow" direction="forward"/></button>}
 </nav>:null;
 const media=selected?.kind==='video'?<ChatVideo key={selected.delivery.delivery_id} gateway={p.gateway} deliveryId={selected.delivery.delivery_id}/>:photo?<button className="chat-photo-button" data-photo-id={photoId} onClick={event=>p.onOpen(photoId,photo,{id:photoId,url:photo,element:event.currentTarget,image:event.currentTarget.querySelector('img')})} aria-label={t('Открыть фотографию','Open photo')}><img key={source?.delivery_id??photoId} src={photo} alt={t('Фотография из диалога','Conversation photo')} loading={near&&activePanel?'eager':'lazy'} onLoad={()=>sourceLoaded(source?.delivery_id)} onError={()=>sourceLoaded(source?.delivery_id)}/></button>:unlocked?<p className="chat-photo-loading" role="status">{t('Фотография загружается','Loading photo')}</p>:null;
 return <div ref={ref} className="chat-photo-panel">
  {hasVisual?<div className="chat-media-frame" ref={mediaFrame}>
   {media}
   {position!=null&&count>1&&<div className="chat-media-progress" aria-hidden="true"><span style={{transform:`scaleX(${position/count})`}}/></div>}
   {navigation}
  </div>:media}
  {position!=null&&<span className="chat-sr-only" aria-label={t('Номер фотографии','Photo position')}>{position}/{count}</span>}
  {hasVisual?null:navigation}
  {p.text?.trim()&&<p className="chat-media-text" dir="auto"><DialogueText text={p.text}/></p>}
  <time dateTime={p.timestamp}>{p.timeLabel}</time>
  <div className="chat-media-actions">
   {!selected&&activePanel&&(lockedOffer?photoButton(lockedOffer):panel?.actions.more&&
    <button type="button" className="panel-action" disabled={busy} onClick={()=>action('photo_regen')}>{t('Ещё фото','More photos')}</button>)}
   {near&&!selected&&activePanel&&p.sceneSessionId&&<PanelAccess key={`${p.sceneSessionId}:${selectedId}`} gateway={p.gateway} chatCode={p.chatCode} sceneId={p.sceneSessionId}
    availability={unlocked&&availability?.media_id===selectedId?availability:null} busy={p.videoBusy||commerceBusy} onAnimate={p.onAnimate}
    onPurchase={p.onPurchase} onOpenSubscriptions={p.onOpenSubscriptions}/>}
  </div>
  {error&&<p className="chat-panel-error" role="alert">{error}<button onClick={()=>void reload()}>{t('Обновить','Refresh')}</button></p>}
 </div>;
}
