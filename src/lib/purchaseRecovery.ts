import type {Gateway} from './gateway';
import type {Purchase} from './types';
const rotations=new Map<string,number>();
const hasSubmittedCheckout=(saved:Record<string,unknown>)=>!saved.finished&&!saved.pendingFeature&&
 typeof saved.submittedSku==='string'&&!!saved.submittedSku&&typeof saved.provider==='string'&&!!saved.provider&&
 typeof saved.clientMessageId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.clientMessageId);


/** Recover only receipts in this authenticated account's existing browser store. */
export async function recoverPurchases(gateway:Gateway,storage:Storage,prefix:string,onSettled:(purchase:Purchase&{animation_error?:string})=>void,isCurrent=()=>true){
 let pending=false,lastError:unknown;
 const keys=Array.from({length:storage.length},(_,i)=>storage.key(i)).filter((key):key is string=>Boolean(key?.startsWith(prefix)));
 const offset=rotations.get(prefix)??0;const ordered=[...keys.slice(offset),...keys.slice(0,offset)];let processed=0;
 for(const key of ordered){if(!isCurrent())break;if(processed>=10){pending=true;break;}let saved:Record<string,unknown>;try{saved=JSON.parse(storage.getItem(key)||'null');}catch{continue;}
  if(!saved||typeof saved!=='object'||(saved.receiptNotified&&saved.deliveryCompleted!==false))continue;
  const lookup=typeof saved.purchaseId!=='string';
  if(lookup&&(!hasSubmittedCheckout(saved)||Number(saved.lookupAfter??0)>Date.now()))continue;
  processed++;pending=true;try{
   const receipt=lookup?await gateway.purchaseByClient(String(saved.clientMessageId)):await gateway.purchase(String(saved.purchaseId));
   if(!isCurrent())break;
   if(lookup){
    if(receipt.sku!==saved.submittedSku||receipt.provider!==saved.provider)continue;
    const current=JSON.parse(storage.getItem(key)||'null');
    if(current?.clientMessageId!==saved.clientMessageId||current.finished)continue;
    saved={...current,purchaseId:receipt.purchase_id};storage.setItem(key,JSON.stringify(saved));
   }
   let deliveryCompleted=true;let animationError:string|undefined;let deliveryId=receipt.video_delivery_id??(typeof saved.animationDeliveryId==='string'?saved.animationDeliveryId:null);
   if(receipt.status==='fulfilled'&&!receipt.review_required&&!deliveryId&&typeof saved.animateMediaId==='string'&&typeof saved.chatCode==='string'){
    try{const delivery=await gateway.requestVideo(saved.chatCode,saved.animateMediaId,`full:${receipt.purchase_id}`,typeof saved.videoId==='string'?saved.videoId:undefined);deliveryId=delivery.delivery_id;const latest=JSON.parse(storage.getItem(key)||'null');if(latest?.purchaseId===saved.purchaseId)storage.setItem(key,JSON.stringify({...latest,animationDeliveryId:deliveryId}));}catch(error){const code=error&&typeof error==='object'&&'code'in error?String(error.code):'';if(['stale_scene','video_unavailable','stale_video_offer','video_context_changed','media_offer_not_found'].includes(code)){animationError=code;deliveryCompleted=true;}else deliveryCompleted=false;}
   }
   if(deliveryId){try{const delivery=await gateway.videoDelivery(deliveryId);deliveryCompleted=delivery.status==='delivered';}catch{deliveryCompleted=false;}}
   if(['fulfilled','failed','expired'].includes(receipt.status)||receipt.review_required){const latest=JSON.parse(storage.getItem(key)||'null');if(latest?.purchaseId!==saved.purchaseId)continue;storage.setItem(key,JSON.stringify({...latest,receiptNotified:true,deliveryCompleted,...(animationError?{animationError,animationErrorNotified:true}:{})}));if(!saved.receiptNotified||(animationError&&!saved.animationErrorNotified))onSettled({...receipt,...(animationError?{animation_error:animationError}:{})});}
  }catch(error){
   if(lookup&&error&&typeof error==='object'&&'status'in error&&error.status===404){const current=JSON.parse(storage.getItem(key)||'null');if(isCurrent()&&current?.clientMessageId===saved.clientMessageId&&!current.purchaseId)storage.setItem(key,JSON.stringify({...current,lookupAfter:Date.now()+60_000}));}
   else lastError=error;
  }
 }
 rotations.set(prefix,keys.length?(offset+processed)%keys.length:0);if(rotations.size>20)rotations.delete(rotations.keys().next().value!);if(lastError)throw lastError;return pending;
}
