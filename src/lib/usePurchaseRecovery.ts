import type {Notify} from './notifications';
import {useCallback,useEffect,useRef} from 'react';
import {config} from './config';
import {reportError} from './diagnostics';
import type {Gateway} from './gateway';
import {useCopy} from './localization';
import {startPolling} from './polling';
import {recoverPurchases} from './purchaseRecovery';
import {publishPurchaseReceipt,readPurchaseReceipt} from './queries';

/** The open sheet can wake this account's poller after an explicit checkout. */
export function usePurchaseRecovery(
 gateway:Gateway, owner:string, isCurrent:()=>boolean, notify:Notify, onComplete:()=>void
){
 const t=useCopy();
 const wake=useRef<(()=>void)|null>(null);
 const callbacks=useRef({notify,onComplete,t});
 callbacks.current={notify,onComplete,t};

 useEffect(()=>{
   if(!owner || !isCurrent())return;
   const controller=new AbortController();
   const active=()=>!controller.signal.aborted && isCurrent();
   const receipts={...gateway,purchase:(id:string)=>readPurchaseReceipt(gateway,owner,id)};
   const prefix='mp:purchase:'+encodeURIComponent(config.apiBaseUrl)+':'+owner+':';
   const stop=startPolling(()=>recoverPurchases(receipts,localStorage,prefix,p=>{
     const {notify,onComplete,t}=callbacks.current;
     notify(p.animation_error?t('Подписка активирована, но исходная фотопанель уже недоступна для нового видео.','Your subscription is active, but the original photo panel no longer supports a new video.'):p.review_required?t('Оплата требует проверки поддержки.','This payment needs support review.'):p.status==='fulfilled'?t('Покупка выполнена','Purchase completed'):t('Покупка не завершена','Purchase did not complete'),
       p.animation_error?'info':p.review_required?'action':p.status==='fulfilled'?'confirmation':'error');
     onComplete();
   },active,controller.signal,receipt=>publishPurchaseReceipt(owner,receipt)),error=>{if(active())reportError('commerce','recovery',error);});
   wake.current=stop.wake;
   return ()=>{wake.current=null;controller.abort();stop();};
 },[gateway,owner,isCurrent]);

 return useCallback(()=>wake.current?.(),[]);
}
