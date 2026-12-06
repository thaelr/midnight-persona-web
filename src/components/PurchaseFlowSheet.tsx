import {AnimatePresence,motion,usePresence,useReducedMotion} from 'motion/react';
import {createContext,useContext,useLayoutEffect,useRef,type ReactNode,type RefObject} from 'react';
import type {Gateway} from '../lib/gateway';
import {useCopy} from '../lib/localization';
import {purchaseTransition} from '../lib/motion';
import {forgetTopupView,type PurchaseRequest} from '../lib/purchaseAttempt';
import {ServerContext} from '../lib/queries';
import {config} from '../lib/config';
import {PurchaseContent,type PurchaseServices} from './PurchaseContent';
import {Sheet} from './Sheet';

const PurchaseClosingContext=createContext(false);
const easing=`cubic-bezier(${purchaseTransition.ease.join(',')})`;

function PurchaseScreen({heightRef,reduced,onEnter,children}:{
 heightRef:RefObject<HTMLDivElement|null>;
 reduced:boolean;
 onEnter?:(screen:HTMLDivElement)=>void;
 children:ReactNode;
}){
 const screenRef=useRef<HTMLDivElement>(null);
 const [present,remove]=usePresence();
 const closing=useContext(PurchaseClosingContext);
 const callbacks=useRef({onEnter,remove});
 callbacks.current={onEnter,remove};

 useLayoutEffect(()=>{
  const container=heightRef.current;
  const screen=screenRef.current;
  if(!container||!screen||closing)return;
  if(!present){
   container.style.height=`${container.getBoundingClientRect().height}px`;
   container.style.overflow='clip';
   const fade=screen.animate([{opacity:getComputedStyle(screen).opacity},{opacity:0}],{duration:purchaseTransition.exit,easing,fill:'forwards'});
   fade.onfinish=()=>callbacks.current.remove?.();
   return ()=>{
    if(fade.playState==='running')screen.style.opacity=getComputedStyle(screen).opacity;
    fade.cancel();
   };
  }

  const enter=()=>callbacks.current.onEnter?.(screen);
  if(!container.style.height){enter();return;}
  const release=()=>{container.style.height='';container.style.overflow='';enter();};
  if(reduced){release();return;}

  screen.style.opacity='';
  const fade=screen.animate([{opacity:0},{opacity:1}],{duration:purchaseTransition.enter,easing});
  const deadline=performance.now()+purchaseTransition.height;
  let heightAnimation:Animation;
  let target=-1;
  const resize=()=>{
   const next=screen.getBoundingClientRect().height;
   if(next===target)return;
   target=next;
   const from=container.getBoundingClientRect().height;
   heightAnimation?.cancel();
   heightAnimation=container.animate([{height:`${from}px`},{height:`${target}px`}],{
    duration:Math.max(0,deadline-performance.now()),easing,fill:'forwards',
   });
   heightAnimation.onfinish=()=>{
    observer.disconnect();
    release();
    heightAnimation.cancel();
   };
  };
  const observer=new ResizeObserver(resize);
  resize();
  observer.observe(screen);
  return ()=>{
   observer.disconnect();
   if(fade.playState==='running')screen.style.opacity=getComputedStyle(screen).opacity;
   fade.cancel();
   // Hold the rendered height if navigation is interrupted or the Sheet closes.
   if(container.style.height)container.style.height=`${container.getBoundingClientRect().height}px`;
   heightAnimation.cancel();
  };
 },[closing,present,reduced,heightRef]);

 return <motion.div ref={screenRef} className="purchase-flow-screen" inert={!present||closing}>{children}</motion.div>;
}

type PurchaseFlowSheetProps=PurchaseServices&{
 gateway:Gateway;
 request:PurchaseRequest|null;
 onClose:()=>void;
 offers?:ReactNode;
 title?:string;
 onBack?:()=>void;
 onReturn?:()=>void;
 authScreen?:ReactNode;
 variant?:'profile';
};

function requestIdentity(request:PurchaseRequest){
 return JSON.stringify([request.chatCode,request.sku,request.mediaId,request.subscriptionChange??'renew',request.videoId,request.animateMediaId]);
}

export function PurchaseFlowSheet({gateway,request,onClose,offers,title,onBack,onReturn,authScreen,variant,...services}:PurchaseFlowSheetProps){
 const scope=useContext(ServerContext);
 const close=()=>{forgetTopupView(config.apiBaseUrl,scope.owner);onClose();};
 const t=useCopy('commerce');
 const purchaseTitle=authScreen?t('Создай аккаунт','Create your account'):request?.sku==='credit_topup'?t('Пополнить кредиты','Top up credits'):t('Покупка','Purchase');
 const reduced=Boolean(useReducedMotion());
 const titleRef=useRef<HTMLHeadingElement>(null);
 const backRef=useRef<HTMLButtonElement>(null);
 const heightRef=useRef<HTMLDivElement>(null);
 const returningTo=useRef<string|null>(null);
 const back=onBack?()=>{
  if(!heightRef.current?.querySelector('.purchase-flow-screen:not([inert])'))return;
  returningTo.current=request?.sku??null;
  onBack();
 }:undefined;

 const enter=(screen:HTMLDivElement)=>{
  if(request||authScreen){
   if(onBack){
    screen.closest('.sheet-content')?.scrollTo({top:0});
    backRef.current?.focus({preventScroll:true});
   }
  }else if(returningTo.current!==null){
   const sku=returningTo.current;
   returningTo.current=null;
   const offer=screen.querySelector<HTMLButtonElement>(`button[data-offer-sku="${CSS.escape(sku)}"]:not(:disabled)`);
   (offer??titleRef.current)?.focus();
  }
 };

 return <Sheet className="popup-offer-sheet" variant={variant} title={request||authScreen?purchaseTitle:title??purchaseTitle}
  onClose={close} titleRef={titleRef} checkoutHeader={request||onBack||authScreen?{onBack:back,backRef}:undefined}>
  {(requestClose,_leave,open)=>{
   const content=authScreen??(request?<PurchaseContent key={requestIdentity(request)} {...services} gateway={gateway}
     request={request} onClose={requestClose}
     onResume={next=>{if(request.sku==='credit_topup')forgetTopupView(config.apiBaseUrl,scope.owner);services.onResume(next);}}
     onReturn={onReturn&&(()=>{forgetTopupView(config.apiBaseUrl,scope.owner);onReturn();})}/>:offers);
   const screen=<PurchaseScreen key={authScreen?'auth':request?requestIdentity(request):title??'offers'} heightRef={heightRef} reduced={reduced} onEnter={enter}>
    {content}
   </PurchaseScreen>;
   return <PurchaseClosingContext.Provider value={!open}>
    <div ref={heightRef}>
     {reduced?screen:<AnimatePresence initial={false} mode="wait">{screen}</AnimatePresence>}
    </div>
   </PurchaseClosingContext.Provider>;
  }}
 </Sheet>;
}
