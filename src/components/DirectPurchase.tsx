import {useEffect,useRef} from 'react';
import type {Gateway} from '../lib/gateway';
import type {PurchaseRequest} from '../lib/purchaseAttempt';
import {usePurchaseFlow} from '../lib/usePurchaseFlow';
import type {PurchaseServices} from './PurchaseContent';

export function DirectPurchase({gateway,request,activeChat,onFallback,onDone,...services}:PurchaseServices&{
  gateway:Gateway;request:PurchaseRequest;activeChat?:string;onFallback:(error?:string)=>void;onDone:()=>void;
}){
  const {submit,product,shownPrice,loading,busy,error,finished,purchase,freeOperationPending,attempt,rights}=
    usePurchaseFlow({...services,gateway,request,language:services.language??'ru'});
  const started=useRef(false);
  useEffect(()=>{
    if(loading||busy)return;
    if(finished||freeOperationPending){onDone();return;}
    if(purchase){
      const awaitingResult=request.shownCreditPrice&&attempt?.settlement==='credits'&&request.chatCode===activeChat&&
        !purchase.review_required&&['created','pending','paid'].includes(purchase.status);
      if(!awaitingResult)onDone();
      return;
    }
    if(error){onFallback(error);return;}
    if(started.current||!product)return;
    const free=request.redeem===true&&product.free_available===true;
    const price=request.shownCreditPrice;
    const samePrice=price?.currency==='CRD'&&shownPrice?.currency==='CRD'&&shownPrice.amount===price.amount;
    if(request.redeem===true&&(!free||attempt?.settlement||attempt?.provider)){
      onFallback();return;
    }
    if(!free&&!attempt?.purchaseId&&attempt?.expectedPrice&&
      (attempt.expectedPrice.currency!==price?.currency||attempt.expectedPrice.amount!==price?.amount)){
      onFallback();return;
    }
    if(!attempt&&!free){
      if(!rights.data&&!rights.isError)return;
      if(!samePrice||!rights.data?.credit_eligible||rights.data.credit_hold||Number(price!.amount)>Number(rights.data.credit_balance)){
        onFallback();return;
      }
    }
    started.current=true;
    void submit(free);
  },[loading,busy,error,finished,purchase,freeOperationPending,product,shownPrice,attempt,rights.data,rights.isError,request,activeChat,onFallback,onDone,submit]);
  return null;
}
