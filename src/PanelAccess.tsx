import {useContext,useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {Gateway} from './lib/gateway';
import type {Product,VideoAvailability} from './lib/types';
import {useServerQuery} from './lib/queries';
import {fillDays,productTypeCopy,useCopy,useLocalization} from './lib/localization';
import {OfferButton,subscriptionOffers} from './components/OfferButton';
import {Icon} from './components/Icons';
import {MediaEye} from './components/MediaEye';
import {creditSavings} from './components/OfferPrice';
import type {PurchaseRequest} from './lib/purchaseAttempt';
import {MediaConfirmationContext} from './components/InlineMediaAction';

type Branch='chat'|'video';
export type PanelSubscription={product:Product;request:PurchaseRequest};
export type OpenPanelSubscriptions=(offers:PanelSubscription[],trigger:HTMLButtonElement)=>void;
type Props={
 gateway:Gateway;chatCode:string;sceneId:string;availability:VideoAvailability|null;
 busy:boolean;onAnimate:(availability:VideoAvailability)=>void;onPurchase:(request:PurchaseRequest)=>void;
 onOpenSubscriptions:OpenPanelSubscriptions;
};
function Disclosure({id,open,children}:{id?:string;open:boolean;children:ReactNode}){
 return <div className="panel-disclosure" id={id} data-open={open} inert={!open} aria-hidden={!open}>
  <div className="panel-clip"><div className="panel-offers">{children}</div></div>
 </div>;
}
export function PanelAccess({gateway,chatCode,sceneId,availability,busy,onAnimate,onPurchase,onOpenSubscriptions}:Props){
 const t=useCopy(),{language,copies}=useLocalization();
 const confirmation=useContext(MediaConfirmationContext);
 const catalog=useServerQuery('catalog',signal=>gateway.catalog(chatCode,signal),{context:chatCode,staleTime:15_000});
 const products=catalog.data?.products??[];
 const sceneProducts=products.filter(p=>p.show_in_panel && (!p.scene_session_id||p.scene_session_id===sceneId));
 const scene=sceneProducts.find(p=>p.feature_key==='scene_unlock');
 const pass=sceneProducts.find(p=>p.feature_key==='video_pass');
 const one=sceneProducts.find(p=>p.feature_key==='video_unlock');
 const subscriptions=subscriptionOffers(sceneProducts);
 const video=availability?.animation_available&&availability.video_id?availability:null;
 const direct=video?.direct_available;
 const videoEye=video&&<MediaEye variant="video" identity={JSON.stringify([sceneId,video.media_id,'animate',video.video_id])}/>;
 const canChat=Boolean(scene);
 const videoProducts=video&&!direct?[one,pass].filter((p):p is Product=>!!p):[];
 const [branch,setBranch]=useState<Branch|null>(null);
 const root=useRef<HTMLDivElement>(null);
 const activeBranch=branch==='chat'&&canChat?'chat':branch==='video'&&video&&!direct?'video':null;
 const canSubscribe=subscriptions.length>0;
 const id=useId();
 const open=(next:Branch)=>setBranch(branch===next?null:next);
 const focus=(part:string)=>requestAnimationFrame(()=>document.getElementById(id+'-'+part)?.focus({preventScroll:true}));
 const requestForOffer=(p:Product):PurchaseRequest=>{
  const useClip=activeBranch==='video'&&video;
  const targeted=useClip&&(p.feature_key==='video_unlock'||p.feature_key==='video_pass');
  const animateAfter=useClip&&p.kind==='subscription'&&p.subscription_tier==='full';
  const credit=!p.free_available&&p.credit_price!=null&&p.credit_price>0&&(!p.settlement_methods||p.settlement_methods.includes('credits'))
   ?{amount:String(p.credit_price),currency:'CRD'}:undefined;
  return {sku:p.sku,chatCode,subscriptionChange:p.subscription_action==='upgrade'?'upgrade':undefined,
   ...(p.kind==='feature'?{redeem:p.free_available,expectedScene:sceneId,expectedVariant:p.purchase_variant,
    shownCreditPrice:credit}:{}),
   ...(targeted?{mediaId:video.media_id,videoId:video.video_id!}:{}),
   ...(animateAfter?{animateMediaId:video.media_id,videoId:video.video_id!}:{})};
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
 },[activeBranch]);
 if(!canChat&&!video&&!catalog.isError)return null;
 const panelTitle=(product:Product,kind:Branch)=>{
  const type=product.purchase_variant==='scene_unlock_upgrade'?'scene_unlock_upgrade':product.feature_key;
  if(!type)return product.title;
  const contextual=productTypeCopy(language,copies.web,type)?.panel?.[kind];
  const days=product.duration_days??product.subscription_days;
  return contextual&&days!=null?fillDays(contextual,days)??product.title:product.title;
 };
 return <div className="panel-access" ref={root} onKeyDown={event=>{
   if(event.key!=='Escape'||!activeBranch||confirmation?.selected)return;
   event.preventDefault();event.stopPropagation();
   setBranch(null);focus(activeBranch+'-trigger');
  }}>
  {canChat&&renderBranch('chat',t('Разблокировать этот чат','Unlock this chat'))}
  {video&&(direct?<button type="button" className="panel-action" disabled={busy} onClick={()=>onAnimate(video)}><span className="panel-action-label">{t('Оживить фото','Animate photo')}</span>
    <span className="panel-control">{videoEye}</span></button>
   :(videoProducts.length>0||(!canChat&&canSubscribe))&&renderBranch('video',t('Оживить фото','Animate photo')))}
  {catalog.isError&&<button type="button" className="panel-action" onClick={()=>void catalog.refetch()}>{t('Обновить предложения','Refresh offers')}</button>}
 </div>;
 function renderBranch(kind:Branch,label:string){
  const expanded=activeBranch===kind;
  const choices=kind==='chat'?[scene,pass].filter((p):p is Product=>!!p):videoProducts;
  const hasSubscriptions=canSubscribe&&(kind==='chat'||!canChat);
  const savings=Math.max(0,...choices.map(creditSavings));
  return <div className="panel-branch">
   <button type="button" className="panel-action" aria-expanded={expanded} id={id+'-'+kind+'-trigger'} aria-controls={id+'-'+kind} onClick={()=>open(kind)}>
    <span className="panel-action-label">{label}{savings>0&&<span className="credit-bonus">{' −'+savings+'%'}</span>}</span>
    <span className="panel-control" aria-hidden="true">{kind==='video'&&!expanded?videoEye:<Icon name={expanded?'minus':'plus'} size={18}/>}</span>
   </button>
   <Disclosure id={id+'-'+kind} open={expanded}>
    {choices.map(p=>{
     const request=requestForOffer(p);
     return <OfferButton key={p.sku} product={{...p,title:panelTitle(p,kind)}} variant="inline" disabled={busy}
      inline={{identity:JSON.stringify([expanded,request,p]),price:request.shownCreditPrice}}
      onSelect={()=>onPurchase(request)}/>;
    })}
    {hasSubscriptions&&<button type="button" className="panel-action panel-subscriptions" aria-haspopup="dialog" onClick={event=>
     onOpenSubscriptions(subscriptions.map(product=>({product,request:requestForOffer(product)})),event.currentTarget)}>
     <span className="panel-action-label">{t('Подписки','Subscriptions')}</span>
     <span className="panel-control" aria-hidden="true"><Icon name="upRight" size={18}/></span>
    </button>}
   </Disclosure>
  </div>;
 }
}
