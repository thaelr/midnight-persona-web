import {useCallback,useEffect,useRef,useState} from 'react';
import {auth,completedOAuth,telegramProvider} from './auth';
import {ApiError,type Gateway} from './gateway';
import {config,isConfigured} from './config';
import type {PurchaseRequest} from './purchaseAttempt';
import {activeAuthIntentKey,clearEntryUrl,makeAuthIntent,parseAuthIntent,readAuthReturn,readEntry,validChatCode,type AuthIntent,type AuthMethod,type AuthTarget} from './authIntent';
import {consumeOAuthError} from './oauthCallback';
import type {WebProfile} from './types';

type Account={
 authResolved:boolean;identity:string|null;profile:WebProfile|null;profileReady:boolean;ready:boolean;booting:boolean;bootstrapError:string|null;
 recheckIdentity:(id:string,owner:string)=>Promise<WebProfile>;logout:(scope?:'global'|'local')=>Promise<void>;restartBootstrap:()=>void;
};
type Failure='retry'|'expired'|'conflict'|'code'|'rate'|'unavailable';
const storeKey=()=>activeAuthIntentKey(config.apiBaseUrl,config.supabaseUrl);
const activeKey=()=>storeKey()+':oauth';
function activeOAuth(){try{return localStorage.getItem(activeKey());}catch{return null;}}
function readStored(){try{return parseAuthIntent(sessionStorage.getItem(storeKey()));}catch{return null;}}
function classify(error:unknown):Failure{
 const x=error as {code?:string;status?:number}|null;
 if(x?.status===429||x?.code==='over_email_send_rate_limit')return 'rate';
 if(['identity_already_exists','email_exists','user_already_exists','telegram_identity_conflict','email_conflict_identity_not_deletable','account_changed'].includes(x?.code??''))return 'conflict';
 if(['otp_expired','otp_disabled','invalid_credentials','validation_failed'].includes(x?.code??''))return 'code';
 return 'retry';
}
function initial(){
 const url=new URL(location.href),entry=readEntry(url),callback=readAuthReturn(url);
 const stored=readStored();
 const callbackFailure=callback.failed?classify({code:consumeOAuthError(new URL(url)).code}):'retry';
 if(callback.present||callback.failed||callback.code){
  const winning=stored && activeOAuth()===stored.id;
  const match=winning && stored.phase==='oauth' && callback.id===stored.id;
  if(match && callback.code && !callback.failed)return {intent:{...stored,phase:'verify' as const},callback,problem:null};
  const recovery=entry?makeAuthIntent('handoff','chat',entry,null,null):makeAuthIntent('signin','home',null,null,null);
  if(stored && (callback.id!==stored.id||!winning))return {intent:{...recovery,phase:'failed' as const},callback,problem:'expired' as Failure,detached:true};
  return {intent:{...(stored??recovery),phase:'failed' as const},callback,problem:callbackFailure as Failure};
 }
 if(entry===null)return {intent:{...makeAuthIntent('signin','home',null,null,null),phase:'unavailable' as const},callback,problem:'unavailable' as Failure};
 if(entry && !(stored?.operation==='handoff'&&stored.chat===entry))return {intent:makeAuthIntent('handoff','chat',entry,null,null),callback,problem:null};
 if(stored?.phase==='oauth')return {intent:{...stored,phase:'failed' as const},callback,problem:'retry' as Failure};
 if(stored?.phase==='code')return {intent:{...stored,phase:'email' as const},callback,problem:null};
 return {intent:stored,callback,problem:null};
}

export function useAuthContinuity(gateway:Gateway,account:Account,nav:(route:string)=>void,onVerified:(intent:AuthIntent,profile:WebProfile)=>void){
 const [boot]=useState(initial);
 const [intent,setIntent]=useState<AuthIntent|null>(boot.intent);
 const [error,setError]=useState<Failure|null>(boot.problem);
 const [busy,setBusy]=useState(false),[email,setEmail]=useState('');
 const [resendAt,setResendAt]=useState(0);
 const current=useRef(intent),latest=useRef(account),running=useRef<string|null>(null);
 const confirmedEmail=useRef<string|null>(null);
 const callback=useRef(boot.callback),detached=useRef('detached' in boot && boot.detached===true);
 latest.current=account;
 const put=useCallback((next:AuthIntent|null)=>{
  const previous=current.current;current.current=next;setIntent(next);
  try{
   if(next){detached.current=false;sessionStorage.setItem(storeKey(),JSON.stringify(next));}
   else if(!detached.current && readStored()?.id===previous?.id)sessionStorage.removeItem(storeKey());
  }catch{/* A redirect requires persistent context and is checked before leaving. */}
 },[]);
 const live=(i:AuthIntent)=>current.current?.id===i.id && i.expires>Date.now();
 const own=(i:AuthIntent)=>i.operation!=='link'||(latest.current.identity===i.authId&&latest.current.profile?.user_id===i.owner);
 const finish=useCallback((i:AuthIntent)=>{
  if(current.current?.id!==i.id)return;
  if(activeOAuth()===i.id)localStorage.removeItem(activeKey());
  clearEntryUrl();put(null);setEmail('');setBusy(false);setError(null);setResendAt(0);running.current=null;
 },[put]);
 useEffect(()=>{
  if(boot.problem&&(boot.callback.present||boot.callback.failed||boot.callback.code)){
   const url=new URL(location.href);url.searchParams.delete('code');
   const clean=consumeOAuthError(url);history.replaceState(history.state,'',clean.cleanUrl);
  }
 },[boot]);
 const fail=(i:AuthIntent,reason:Failure)=>{
  if(current.current?.id!==i.id)return;
  setBusy(false);setError(reason);put({...i,phase:'failed'});
 };
 const action=async(i:AuthIntent,work:()=>Promise<void>,onError?:(reason:Failure)=>void)=>{
  if(!live(i)||running.current===i.id)return;
  running.current=i.id;setBusy(true);setError(null);
  try{await work();}catch(e){if(live(i)){const reason=classify(e);if(onError)onError(reason);else fail(i,reason);}}
  finally{if(running.current===i.id){running.current=null;setBusy(false);}}
 };

 useEffect(()=>{
  if(!intent)return;
  if(!detached.current && current.current?.id===intent.id){try{sessionStorage.setItem(storeKey(),JSON.stringify(intent));}catch{}}
  if(intent.phase==='failed'||intent.phase==='unavailable')return;
  const timer=setTimeout(()=>fail(intent,'expired'),Math.max(0,intent.expires-Date.now()));
  return ()=>clearTimeout(timer);
 },[intent]);
 useEffect(()=>{
  if(!resendAt)return;
  const id=setTimeout(()=>setResendAt(0),Math.max(0,resendAt-Date.now()));
  return ()=>clearTimeout(id);
 },[resendAt]);

 const oauth=async(i:AuthIntent,method:'google'|'telegram')=>{
  if(!own(i))throw {code:'account_changed'};
  if(!isConfigured()||method==='telegram'&&!config.telegramAuthProvider){fail(i,'unavailable');return;}
  const next={...i,method,phase:'oauth' as const};put(next);
  if(readStored()?.id!==i.id){fail(i,'unavailable');return;}
  try{localStorage.setItem(activeKey(),i.id);}catch{fail(i,'unavailable');return;}
  const redirect=new URL('/',location.origin);redirect.searchParams.set('auth_return',i.id);
  if(i.operation==='handoff'&&i.chat){redirect.searchParams.set('entry','telegram');redirect.searchParams.set('chat',i.chat);}
  const input={provider:method==='telegram'?telegramProvider(config.telegramAuthProvider):'google' as const,options:{redirectTo:redirect.href}};
  const result=i.operation==='link'?await auth().auth.linkIdentity(input):await auth().auth.signInWithOAuth(input);
  if(result.error)throw result.error;
 };
 function launch(operation:'signin'|'link',target:AuthTarget,chat:string|null,method:AuthMethod|null,scrollTop?:number,purchase?:PurchaseRequest){
  if(current.current)return;
  if(operation==='link'&&(!account.identity||!account.profileReady))return;
  if(chat&&!validChatCode(chat))return;
  const i=makeAuthIntent(operation,target,chat,operation==='link'?account.identity:null,operation==='link'?account.profile?.user_id??null:null);
  if(scrollTop!==undefined)i.scrollTop=scrollTop;
  if(purchase)i.purchase=purchase;
  i.method=method;i.phase=method==='email'?'email':'choose';
  setError(null);setEmail('');setResendAt(0);put(i);
  if(method&&method!=='email')void action(i,()=>oauth(i,method));
 }
 const choose=(method:AuthMethod)=>{
  const i=current.current;if(!i)return;
  if(!own(i)){fail(i,'conflict');return;}
  if(method==='email'){put({...i,method,phase:'email'});setError(null);}
  else void action(i,()=>oauth(i,method));
 };
 const requestEmail=(address:string,resend=false)=>{
  const i=current.current;if(!i||!own(i))return;
  if((resend||error==='rate')&&Date.now()<resendAt)return;
  const addressText=address.trim();
  void action(i,async()=>{
   const sdk=auth().auth;
   const result=i.operation==='link'?(resend?await sdk.resend({type:'email_change',email:addressText}):await sdk.updateUser({email:addressText})):
     await sdk.signInWithOtp({email:addressText,options:{shouldCreateUser:false}});
   if(result.error)throw result.error;
   if(!live(i)||!own(i))return;
   setEmail(addressText);setResendAt(Date.now()+60_000);put({...i,phase:'code'});
  },reason=>{setError(reason);if(reason==='rate')setResendAt(Date.now()+60_000);});
 };
 const verifyEmail=(token:string)=>{
  const i=current.current;if(!i||!own(i)||!email)return;
  void action(i,async()=>{
   const result=await auth().auth.verifyOtp({type:i.operation==='link'?'email_change':'email',email,token:token.trim()});
   if(result.error)throw result.error;
   if(!live(i))return;
   if(!result.data.session || i.operation==='link' && result.data.session.user.id!==i.authId){fail(i,'conflict');return;}
   confirmedEmail.current=i.id;
   if(i.operation==='link')await account.recheckIdentity(i.authId!,i.owner!);
   if(live(i))put({...i,phase:'verify'});
  },reason=>{setError(reason);});
 };
 useEffect(()=>{
  if(!intent||!account.authResolved)return;
  if(intent.operation==='link' && !['failed','unavailable'].includes(intent.phase) && account.identity!==intent.authId){fail(intent,'conflict');return;}
  if(intent.phase==='switch' && running.current!==intent.id && (account.identity!==intent.authId || account.profileReady&&account.profile?.user_id!==intent.owner)){
   put({...intent,authId:null,owner:null,phase:'check'});return;
  }
  if(account.bootstrapError && intent.phase==='verify' && !account.profileReady && !account.booting){fail(intent,classify({code:account.bootstrapError}));return;}
  if(!['check','verify','consent'].includes(intent.phase) || running.current===intent.id)return;
  const i=intent;
  if(!live(i)){fail(i,'expired');return;}
  if(!account.identity){
   if(i.operation==='handoff' && i.phase==='check'){void action(i,()=>oauth(i,'telegram'));return;}
   if(i.phase==='verify' && !account.booting)fail(i,'retry');
   return;
  }
  if(!account.profileReady || !account.profile || i.phase==='consent'&&!account.ready)return;
  const identity=account.identity,profile=account.profile;
  const stillHere=()=>live(i)&&latest.current.identity===identity&&latest.current.profile?.user_id===profile.user_id;
  void action(i,async()=>{
   if(!own(i)||i.phase==='consent'&&i.authId&&(i.authId!==identity||i.owner!==profile.user_id)){fail(i,'conflict');return;}
   if(i.phase==='verify'){
    if(i.method!=='email'){
     if(!callback.current.code||callback.current.id!==i.id||activeOAuth()!==i.id){fail(i,'expired');return;}
     const exchanged=await completedOAuth(i.id);
     if(!stillHere())return;
     if(!exchanged||activeOAuth()!==i.id){fail(i,'retry');return;}
    }else if(confirmedEmail.current!==i.id){fail(i,'expired');return;}
    if(!i.method||profile.registered!==true||!profile.auth_methods?.includes(i.method)){fail(i,'conflict');return;}
   }
   if(i.chat){
    try{
     const chat=await gateway.chat(i.chat);
     if(!stillHere())return;
     if(chat.chat_code!==i.chat){fail(i,'unavailable');return;}
    }catch(e){
     if(!stillHere())return;
     if(e instanceof ApiError && e.status===404 && e.code==='chat_not_found'){
      put({...i,authId:identity,owner:profile.user_id,phase:i.operation==='handoff' && i.phase==='check'?'switch':'unavailable'});return;
     }
     if(e instanceof ApiError && e.status===403 && !account.ready && ['language_selection_required','age_confirmation_required','terms_acceptance_required','consent_required'].includes(e.code)){clearEntryUrl(true);put({...i,authId:identity,owner:profile.user_id,phase:'consent'});return;}
     throw e;
    }
    if(i.phase==='check'&&profile.registered!==true){put({...i,authId:identity,owner:profile.user_id,phase:'switch'});return;}
   }
   if(i.phase==='verify' && i.method!=='email' && activeOAuth()!==i.id){fail(i,'expired');return;}
   if(!account.ready){
    if(i.phase!=='consent'){clearEntryUrl(true);put({...i,authId:identity,owner:profile.user_id,phase:'consent'});}
    return;
   }
   if(i.target==='chat'&&i.chat)nav('chats/'+i.chat);
   else if(i.target==='profile')nav('profile');
   if(i.operation==='link')onVerified(i,profile);
   finish(i);
  });
 },[intent,account.authResolved,account.identity,account.profileReady,account.profile,account.ready,account.booting,account.bootstrapError,busy,gateway,nav,finish]);
 const changeEmail=()=>{const i=current.current;if(!i||busy)return;setError(null);put({...i,phase:'email'});};
 const backToMethods=()=>{const i=current.current;if(!i||busy)return;setError(null);setEmail('');put({...i,method:null,phase:'choose'});};
 const cancel=()=>{
  const i=current.current;if(!i)return;
  const exitToChats=i.operation==='handoff'||i.phase==='unavailable';
  finish(i);
  if(i.operation==='link'&&account.identity!==i.authId){nav('characters');return;}
  if(exitToChats)nav('chats');
 };
 const retry=()=>{
  const old=current.current;if(!old)return;
  const i=makeAuthIntent(old.operation,old.target,old.chat,old.authId,old.owner);
  i.method=old.method;i.scrollTop=old.scrollTop;i.purchase=old.purchase;
  if(!own(i)){cancel();return;}
  setError(null);setEmail('');setResendAt(0);put(i);callback.current={id:null,present:false,code:false,failed:false};clearEntryUrl();
  if(i.operation==='handoff'){
   if(!account.profileReady&&account.identity)account.restartBootstrap();
   return;
  }
  if(i.method==='email')put({...i,phase:'email'});
  else if(i.method)void action(i,()=>oauth(i,i.method as 'google'|'telegram'));
 };
 const switchAccount=()=>{
  const i=current.current;if(!i||i.phase!=='switch')return;
  void action(i,async()=>{
   if(latest.current.identity!==i.authId||latest.current.profile?.user_id!==i.owner){put({...i,authId:null,owner:null,phase:'check'});return;}
   await account.logout('local');
   if(live(i))await oauth(i,'telegram');
  });
 };
 const blocked=!!intent&&(intent.operation==='handoff'||intent.id===boot.intent?.id&&(boot.callback.present||boot.callback.failed||boot.callback.code))&&(intent.phase!=='consent'||account.ready);
 return {intent,error,busy,email,resendAt,blocked,choose,changeEmail,backToMethods,requestEmail,verifyEmail,cancel,retry,switchAccount,
  signIn:(method:AuthMethod)=>launch('signin','home',null,method),
  profileMethods:(method:AuthMethod)=>launch('link','profile',null,method),
  registerForPurchase:(request:PurchaseRequest)=>launch('link',request.chatCode?'chat':'profile',request.chatCode??null,null,undefined,request),
  registerFromChat:(chat:string,scrollTop?:number)=>launch('link','chat',chat,null,scrollTop)};
}
