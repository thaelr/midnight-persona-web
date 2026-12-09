import {useCallback,useEffect,useRef,useState} from 'react';
import {auth,completedOAuth,confirmedAddress,getAccountUser,telegramProvider} from './auth';
import {ApiError,type Gateway} from './gateway';
import {config,isConfigured} from './config';
import type {PurchaseRequest} from './purchaseAttempt';
import {activeAuthIntentKey,clearEntryUrl,isTelegramWebTarget,makeAuthIntent,parseAuthIntent,readAuthReturn,readEntry,telegramWebRoutes,validChatCode,type AuthIntent,type AuthMethod,type AuthTarget} from './authIntent';
import {consumeOAuthError} from './oauthCallback';
import type {WebProfile} from './types';

type Account={
 authResolved:boolean;identity:string|null;profile:WebProfile|null;profileReady:boolean;ready:boolean;booting:boolean;bootstrapError:string|null;
 isCurrentAccount:()=>boolean;googleConfigured:boolean;
 recheckIdentity:(id:string,owner:string,email?:string)=>Promise<WebProfile>;logout:(scope?:'global'|'local')=>Promise<void>;restartBootstrap:()=>void;
};
type Failure='sameEmail'|'emailTaken'|'retry'|'expired'|'conflict'|'code'|'rate'|'unavailable';
const storeKey=()=>activeAuthIntentKey(config.apiBaseUrl,config.supabaseUrl);
const activeKey=()=>storeKey()+':oauth';
function activeOAuth(){try{return localStorage.getItem(activeKey());}catch{return null;}}
function readStored(){try{return parseAuthIntent(sessionStorage.getItem(storeKey()));}catch{return null;}}
function occupiedMethod(method:AuthMethod|null,error:unknown){
 const code=(error as {code?:string}|null)?.code;
 return method==='email'?code==='email_exists'||code==='user_already_exists':
   method==='google'||method==='telegram'?code==='identity_already_exists'||method==='telegram'&&code==='telegram_identity_conflict':false;
}
function classify(error:unknown):Failure{
 const x=error as {code?:string;status?:number}|null;
 if(x?.status===429||x?.code==='over_email_send_rate_limit')return 'rate';
 if(['identity_already_exists','email_exists','user_already_exists','telegram_identity_conflict','email_conflict_identity_not_deletable','account_changed'].includes(x?.code??''))return 'conflict';
 if(['otp_expired','otp_disabled','invalid_credentials','validation_failed'].includes(x?.code??''))return 'code';
 return 'retry';
}
function initial(){
 const url=new URL(location.href),entry=readEntry(url),callback=readAuthReturn(url);
 const webTarget=isTelegramWebTarget(entry)?entry:null;
 const handoff=()=>makeAuthIntent('handoff',webTarget??'chat',webTarget?null:entry??null,null,null);
 const stored=readStored();
 const callbackError=callback.failed?{code:consumeOAuthError(new URL(url)).code}:null;
 const callbackFailure=classify(callbackError);
 if(callback.present||callback.failed||callback.code){
  const winning=stored && activeOAuth()===stored.id;
  const match=winning && stored.phase==='oauth' && callback.id===stored.id;
  if(match&&stored.operation==='link'&&callbackError&&occupiedMethod(stored.method,callbackError)){
   return {intent:{...stored,phase:isTelegramWebTarget(stored.target)?'telegram-proof' as const:'switch' as const},callback,problem:null};
  }
  if(match && callback.code && !callback.failed)return {intent:{...stored,phase:'verify' as const},callback,problem:null};
  const recovery=entry?handoff():makeAuthIntent('signin','home',null,null,null);
  if(stored && (callback.id!==stored.id||!winning))return {intent:{...recovery,phase:'failed' as const},callback,problem:'expired' as Failure,detached:true};
  return {intent:{...(stored??recovery),phase:'failed' as const},callback,problem:callbackFailure as Failure};
 }
 if(entry===null)return {intent:{...makeAuthIntent('signin','home',null,null,null),phase:'unavailable' as const},callback,problem:'unavailable' as Failure};
 if(entry && !(webTarget?stored?.target===webTarget:stored?.operation==='handoff'&&stored.chat===entry))return {intent:handoff(),callback,problem:null};
 if(stored?.phase==='oauth')return {intent:{...stored,phase:'failed' as const},callback,problem:'retry' as Failure};
 if(stored?.manageEmail)return {intent:{...stored,phase:'email' as const},callback,problem:null};
 if(stored?.operation==='link'&&stored.phase==='switch'&&stored.method==='email')return {intent:null,callback,problem:null};
 if(stored?.phase==='code')return {intent:{...stored,phase:'email' as const},callback,problem:null};
 return {intent:stored,callback,problem:null};
}

export function useAuthContinuity(gateway:Gateway,account:Account,nav:(route:string)=>void,onVerified:(intent:AuthIntent,profile:WebProfile,previousEmail?:string|null)=>void){
 const [boot]=useState(initial);
 const [intent,setIntent]=useState<AuthIntent|null>(boot.intent);
 const [error,setError]=useState<Failure|null>(boot.problem);
 const [busy,setBusy]=useState(false),[email,setEmail]=useState('');
 const [currentEmail,setCurrentEmail]=useState<string|null>();
 const [confirmCurrent,setConfirmCurrent]=useState(false),[codeVersion,setCodeVersion]=useState(0);
 const [resendAt,setResendAt]=useState(0);
 const current=useRef(intent),latest=useRef(account),running=useRef<string|null>(null);
 const confirmedEmail=useRef<string|null>(null);
 const telegramProof=useRef<{intent:string;identity:string;owner:string}|null>(null);
 const otpSignIn=useRef<{intent:string;identity:string}|null>(null);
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
 const guestLink=(i:AuthIntent)=>i.operation==='link'&&!i.manageEmail&&own(i)&&latest.current.profile?.registered===false;
 const finish=useCallback((i:AuthIntent)=>{
  if(current.current?.id!==i.id)return;
  if(activeOAuth()===i.id)localStorage.removeItem(activeKey());
  clearEntryUrl();put(null);setEmail('');setCurrentEmail(undefined);setConfirmCurrent(false);setBusy(false);setError(null);setResendAt(0);
 },[put]);
 useEffect(()=>{
  if((boot.problem||boot.callback.failed)&&(boot.callback.present||boot.callback.failed||boot.callback.code)){
   const url=new URL(location.href);url.searchParams.delete('code');
   const clean=consumeOAuthError(url);history.replaceState(history.state,'',clean.cleanUrl);
  }
 },[boot]);
 const fail=(i:AuthIntent,reason:Failure)=>{
  if(current.current?.id!==i.id)return;
  setBusy(false);setError(reason);put({...i,phase:'failed'});
 };
 const action=async(i:AuthIntent,work:()=>Promise<void>,onError?:(reason:Failure,cause:unknown)=>void)=>{
  if(!live(i)||running.current)return;
  running.current=i.id;setBusy(true);setError(null);
  try{await work();}catch(e){if(live(i)){const reason=classify(e);if(onError)onError(reason,e);else fail(i,reason);}}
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

 const offerAccountSwitch=(i:AuthIntent,error:unknown)=>{
  if(live(i)&&i.operation==='link'&&isTelegramWebTarget(i.target)&&own(i)&&occupiedMethod('telegram',error)){
   put({...i,phase:'telegram-proof'});return true;
  }
  if(!live(i)||!guestLink(i)||!occupiedMethod(i.method,error))return false;
  put({...i,phase:'switch'});return true;
 };
 const oauth=async(i:AuthIntent,method:'google'|'telegram')=>{
  if(!own(i))throw {code:'account_changed'};
  if(!isConfigured()||method==='google'&&!latest.current.googleConfigured||method==='telegram'&&!config.telegramAuthProvider){fail(i,'unavailable');return;}
  const next={...i,method,phase:'oauth' as const};put(next);
  if(readStored()?.id!==i.id){fail(i,'unavailable');return;}
  try{localStorage.setItem(activeKey(),i.id);}catch{fail(i,'unavailable');return;}
  const redirect=new URL('/',location.origin);redirect.searchParams.set('auth_return',i.id);
  if(isTelegramWebTarget(i.target)){redirect.searchParams.set('entry','telegram');redirect.hash=telegramWebRoutes[i.target];}
  if(i.operation==='handoff'&&i.chat){redirect.searchParams.set('entry','telegram');redirect.searchParams.set('chat',i.chat);}
  const input={provider:method==='telegram'?telegramProvider(config.telegramAuthProvider):'google' as const,options:{redirectTo:redirect.href}};
  const result=i.operation==='link'?await auth().auth.linkIdentity(input):await auth().auth.signInWithOAuth(input);
  if(result.error&&!offerAccountSwitch(next,result.error))throw result.error;
 };
 function launch(operation:'signin'|'link',target:AuthTarget,chat:string|null,method:AuthMethod|null,scrollTop?:number,purchase?:PurchaseRequest){
  if(current.current||running.current)return;
  if(operation==='link'&&(!account.identity||!account.profileReady||!account.isCurrentAccount()))return;
  if(chat&&!validChatCode(chat))return;
  const i=makeAuthIntent(operation,target,chat,operation==='link'?account.identity:null,operation==='link'?account.profile?.user_id??null:null);
  if(scrollTop!==undefined)i.scrollTop=scrollTop;
  if(purchase)i.purchase=purchase;
  i.method=method;i.phase=method==='email'?'email':'choose';
  if(operation==='link'&&target==='profile'&&method==='email'&&account.profile?.registered===true)i.manageEmail=true;
  setError(null);setEmail('');setResendAt(0);put(i);
  if(method&&method!=='email')void action(i,()=>oauth(i,method));
 }
 const choose=(method:AuthMethod)=>{
  const i=current.current;if(!i||running.current)return;
  if(!own(i)){fail(i,'conflict');return;}
  if(method==='email'){put({...i,method,phase:'email'});setError(null);}
  else void action(i,()=>oauth(i,method));
 };
 useEffect(()=>{
  if(!intent?.manageEmail||intent.phase!=='email'||currentEmail!==undefined||!account.profileReady||!own(intent))return;
  void action(intent,async()=>{
   const user=await getAccountUser(intent.authId!);
   if(live(intent)&&own(intent))setCurrentEmail(user.email?.trim()||null);
  });
 },[intent,currentEmail,account.profileReady]);

 const emailRecipient=confirmCurrent?currentEmail??'':email;
 const emailError=(reason:Failure,cause:unknown)=>{
  setError(occupiedMethod('email',cause)?'emailTaken':reason);
  if(reason==='rate')setResendAt(Date.now()+60_000);
 };
 const requestEmail=(address:string,resend=false)=>{
  const i=current.current;if(!i||!own(i)||i.manageEmail&&currentEmail===undefined)return;
  if((resend||error==='rate')&&Date.now()<resendAt)return;
  const addressText=address.trim();
  if(i.manageEmail&&currentEmail?.toLowerCase()===addressText.toLowerCase()){
   setError('sameEmail');return;
  }
  if(!resend&&!running.current)setEmail(addressText);
  void action(i,async()=>{
   const sdk=auth().auth;
   if(i.operation==='link'){
    const user=await getAccountUser(i.authId!);
    if(!live(i)||!own(i))return;
    if(i.manageEmail&&(user.email?.trim()||null)!==currentEmail)throw {code:'account_changed'};
    if(resend&&user.new_email&&user.new_email.toLowerCase()!==addressText.toLowerCase())throw {code:'account_changed'};
   }
   // GoTrue locates the pending change by the existing address. Without one,
   // repeating the authenticated update is the way to request a fresh code.
   const result=i.operation==='link'?(resend&&currentEmail?
     await sdk.resend({type:'email_change',email:currentEmail}):await sdk.updateUser({email:addressText})):
     await sdk.signInWithOtp({email:addressText,options:{shouldCreateUser:false}});
   if(result.error){
    if(offerAccountSwitch(i,result.error))return;
    throw result.error;
   }
   if(!live(i)||!own(i))return;
   setEmail(addressText);setConfirmCurrent(Boolean(currentEmail));setCodeVersion(v=>v+1);
   setResendAt(Date.now()+60_000);put({...i,method:'email',phase:'code'});
  },emailError);
 };
 const verifyEmail=(token:string)=>{
  const i=current.current;if(!i||!own(i)||!emailRecipient)return;
  void action(i,async()=>{
   if(i.operation==='link'){
    const user=await getAccountUser(i.authId!);
    if(!live(i)||!own(i))return;
    if(confirmedAddress(user)?.toLowerCase()!==email.toLowerCase()){
     if(user.new_email&&user.new_email.toLowerCase()!==email.toLowerCase())throw {code:'account_changed'};
     const result=await auth().auth.verifyOtp({type:'email_change',email:emailRecipient,token:token.trim()});
     if(result.error){
      if(offerAccountSwitch(i,result.error))return;
      throw result.error;
     }
     if(!live(i)||!own(i))return;
     const verifiedId=result.data.session?.user.id??result.data.user?.id;
     if(verifiedId&&verifiedId!==i.authId){fail(i,'conflict');return;}
     if(!result.data.session&&confirmCurrent){setConfirmCurrent(false);setCodeVersion(v=>v+1);return;}
    }
    await account.recheckIdentity(i.authId!,i.owner!,email);
   }else{
    const result=await auth().auth.verifyOtp({type:'email',email,token:token.trim()});
    if(result.error)throw result.error;
    if(!result.data.session){fail(i,'retry');return;}
    const user=result.data.session.user;
    if((result.data.user&&result.data.user.id!==user.id)||
       confirmedAddress(user)?.toLowerCase()!==email.trim().toLowerCase()){fail(i,'conflict');return;}
    otpSignIn.current={intent:i.id,identity:user.id};
   }
   if(!live(i)||!own(i))return;
   confirmedEmail.current=i.id;
   put({...i,phase:'verify'});
  },emailError);
 };
 useEffect(()=>{
  if(!intent||!account.authResolved)return;
  if(intent.operation==='link' && !['failed','unavailable'].includes(intent.phase) && account.identity!==intent.authId && !(intent.phase==='switch'&&running.current===intent.id)){fail(intent,'conflict');return;}
  if(intent.phase==='switch'&&intent.operation==='link'){
   if(account.profileReady&&!guestLink(intent))fail(intent,'conflict');
   else if(account.bootstrapError&&!account.booting)fail(intent,'retry');
   return;
  }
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
   const changedTelegramOwner=i.phase==='verify' && i.operation==='link' && i.method==='telegram' &&
     i.authId===identity && i.owner!==profile.user_id;
   if((!own(i)&&!changedTelegramOwner)||i.phase==='consent'&&i.authId&&(i.authId!==identity||i.owner!==profile.user_id)){fail(i,'conflict');return;}
   if(i.phase==='verify'){
    if(i.method!=='email'){
     if(!callback.current.code||callback.current.id!==i.id||activeOAuth()!==i.id){fail(i,'expired');return;}
     const exchanged=await completedOAuth(i.id);
     if(!stillHere())return;
     if(!exchanged||activeOAuth()!==i.id){fail(i,'retry');return;}
    }else if(confirmedEmail.current!==i.id){fail(i,'expired');return;}
    // GoTrue can deliver an OTP to a verified Google mailbox without adding a
    // permanent email identity. Its proof belongs only to this sign-in and UID.
    const emailSignIn=i.operation==='signin'&&i.method==='email';
    const verifiedMethod=emailSignIn ? otpSignIn.current?.intent===i.id&&otpSignIn.current.identity===identity :
      i.manageEmail||!!i.method&&profile.auth_methods?.includes(i.method);
    if(!i.method||profile.registered!==true||!verifiedMethod){fail(i,'conflict');return;}
    if(changedTelegramOwner){
     if(profile.pending_account_merge?.previous_user_id!==i.owner){
      // Another tab may have acknowledged the merge. Only the verified current
      // session survives. No action, chat or purchase from the old owner resumes.
      finish(i);nav(isTelegramWebTarget(i.target)?telegramWebRoutes[i.target]:'profile');return;
     }
     // A verified Telegram return can retire an empty web profile. An intent to
     // spend on that profile cannot be carried over to its successor.
     put({...i,owner:profile.user_id,purchase:undefined,scrollTop:undefined});return;
    }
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
   if(isTelegramWebTarget(i.target)){
    const proof=telegramProof.current;
    if(proof?.intent===i.id){
     if(proof.identity!==identity||proof.owner!==profile.user_id){fail(i,'conflict');return;}
    }else if(!profile.auth_methods?.includes('telegram')){
     const bound={...i,operation:'link' as const,method:'telegram' as const,authId:identity,owner:profile.user_id};
     put(bound);
     if(config.telegramAuthProvider)await oauth(bound,'telegram');
     else put({...bound,phase:'telegram-proof'});
     return;
    }
   }
   if(i.target==='chat'&&i.chat)nav('chats/'+i.chat);
   else if(isTelegramWebTarget(i.target))nav(telegramWebRoutes[i.target]);
   else if(i.target==='profile')nav('profile');
   if(i.operation==='link')onVerified(i,profile,currentEmail);
   finish(i);
  });
 },[intent,account.authResolved,account.identity,account.profileReady,account.profile,account.ready,account.booting,account.bootstrapError,busy,gateway,nav,finish]);
 const changeEmail=()=>{const i=current.current;if(!i||busy)return;setError(null);setConfirmCurrent(false);put({...i,phase:'email'});};
 const backToMethods=()=>{const i=current.current;if(!i||busy)return;setError(null);setEmail('');put({...i,method:null,phase:'choose'});};
 const cancel=()=>{
  const i=current.current;if(!i||i.phase==='switch'&&running.current===i.id)return;
  const exitToChats=i.operation==='handoff'||i.phase==='unavailable';
  finish(i);
  if(i.target==='access'){nav('profile');return;}
  if(i.target==='characters'){nav('characters');return;}
  if(i.operation==='link'&&account.identity!==i.authId){nav('characters');return;}
  if(exitToChats)nav('chats');
  else if(i.operation==='link'&&i.phase==='switch'&&callback.current.id===i.id){
   nav(i.target==='chat'&&i.chat?'chats/'+i.chat:'profile');
  }
 };
 const retry=()=>{
  const old=current.current;if(!old)return;
  const verifiedReturn=old.method==='email'?confirmedEmail.current===old.id:
    callback.current.id===old.id&&callback.current.code&&activeOAuth()===old.id;
  if(old.phase==='failed'&&account.identity&&account.bootstrapError&&!account.profileReady&&verifiedReturn&&
     (old.operation!=='link'||account.identity===old.authId)){
   setError(null);account.restartBootstrap();put({...old,phase:'verify'});return;
  }
  const i=makeAuthIntent(old.operation,old.target,old.chat,old.authId,old.owner);
  i.method=old.method;i.scrollTop=old.scrollTop;i.purchase=old.purchase;i.manageEmail=old.manageEmail;
  if(!own(i)){cancel();return;}
  setError(null);setEmail('');setCurrentEmail(undefined);setConfirmCurrent(false);setResendAt(0);put(i);callback.current={id:null,present:false,code:false,failed:false};clearEntryUrl();
  if(i.operation==='handoff'){
   if(!account.profileReady&&account.identity)account.restartBootstrap();
   return;
  }
  if(i.method==='email')put({...i,phase:'email'});
  else if(i.method)void action(i,()=>oauth(i,i.method as 'google'|'telegram'));
 };
 const switchAccount=()=>{
  const i=current.current;if(!i||i.phase!=='switch')return;
  if(i.operation==='link'){
   if(!guestLink(i)||!latest.current.isCurrentAccount()||!i.method)return;
   const method=i.method;
   void action(i,async()=>{
    await account.logout('local');
    if(!live(i))return;
    finish(i);running.current=null;
    nav('characters');
    callback.current={id:null,present:false,code:false,failed:false};
    const next=makeAuthIntent('signin','home',null,null,null);
    next.method=method;next.phase=method==='email'?'email':'choose';put(next);
    if(method==='email')setEmail(email);
    else await action(next,()=>oauth(next,method));
   },reason=>{setError(reason);});
   return;
  }
  void action(i,async()=>{
   if(latest.current.identity!==i.authId||latest.current.profile?.user_id!==i.owner){put({...i,authId:null,owner:null,phase:'check'});return;}
   await account.logout('local');
   if(live(i))await oauth(i,'telegram');
  });
 };
 const completeTelegramLink=(canonicalOwner:string)=>{
  const i=current.current;
  if(!i||i.phase!=='telegram-proof'||!i.authId||!live(i)||!own(i))return;
  telegramProof.current={intent:i.id,identity:i.authId,owner:canonicalOwner};
  account.restartBootstrap();
  put({...i,operation:'handoff',phase:'check',authId:null,owner:null});
 };
 const blocked=!!intent&&(isTelegramWebTarget(intent.target)||intent.operation==='handoff'||intent.id===boot.intent?.id&&(boot.callback.present||boot.callback.failed||boot.callback.code))&&(intent.phase!=='consent'||account.ready);
 return {intent,error,busy,email,emailRecipient,currentEmail,confirmCurrent,codeVersion,resendAt,blocked,
  canRegister:!!intent&&guestLink(intent),choose,changeEmail,backToMethods,requestEmail,verifyEmail,cancel,retry,switchAccount,completeTelegramLink,
  signIn:(method:AuthMethod)=>launch('signin','home',null,method),
  profileMethods:(method:AuthMethod)=>launch('link','profile',null,method),
  registerForPurchase:(request:PurchaseRequest)=>launch('link',request.chatCode?'chat':'profile',request.chatCode??null,null,undefined,request),
  registerFromChat:(chat:string,scrollTop?:number)=>launch('link','chat',chat,null,scrollTop)};
}
