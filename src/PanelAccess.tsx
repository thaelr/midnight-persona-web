import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {Gateway} from './lib/gateway';
import type {Product,VideoAvailability} from './lib/types';
import {useServerQuery} from './lib/queries';
import {useCopy} from './lib/localization';
import {OfferButton,subscriptionOffers} from './components/OfferButton';
import type {PurchaseRequest} from './Account';

type Branch='chat'|'video';
type Props={
 gateway:Gateway;chatCode:string;sceneId:string;availability:VideoAvailability|null;
 busy:boolean;onAnimate:(availability:VideoAvailability)=>void;onPurchase:(request:PurchaseRequest)=>void;
};
function Disclosure({id,open,children}:{id?:string;open:boolean;children:ReactNode}){
 return <div className="panel-disclosure" id={id} data-open={open} inert={!open} aria-hidden={!open}>
  <div className="panel-clip"><div className="panel-offers">{children}</div></div>
 </div>;
}
export function PanelAccess({gateway,chatCode,sceneId,availability,busy,onAnimate,onPurchase}:Props){
 const t=useCopy();
 const catalog=useServerQuery('catalog',signal=>gateway.catalog(chatCode,signal),{context:chatCode,staleTime:15_000});
 const rights=useServerQuery('entitlements',signal=>gateway.entitlements(signal),{staleTime:15_000});
 const products=catalog.data?.products??[];
 const sceneProducts=products.filter(p=>!p.scene_session_id||p.scene_session_id===sceneId);
 const scene=sceneProducts.find(p=>p.feature_key==='scene_unlock');
 const pass=sceneProducts.find(p=>p.feature_key==='video_pass');
 const one=sceneProducts.find(p=>p.feature_key==='video_unlock');
 const subscriptions=subscriptionOffers(sceneProducts,rights.data);
 const full=availability?.full_active||rights.data?.full_active;
 const hasScenePass=availability?.video_pass_active;
 const video=availability?.animation_available&&availability.video_id?availability:null;
 const direct=video&&(video.full_active||video.video_pass_active||video.gift_available);
 const canChat=Boolean(scene&&!full&&!hasScenePass&&!rights.data?.subscription_active);
 const videoProducts=video&&!direct?[one,pass].filter((p):p is Product=>!!p):[];
 const [branch,setBranch]=useState<Branch|null>(null),[subscriptionsOpen,setSubscriptionsOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null);
 const activeBranch=branch==='chat'&&canChat?'chat':branch==='video'&&video&&!direct?'video':null;
 const canSubscribe=!full&&!hasScenePass&&subscriptions.length>0;
 const id=useId();
 const open=(next:Branch)=>{setBranch(branch===next?null:next);setSubscriptionsOpen(false);};
 const focus=(part:string)=>requestAnimationFrame(()=>document.getElementById(id+'-'+part)?.focus({preventScroll:true}));
 const back=()=>{setSubscriptionsOpen(false);focus(branch+'-subscriptions');};
 const openOffer=(p:Product)=>{
  const useClip=activeBranch==='video'&&video;
  const targeted=useClip&&(p.feature_key==='video_unlock'||p.feature_key==='video_pass');
  const animateAfter=useClip&&p.kind==='subscription'&&p.subscription_tier==='full';
  onPurchase({sku:p.sku,chatCode,subscriptionChange:p.upgrade?'upgrade':undefined,
   ...(targeted?{mediaId:video.media_id,videoId:video.video_id!}:{}),
   ...(animateAfter?{animateMediaId:video.media_id,videoId:video.video_id!}:{})});
 };
 useLayoutEffect(()=>{
  if(!activeBranch)return;
  const el=root.current,scroller=el?.closest<HTMLElement>('.chat-history');
  if(!el||!scroller)return;
  const reveal=()=>{
   const panel=el.getBoundingClientRect(),view=scroller.getBoundingClientRect();
   const overflow=Math.min(panel.bottom-view.bottom,panel.top-view.top);
   if(overflow>1)scroller.scrollTop+=overflow;
  };
  reveal();
  const observer=new ResizeObserver(reveal);
  observer.observe(el);
  observer.observe(scroller);
  return ()=>observer.disconnect();
 },[activeBranch,subscriptionsOpen]);
 const offer=(p:Product)=><OfferButton key={p.sku} product={p} onSelect={()=>openOffer(p)}/>;
 if(!canChat&&!video&&!catalog.isError)return null;
 return <div className="panel-access" ref={root} onKeyDown={event=>{
   if(event.key!=='Escape'||!activeBranch)return;
   event.preventDefault();event.stopPropagation();
   if(subscriptionsOpen)back();else{setBranch(null);focus(activeBranch+'-trigger');}
  }}>
  {canChat&&<button type="button" className="panel-action" aria-expanded={activeBranch==='chat'} id={id+'-chat-trigger'} aria-controls={id+'-chat'} onClick={()=>open('chat')}>
   {t('Разблокировать этот чат','Unlock this chat')}<span aria-hidden="true">{activeBranch==='chat'?'−':'+'}</span></button>}
  {canChat&&renderBranch('chat')}
  {video&&(direct?<button type="button" className="panel-action" disabled={busy} onClick={()=>onAnimate(video)}>{t('Оживить фото','Animate photo')}<span aria-hidden="true">↗</span></button>
   :(videoProducts.length>0||(!canChat&&subscriptions.length>0))&&<button type="button" className="panel-action" aria-expanded={activeBranch==='video'} id={id+'-video-trigger'} aria-controls={id+'-video'} onClick={()=>open('video')}>{t('Оживить фото','Animate photo')}<span aria-hidden="true">{activeBranch==='video'?'−':'+'}</span></button>)}
  {video&&!direct&&renderBranch('video')}
  {catalog.isError&&<button type="button" className="panel-action" onClick={()=>void catalog.refetch()}>{t('Обновить предложения','Refresh offers')} <span aria-hidden="true">↻</span></button>}
 </div>;
 function renderBranch(kind:Branch){
  const expanded=activeBranch===kind;
  const nested=expanded&&subscriptionsOpen;
  const choices=kind==='chat'?[scene,pass].filter((p):p is Product=>!!p):videoProducts;
  const hasSubscriptions=canSubscribe&&(kind==='chat'||!canChat);
  return <Disclosure id={id+'-'+kind} open={expanded}>
   <Disclosure open={!nested}>
    {choices.map(offer)}
    {hasSubscriptions&&<button type="button" id={id+'-'+kind+'-subscriptions'} className="panel-action panel-subscriptions" onClick={()=>{setSubscriptionsOpen(true);focus(kind+'-back');}}>
     {t('Подписки','Subscriptions')}<span aria-hidden="true">↗</span></button>}
   </Disclosure>
   {hasSubscriptions&&<Disclosure open={nested}>
    <button type="button" id={id+'-'+kind+'-back'} className="panel-back" onClick={back}>{t('Назад','Back')}</button>
    {subscriptions.map(offer)}
   </Disclosure>}
  </Disclosure>;
 }
}
