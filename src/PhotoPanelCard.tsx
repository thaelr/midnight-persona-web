import {createPortal} from 'react-dom';
import {useServerQuery} from './lib/queries';
import {PanelAccess,type OpenPanelSubscriptions} from './PanelAccess';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import './panel-access.css';
import {useNearViewport} from './lib/nearViewport';
import {useCallback,useContext,useEffect,useLayoutEffect,useState} from 'react';
import type {Gateway} from './lib/gateway';
import type {Gallery,Money,PhotoPanel,VideoAvailability,VideoDelivery} from './lib/types';
import {safeUrl} from './lib/config';
import {useCopy} from './lib/localization';
import {InlineMediaAction,MediaConfirmationContext} from './components/InlineMediaAction';
import {DialogueText} from './components/DialogueText';
import {Icon} from './components/Icons';
import {MediaEye} from './components/MediaEye';
import type {PhotoLightboxSource} from './PhotoLightbox';
import {ChatVideo} from './ChatVideo';

import {usePhotoPanel,type PhotoPanelAction} from './lib/usePhotoPanel';
import {usePhotoFrames,type PhotoCandidate} from './lib/usePhotoFrames';
import {usePanelVideoDelivery,pendingDelivery} from './lib/usePanelVideoDelivery';

type Props={gateway:Gateway;chatCode:string;sceneSessionId:string|null;mediaId:string;anchor?:string;photoUrl?:string;openingPhoto?:boolean;fastScene:boolean;readOnly?:boolean;onVideoView?:(id:string)=>void;onOpeningFrame?:(code:string,scene:string,mediaId:string,ready:boolean)=>void;text?:string;actionTarget?:HTMLDivElement|null;access?:Gallery['media'][number];gallery:Gallery['media'];deliveries:VideoDelivery[];storageScope:string|null;videoBusy:boolean;onVideoStatus:(message:string|null)=>void;onOpen:(id:string,url:string,source:PhotoLightboxSource)=>void;directPurchase?:PurchaseRequest|null;onUnlock:(id:string,sku:string)=>Promise<void>;onAnimate:(state:VideoAvailability)=>void;onPurchase:(request:PurchaseRequest)=>void;onOpenSubscriptions:OpenPanelSubscriptions;onDisclosure:(element:HTMLElement|null)=>void;onChanged:()=>void};

export function PhotoPanelCard(p:Props){
 // Each panel owns its requests, timers, manual selection and media permissions.
 return <Panel key={JSON.stringify([p.storageScope,p.chatCode,p.access?.scene_session_id??p.sceneSessionId,p.anchor??p.mediaId])} {...p}/>;
}

type Offer=NonNullable<PhotoPanel['offer']>|Extract<Gallery['media'][number],{unlocked:false}>;
type FrameInfo={panel:PhotoPanel|null;baseId:string;position:number|null;count:number;previous:boolean;next:boolean;source?:VideoDelivery};
const eyeVariant=(sku?:string)=>sku==='payment_media_1'?'photo':sku==='payment_media_2'?'intimate':undefined;
const quote=(offer:Offer)=>JSON.stringify([offer.media_id,offer.sku,offer.conditions.price_required,
 offer.conditions.price?.amount,offer.conditions.price?.currency]);

function DecodedPhoto({image,label,...props}:{image:HTMLImageElement;label:string;className:string;
 style?:{filter:string};onAnimationEnd?:()=>void;'aria-hidden'?:true;'data-motion'?:string;'data-dim'?:true}){
 const attach=useCallback((layer:HTMLSpanElement|null)=>{
  if(layer){image.alt=label;layer.replaceChildren(image);}
 },[image,label]);
 return <span {...props} ref={attach}/>;
}

function Panel(p:Props){
 const {ref,near}=useNearViewport(),t=useCopy();
 const confirmation=useContext(MediaConfirmationContext)!;
 const {panel,busyAction,error,setError,positions,selectedId,unlocked,photoUrl,activePanel,latest,reload,serverAction,deniedId}=usePhotoPanel(p,near&&!p.readOnly);
 const {slides,slide,select,navigateManually,sourceLoaded}=usePanelVideoDelivery(p.gateway,p.deliveries,near,p.sceneSessionId,p.onVideoStatus,p.onChanged,setError);
 const [availability,setAvailability]=useState<{mediaId:string;value:VideoAvailability|null}|null>(null);
 const [generated,setGenerated]=useState<{offer:Offer;revision:number}|null>(null);
 const [freePending,setFreePending]=useState<string|null>(null);
 const extrasFor=(id:string)=>slides.filter(s=>s.delivery.requested_photo_uuid===id);
 const local=extrasFor(selectedId),index=local.findIndex(s=>s.delivery.delivery_id===slide?.id&&s.kind===slide.kind);
 const selected=local[index];
 const showingVideo=selected?.kind==='video';
 const source=selected?.kind==='source-photo'?selected.delivery:undefined;
 const url=safeUrl(source?.source_photo_url??(unlocked?photoUrl:undefined));
 const before=slides.filter(s=>positions[s.delivery.requested_photo_uuid??'']<(panel?.position??0)).length;
 const info:FrameInfo={
  panel,baseId:selectedId,position:panel?.position==null?null:panel.position+before+index+1,
  count:(panel?.count??0)+slides.length,source,
  previous:Boolean(panel?.actions.previous||local.length),next:Boolean(panel?.actions.next||local.length),
 };
 const candidate=url&&!showingVideo?{id:source?.source_photo_uuid??selectedId,url,info}:null;
 const requestedOffer=panel?.offer??(p.access&&!p.access.unlocked?p.access:undefined);
 const pendingPurchase=p.directPurchase?.chatCode===p.chatCode&&p.directPurchase.photoPanelScene===p.sceneSessionId&&
  Boolean(requestedOffer&&p.directPurchase.mediaId===requestedOffer.media_id);
 const grantedOffer=requestedOffer&&requestedOffer.media_id!==selectedId&&p.gallery.some(item=>
  item.media_id===requestedOffer.media_id&&item.scene_session_id===p.sceneSessionId&&item.unlocked);
 const waitingForRequest=Boolean(busyAction&&busyAction!=='photo_regen'||freePending||pendingPurchase||grantedOffer&&!error||
  unlocked&&!url&&!showingVideo&&!source);
 const allowed=(frame:PhotoCandidate<FrameInfo>)=>{
  const {baseId,source}=frame.info;
  if(baseId===deniedId||p.gallery.some(item=>item.media_id===baseId&&item.scene_session_id===p.sceneSessionId&&!item.unlocked))return false;
  if(baseId===selectedId&&!unlocked&&!source)return false;
  return !source||p.deliveries.some(item=>item.delivery_id===source.delivery_id);
 };
 const frames=usePhotoFrames(candidate,near||Boolean(p.onOpeningFrame),waitingForRequest,allowed,()=>{
  sourceLoaded(source?.delivery_id);
  setError(t('Не удалось загрузить фотографию. Попробуй ещё раз.','Could not load the photo. Try again.'));
 });
 const openingReady=frames.current?.id===p.mediaId&&!showingVideo;
 useLayoutEffect(()=>{
  if(p.openingPhoto&&p.sceneSessionId&&(openingReady||frames.failed)){
   p.onOpeningFrame?.(p.chatCode,p.sceneSessionId,p.mediaId,openingReady);
  }
 },[p.openingPhoto,p.sceneSessionId,p.chatCode,p.mediaId,p.onOpeningFrame,openingReady,frames.failed]);
 const displayed=showingVideo?info:frames.info??info;
 const displayedBase=displayed.baseId,displayedPanel=displayed.panel;
 const availableOffer=displayedPanel?.offer??(p.access&&!p.access.unlocked?p.access:undefined);
 const offerAccess=availableOffer&&p.gallery.find(item=>item.media_id===availableOffer.media_id&&item.scene_session_id===p.sceneSessionId);
 const lockedOffer=offerAccess?.unlocked?undefined:offerAccess??availableOffer;
 const bonus=useServerQuery('entitlements',signal=>p.gateway.entitlements(signal),{
  enabled:near&&activePanel&&Boolean(lockedOffer||displayedPanel?.actions.more),staleTime:15_000,
 });
 const transitioning=Boolean(frames.motion);
 const busy=Boolean(busyAction||frames.waiting||transitioning||freePending||pendingPurchase);
 const commerceBusy=Boolean(busy||p.directPurchase?.chatCode===p.chatCode);
 const displayingSelected=displayedBase===selectedId;
 const hasVisual=showingVideo||Boolean(frames.current)||Boolean(unlocked&&(!source||url));
 const canShowActions=activePanel&&!showingVideo&&!frames.info?.source&&(!unlocked||Boolean(frames.current));
 const reserveRows=activePanel&&hasVisual;
 const fastOpening=Boolean(p.openingPhoto&&p.fastScene);
 const visibleAccess=near&&canShowActions;
 const requestingVideo=visibleAccess&&Boolean(frames.current)&&!p.deliveries.some(pendingDelivery);
 const videoPending=requestingVideo&&availability?.mediaId!==displayedBase;
 const availableVideo=availability?.mediaId===displayedBase?availability.value:null;
 const currentAvailability=availableVideo&&availableVideo.scene_session_id===p.sceneSessionId&&
  !p.deliveries.some(item=>item.requested_photo_uuid===displayedBase&&item.video_id===availableVideo.video_id)
  ?availableVideo:null;
 const mediaIdentity=JSON.stringify([displayedBase,displayed.source?.delivery_id,showingVideo?selected.delivery.delivery_id:null]);
 useLayoutEffect(()=>{setAvailability(null);},[displayedBase]);

 useEffect(()=>{
  if(frames.info?.source)sourceLoaded(frames.info.source.delivery_id);
 },[frames.current?.key]);
 useEffect(()=>{let live=true;
  if(requestingVideo){
   void p.gateway.videoAvailability(p.chatCode,displayedBase).then(value=>{
    if(!live)return;
    setAvailability({mediaId:displayedBase,
     value:value.media_id===displayedBase&&value.scene_session_id===p.sceneSessionId?value:null});
   }).catch(()=>{if(live)setAvailability(current=>current?.mediaId===displayedBase?current:{mediaId:displayedBase,value:null});});
  }
  return()=>{live=false;};
 },[requestingVideo,displayedBase,latest?.delivery_id,latest?.status,p.gallery,p.gateway,p.chatCode,p.sceneSessionId]);

 const isFree=(offer:Offer)=>offer.conditions.price_required===0||(bonus.data?.balances?.free_photo_unlocks??0)>0;
 const creditPrice=(offer:Offer)=>{
  const price=offer.conditions.price as Money|null|undefined;
  return !isFree(offer)&&price?.currency==='CRD'&&Number(price.amount)>0?price:undefined;
 };
 const purchase=(offer:Offer)=>{
  const request:PurchaseRequest={sku:offer.sku,mediaId:offer.media_id,chatCode:p.chatCode,
   photoPanelScene:p.sceneSessionId??undefined,expectedScene:p.sceneSessionId??undefined,shownCreditPrice:creditPrice(offer)};
  p.onPurchase(request);
 };
 const unlock=async(offer:Offer)=>{
  setFreePending(offer.media_id);
  try{await p.onUnlock(offer.media_id,offer.sku);}
  finally{setFreePending(null);}
 };
 const actOnOffer=(offer:Offer)=>isFree(offer)?void unlock(offer):purchase(offer);
 const formOffer=async()=>{
  const revision=confirmation.revision.current;
  navigateManually();
  const result=await serverAction('photo_regen',displayedBase);
  if(result?.offer&&confirmation.revision.current===revision)setGenerated({offer:result.offer,revision});
 };
 const autoOffer=generated&&lockedOffer&&generated.revision===confirmation.revision.current&&
  quote(generated.offer)===quote(lockedOffer)?lockedOffer:undefined;
 const waitingForBenefits=Boolean(autoOffer&&autoOffer.conditions.price_required!==0&&bonus.isPending);
 useEffect(()=>{
  if(!generated)return;
  if(generated.revision!==confirmation.revision.current){setGenerated(null);return;}
  if(!autoOffer||waitingForBenefits)return;
  if(isFree(autoOffer)){
   setGenerated(null);void unlock(autoOffer);
  }else if(!creditPrice(autoOffer)){
   setGenerated(null);purchase(autoOffer);
  }
 },[generated,autoOffer,waitingForBenefits,bonus.data,confirmation.revision]);

 const action=async(kind:Exclude<PhotoPanelAction,'photo_regen'>)=>{
  if(busy)return;
  navigateManually();
  if(kind==='photo_next'&&index+1<local.length){select(local[index+1]);return;}
  if(kind==='photo_prev'&&index>=0){select(local[index-1]);return;}
  if(displayedPanel?.count===1&&local.length){select(kind==='photo_prev'?local.at(-1):undefined);return;}
  if(p.readOnly)return;
  const result=await serverAction(kind,displayedBase);
  if(result)select(kind==='photo_prev'?extrasFor(result.media_id).at(-1):undefined);
 };
 const eye=(sku:string|undefined,mediaId:string,forcedOpen=false)=>{
  const variant=eyeVariant(sku);
  return variant?<span className="panel-control"><MediaEye variant={variant} identity={JSON.stringify([p.sceneSessionId,mediaId,sku])} forcedOpen={forcedOpen}/></span>:null;
 };
 const more=displayedPanel?.offer||displayedPanel?.actions.more||busyAction==='photo_regen';
 const photoButton=(offer:Offer)=>{
  const credit=creditPrice(offer);
  const additional=Boolean(displayedPanel?.offer);
  const label=additional?t('Ещё фото','Another photo'):isFree(offer)?t('Получить фото','Get photo'):credit?t('Открыть фото','Unlock photo'):t('Посмотреть условия','View offer');
  const icon=eye(additional?(displayedPanel?.sku??offer.sku):offer.sku,additional?displayedBase:offer.media_id);
  return <InlineMediaAction identity={JSON.stringify([displayedBase,quote(offer),isFree(offer)])} disabled={commerceBusy||waitingForBenefits}
   price={credit} autoSelect={autoOffer&&!waitingForBenefits?generated?.revision:undefined} onSelect={()=>actOnOffer(offer)}>
   <span className="panel-action-label">{label}</span>
   {icon??(!isFree(offer)&&!credit&&<span className="panel-control command-row-arrow"><Icon name="upRight" size={18}/></span>)}
  </InlineMediaAction>;
 };
 const navigation=!p.readOnly&&(displayed.previous||displayed.next)?<nav className={hasVisual?'chat-media-nav':'chat-media-nav-row'} aria-label={t('Действия фотопанели','Photo panel actions')}>
  {displayed.previous&&<button type="button" className="chat-media-nav-button chat-media-nav-prev" disabled={busy} onClick={()=>void action('photo_prev')} aria-label={t('Предыдущий элемент','Previous item')}><Icon name="back" size={18}/></button>}
  {displayed.next&&<button type="button" className="chat-media-nav-button chat-media-nav-next" disabled={busy} onClick={()=>void action('photo_next')} aria-label={t('Следующий элемент','Next item')}><Icon name="arrow" size={18}/></button>}
 </nav>:null;
 const frame=frames.current,previous=frames.previous;
 const media=showingVideo?<ChatVideo key={selected.delivery.delivery_id} gateway={p.gateway} deliveryId={selected.delivery.delivery_id} onView={p.onVideoView}/>
  :frame?<button className="chat-photo-button" data-photo-id={frame.id} onClick={event=>p.onOpen(frame.id,frame.url,{
   id:frame.id,url:frame.url,element:event.currentTarget,image:frame.image})} aria-label={t('Открыть фотографию','Open photo')}>
   {previous&&<DecodedPhoto key={previous.key} image={previous.image} label="" className="chat-photo-layer chat-photo-previous"
    style={{filter:previous.filter}} aria-hidden={true}/>}
   <DecodedPhoto key={frame.key} image={frame.image} label={t('Фотография из диалога','Conversation photo')}
    className="chat-photo-layer chat-photo-current" data-dim={frames.phase?true:undefined} data-motion={frames.motion}
    onAnimationEnd={()=>frames.finish(frame.key)}/>
  </button>:hasVisual&&!error?<p className="chat-photo-loading" role="status">{t('Фотография загружается','Loading photo')}</p>:null;
 const actions=<>
  <div className="chat-media-actions">
   {canShowActions&&lockedOffer?photoButton(lockedOffer):canShowActions&&more?
    <InlineMediaAction identity={JSON.stringify([displayedBase,'photo_regen'])} disabled={commerceBusy} onSelect={()=>void formOffer()}>
     <span className="panel-action-label">{t('Ещё фото','Another photo')}</span>
     {eye(displayedPanel?.sku,displayedBase,busyAction==='photo_regen')}
    </InlineMediaAction>:reserveRows&&!fastOpening&&<div className="panel-action panel-action-hidden" inert aria-hidden="true">
     <span className="panel-action-label">{t('Ещё фото','Another photo')}</span>
    </div>}
   {p.sceneSessionId&&(reserveRows||visibleAccess)&&<PanelAccess gateway={p.gateway} chatCode={p.chatCode} sceneId={p.sceneSessionId}
    replaceChatUnlock={fastOpening} mediaIdentity={mediaIdentity} reserveRows={reserveRows} near={near} visible={visibleAccess}
    videoPending={videoPending} availability={currentAvailability} busy={p.videoBusy||commerceBusy}
    onAnimate={state=>{if(displayingSelected)p.onAnimate(state);}}
    onPurchase={p.onPurchase} onOpenSubscriptions={p.onOpenSubscriptions} onDisclosure={p.onDisclosure}/>}
  </div>
  {error&&<p className="chat-panel-error" role="alert">{error}<button onClick={()=>{setError('');frames.retryPhoto();void reload();}}>{t('Обновить','Refresh')}</button></p>}
 </>;
 return <div ref={ref} className="chat-photo-panel">
  {hasVisual&&<div className="chat-media-frame">
   {media}
   {frames.phase==='star'&&!showingVideo&&<span className="chat-photo-wait"><Icon name="spark" size={24}/></span>}
   {displayed.position!=null&&displayed.count>1&&<div className="chat-media-progress" aria-hidden="true">
    <span style={{transform:`scaleX(${displayed.position/displayed.count})`}}/>
   </div>}
   {navigation}
  </div>}
  {displayed.position!=null&&<span className="chat-sr-only" aria-label={t('Номер фотографии','Photo position')}>{displayed.position}/{displayed.count}</span>}
  {hasVisual?null:navigation}
  {p.text?.trim()&&<p className="chat-media-text" dir="auto"><DialogueText text={p.text}/></p>}
  {!p.readOnly&&(p.actionTarget===undefined?actions:p.actionTarget&&createPortal(actions,p.actionTarget))}
 </div>;
}
