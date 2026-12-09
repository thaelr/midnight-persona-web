import {validPurchaseRequest,type PurchaseRequest} from './purchaseAttempt';
export type AuthMethod='google'|'telegram'|'email';
export type AuthOperation='signin'|'link'|'handoff';
export type AuthTarget='home'|'profile'|'chat'|'access'|'characters';
export const telegramWebRoutes={access:'profile/access',characters:'characters'} as const;
export const isTelegramWebTarget=(value:unknown):value is keyof typeof telegramWebRoutes=>
 typeof value==='string'&&Object.hasOwn(telegramWebRoutes,value);
export interface AuthIntent {
 id:string; operation:AuthOperation; target:AuthTarget; chat:string|null;
 manageEmail?:true; purchase?:PurchaseRequest; scrollTop?:number; method:AuthMethod|null; authId:string|null; owner:string|null; expires:number;
 phase:'choose'|'email'|'code'|'oauth'|'verify'|'check'|'switch'|'telegram-proof'|'consent'|'failed'|'unavailable';
}
const phases=['choose','email','code','oauth','verify','check','switch','telegram-proof','consent','failed','unavailable'];
const lifetime=15*60_000;
export const validChatCode=(code:unknown):code is string=>typeof code==='string'&&/^c[a-z0-9]{7}$/.test(code);
const validOwner=(id:unknown):id is string=>typeof id==='string'&&/^u[a-z0-9]{7}$/.test(id);
const validId=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
export function makeAuthIntent(operation:AuthOperation,target:AuthTarget,chat:string|null,authId:string|null,owner:string|null):AuthIntent{
 return {id:crypto.randomUUID(),operation,target,chat,authId,owner,method:operation==='handoff'?'telegram':null,
  expires:Date.now()+lifetime,phase:operation==='handoff'?'check':'choose'};
}
export function parseAuthIntent(raw:string|null,now=Date.now()):AuthIntent|null{
 try{
  const x=JSON.parse(raw??'null');
  if(!x||!validId(x.id)||!Number.isFinite(x.expires)||x.expires<=now||x.expires>now+lifetime)return null;
  if(!['signin','link','handoff'].includes(x.operation)||!(['home','profile','chat'].includes(x.target)||isTelegramWebTarget(x.target))||!phases.includes(x.phase))return null;
  if(x.chat!==null&&!validChatCode(x.chat)||x.target==='chat'&&!validChatCode(x.chat))return null;
  if(x.target!=='chat'&&x.chat!==null||x.operation==='signin'&&x.target!=='home'||x.operation==='link'&&x.target==='home')return null;
  if(x.manageEmail!==undefined&&(x.manageEmail!==true||x.operation!=='link'||x.target!=='profile'||x.method!=='email'||x.purchase!==undefined))return null;
  if(x.purchase!==undefined && (x.operation!=='link'||!validPurchaseRequest(x.purchase)||((x.purchase.chatCode??null)!==x.chat)))return null;
  if(x.scrollTop!==undefined && (x.operation!=='link'||x.target!=='chat'||!Number.isSafeInteger(x.scrollTop)||x.scrollTop<0))return null;
  if(x.method!==null&&!['email','google','telegram'].includes(x.method))return null;
  if(x.operation==='link'&&(!validId(x.authId)||!validOwner(x.owner)))return null;
  if((x.phase==='consent'||x.phase==='switch')&&(!validId(x.authId)||!validOwner(x.owner)))return null;
  if(x.operation==='handoff'&&((x.target!=='chat'&&!isTelegramWebTarget(x.target))||x.method!=='telegram'))return null;
  if(isTelegramWebTarget(x.target)&&(x.method!=='telegram'||x.purchase!==undefined))return null;
  if(x.phase==='telegram-proof'&&(!isTelegramWebTarget(x.target)||x.operation!=='link'))return null;
  return {id:x.id,operation:x.operation,target:x.target,chat:x.chat,authId:x.operation==='link'||x.phase==='consent'||x.phase==='switch'?x.authId:null,owner:x.operation==='link'||x.phase==='consent'||x.phase==='switch'?x.owner:null,...(x.manageEmail?{manageEmail:true as const}:{}),...(x.purchase?{purchase:x.purchase}:{}),...(x.scrollTop!==undefined?{scrollTop:x.scrollTop}:{}),method:x.method,phase:x.phase,expires:x.expires};
 }catch{return null;}
}
export function readEntry(url:URL){
 if(url.searchParams.get('entry')!=='telegram')return undefined;
 const value=url.searchParams.get('chat');
 if(value===null){
  if(url.hash==='#'+telegramWebRoutes.access)return 'access';
  if(url.hash==='#'+telegramWebRoutes.characters)return 'characters';
 }
 return validChatCode(value)?value:null;
}
export function readAuthReturn(url:URL){
 const id=url.searchParams.get('auth_return');
 return {id:validId(id)?id:null,present:id!==null,code:Boolean(url.searchParams.get('code')),
  failed:['error','error_code'].some(k=>url.searchParams.has(k)||new URLSearchParams(url.hash.slice(1)).has(k))};
}
export function activeAuthIntentKey(api:string,supabase:string){return 'mp.auth.intent:'+supabase+':'+api;}
export function expectedOAuthReturn(key:string,url:URL):AuthIntent|null{
 const callback=readAuthReturn(url);
 if(!callback.id||!callback.code||callback.failed)return null;
 try{
  const stored=parseAuthIntent(sessionStorage.getItem(key));
  return stored?.phase==='oauth'&&stored.id===callback.id&&localStorage.getItem(key+':oauth')===stored.id?stored:null;
 }catch{return null;}
}
export function clearEntryUrl(keepChat=false){
 const u=new URL(location.href);
 for(const key of [...(keepChat?[]:['entry','chat']),'auth_return','code','error','error_code','error_description'])u.searchParams.delete(key);
 if(['error','error_code','error_description'].some(k=>new URLSearchParams(u.hash.slice(1)).has(k)))u.hash='';
 history.replaceState(history.state,'',u.pathname+u.search+u.hash);
}
