import type {Notify} from './notifications';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import type {Session} from '@supabase/supabase-js';
import {setActivity} from './activity';
import {auth,completedOAuth,confirmedAddress,getAccountUser,getSignInProviders} from './auth';
import {config,isConfigured} from './config';
import {reportError} from './diagnostics';
import {ApiError,type Gateway} from './gateway';
import {useCopy,useLocalization} from './localization';
import {activeAuthIntentKey,expectedOAuthReturn,readAuthReturn} from './authIntent';
import {clearPrivateQueries,queryClient,serverKey} from './queries';
import type {WebProfile} from './types';
import type {WelcomeStep} from '../WelcomeScreen';

export function errorText(error:unknown,t:(ru:string,en:string)=>string){if(error instanceof ApiError){if(error.status===401)return t("Сессия истекла. Войди ещё раз.","Your session expired. Please sign in again.");if(error.status===403)return t("Для продолжения нужно подтвердить возраст и условия.","Please confirm your age and accept the terms.");if(error.code==='network_error'||error.code==='request_timeout')return t("Не удалось связаться с сервисом. Проверь соединение и попробуй ещё раз.","Could not reach the service. Check your connection and try again.");}return t("Не удалось выполнить действие. Попробуй ещё раз.","That did not work. Please try again.");}

/** Supabase identifies the session. Gateway bootstrap supplies the internal account used for private data. */
export function useAccountSession(gateway:Gateway, resetPrivateUI:()=>void, notify:Notify) {
 const t=useCopy();
 const {language,setLanguage}=useLocalization();
 const [linkReturn]=useState(()=>{
   const stored=expectedOAuthReturn(activeAuthIntentKey(config.apiBaseUrl,config.supabaseUrl),new URL(location.href));
   return stored?.operation==='link'?stored:null;
 });
 const [session,setSession]=useState<Session|null>(null),[booting,setBooting]=useState(isConfigured()),[authBusy,setAuthBusy]=useState(false),[authError,setAuthError]=useState('');
 const [bootstrapError,setBootstrapError]=useState<string|null>(null);
 const [authResolved,setAuthResolved]=useState(!isConfigured());
 const [consentChecked,setConsentChecked]=useState(false);
 const [inviteDone,setInviteDone]=useState(false),[entering,setEntering]=useState(false);
 const enterRef=useRef(false);
 const [profileOwner,setProfileOwner]=useState<string|null>(null),[bootAttempt,setBootAttempt]=useState(0);const identity=session?.user.id??null;const identityRef=useRef(identity);const accountEpoch=useRef(0);
 const acceptSession=(next:Session|null)=>{
   const id=next?.user.id??null;
   if(id!==identityRef.current){accountEpoch.current++;identityRef.current=id;}
   setSession(next);
 };
 const profileQuery=useQuery({queryKey:['private',config.apiBaseUrl,identity,'profile'],queryFn:({signal})=>gateway.me(signal),enabled:!!identity&&profileOwner===identity,staleTime:60_000});
 const profile=profileQuery.error instanceof ApiError&&[401,403].includes(profileQuery.error.status)?null:profileQuery.data??null;const profileRef=useRef(profile);profileRef.current=profile;
 const profileReady=Boolean(identity&&profileOwner===identity&&profile);
 const ready=Boolean(profileReady && profile?.language_confirmed_at && profile.age_confirmed_at && profile.terms_accepted_at);
 const owner=profile?.user_id??'';
 const epoch=accountEpoch.current;
 const isCurrentAccount=useCallback(
   ()=>ready && epoch===accountEpoch.current && identity===identityRef.current && owner===profileRef.current?.user_id,
   [ready,epoch,identity,owner]
 );
 const onProfile=useCallback((p:WebProfile)=>{queryClient.setQueryData(['private',config.apiBaseUrl,identity,'profile'],p);},[identity]);
 const updateCurrentProfile=(next:WebProfile,selectedLanguage?:string)=>{
   if(!isCurrentAccount()||next.user_id!==owner)return;
   if(selectedLanguage)setLanguage(next.language||selectedLanguage);
   onProfile(next);
 };
 const restartBootstrap=()=>{setProfileOwner(null);setBootstrapError(null);setBooting(Boolean(identityRef.current));setBootAttempt(n=>n+1);};
 const acknowledgeAccountMerge=useCallback(async(mergeId:string)=>{
   const stillPending=()=>isCurrentAccount() && profileRef.current?.pending_account_merge?.merge_id===mergeId;
   if(!stillPending())return;
   await gateway.acknowledgeAccountMerge(mergeId);
   if(!stillPending())return;
   const queryKey=['private',config.apiBaseUrl,identity,'profile'];
   await queryClient.cancelQueries({queryKey,exact:true});
   if(!stillPending())return;
   queryClient.setQueryData<WebProfile>(queryKey,p=>p?.pending_account_merge?.merge_id===mergeId?{...p,pending_account_merge:null}:p);
 },[gateway,identity,isCurrentAccount]);
 useEffect(()=>{setActivity('initialization',!authResolved||Boolean(session&&(booting||profileOwner!==identity)));},[authResolved,booting,identity,profileOwner]);
 useLayoutEffect(()=>{if(profile?.language&&profile.language_confirmed_at)setLanguage(profile.language,false);},[profile?.language,profile?.language_confirmed_at,setLanguage]);
 useEffect(()=>{
   if(!isConfigured())return;
   let active=true,observedSession=false;
   const {data:{subscription}}=auth().auth.onAuthStateChange((_event,next)=>{
     if(active){observedSession=true;acceptSession(next);}
   });
   auth().auth.getSession().then(({data,error})=>{
     if(!active)return;
     if(error)setAuthError(errorText(error,t));
     if(!observedSession)acceptSession(data.session);
     if(!identityRef.current)setBooting(false);
   }).catch(error=>{if(active){setAuthError(errorText(error,t));setBooting(false);}}).finally(()=>{if(active)setAuthResolved(true);});
   return()=>{active=false;subscription.unsubscribe();};
 },[]);
 useEffect(()=>{
   const epoch=++accountEpoch.current;
   let mounted=true;
   const active=()=>mounted && epoch===accountEpoch.current && identity===identityRef.current;
   setProfileOwner(null);setConsentChecked(false);setAuthBusy(false);
   resetPrivateUI();
   const clearing=clearPrivateQueries(gateway);
   if(!identity){setBooting(false);return;}
   setBooting(true);setAuthError('');setBootstrapError(null);
   async function bootstrap(){
     try{
       await clearing;
       if(!active())return;
       if(linkReturn && sessionStorage.getItem(activeAuthIntentKey(config.apiBaseUrl,config.supabaseUrl)) && readAuthReturn(new URL(location.href)).id===linkReturn.id){
         if(!await completedOAuth(linkReturn.id))throw new ApiError(400,'oauth_incomplete');
         if(linkReturn.authId!==identity)throw new ApiError(409,'account_changed');
         const result=await auth().auth.refreshSession();
         if(result.error)throw result.error;
         if(!active()||result.data.session?.user.id!==identity)return;
       }
       const next=await gateway.bootstrap();
       if(!active())return;
       setProfileOwner(identity);onProfile(next);
     }catch(error){
       if(!active())return;
       setBootstrapError(error instanceof ApiError?error.code:'bootstrap_failed');setAuthError(errorText(error,t));reportError('auth','bootstrap',error);
       enterRef.current=false;setEntering(false);
     }finally{if(active())setBooting(false);}
   }
   void bootstrap();
   return ()=>{mounted=false;};
 },[gateway,identity,bootAttempt,resetPrivateUI,onProfile]);
 useEffect(()=>{if(!session){enterRef.current=false;setEntering(false);setInviteDone(false);return;}if(!enterRef.current)setInviteDone(true);},[session]);
 useEffect(()=>{if(profileReady&&inviteDone){enterRef.current=false;setEntering(false);}},[profileReady,inviteDone]);
 const logout=async(scope:'global'|'local'='global')=>{
   const originalIdentity=identityRef.current,epoch=++accountEpoch.current;
   await clearPrivateQueries(gateway);
   if(epoch!==accountEpoch.current){
     if(scope==='local')throw new ApiError(409,'account_changed');
     return;
   }
   const {error}=await auth().auth.signOut({scope});
   if(error){if(scope==='local')throw error;notify(errorText(error,t),'error');return;}
   if(scope==='local'&&identityRef.current&&identityRef.current!==originalIdentity)throw new ApiError(409,'account_changed');
   if(epoch===accountEpoch.current){acceptSession(null);setProfileOwner(null);}
 };
 useEffect(()=>{
   const lost=()=>{
     accountEpoch.current++;
     void clearPrivateQueries(gateway);
     resetPrivateUI();setConsentChecked(false);setProfileOwner(null);setBooting(false);setAuthBusy(false);
     setAuthError(t('Сессия истекла. Войди ещё раз.','Your session expired. Please sign in again.'));
   };
   window.addEventListener('mp-session-expired',lost);
   return ()=>window.removeEventListener('mp-session-expired',lost);
 },[gateway,resetPrivateUI,t]);
 const providers=useQuery({queryKey:['public',config.supabaseUrl,'auth-providers'],queryFn:({signal})=>getSignInProviders(signal),enabled:authResolved&&isConfigured(),staleTime:300_000});
 const enter=async()=>{if(enterRef.current)return;if(session){setInviteDone(true);return;}enterRef.current=true;setEntering(true);setInviteDone(false);setAuthError('');if(!isConfigured()){enterRef.current=false;setEntering(false);return;}setAuthBusy(true);try{const {error}=await auth().auth.signInAnonymously();if(error)throw error;}catch(error){setAuthError(errorText(error,t));enterRef.current=false;setEntering(false);}finally{setAuthBusy(false);}};
 const enterSettled=useCallback(()=>setInviteDone(true),[]);
 const consent=async()=>{
   const epoch=accountEpoch.current;
   setAuthBusy(true);setAuthError('');
   try{
     if(!profile?.age_confirmed_at)await gateway.confirmAge();
     if(epoch!==accountEpoch.current)return;
     const next=await gateway.acceptTerms();
     if(epoch===accountEpoch.current)onProfile(next);
   }catch(error){if(epoch===accountEpoch.current)setAuthError(errorText(error,t));}
   finally{if(epoch===accountEpoch.current)setAuthBusy(false);}
 };
 const chooseLanguage=async(l:string)=>{
   const epoch=accountEpoch.current;setAuthError('');setAuthBusy(true);
   try {
     const p=await gateway.updateProfile({language:l});
     if(epoch!==accountEpoch.current)return false;
     setLanguage(p.language||l);
     onProfile(p);return true;
   } catch(e) {
     if(epoch!==accountEpoch.current)return false;
     const message=errorText(e,t);
     if(ready)notify(message,'error');else setAuthError(message);
     return false;
   } finally {if(epoch===accountEpoch.current)setAuthBusy(false);}
 };
 const recheckIdentity=async(id:string,owner:string,email?:string)=>{
   const epoch=accountEpoch.current;
   const current=()=>epoch===accountEpoch.current && identityRef.current===id && profileRef.current?.user_id===owner;
   if(!current())throw new ApiError(409,'account_changed');
   const result=await auth().auth.refreshSession();
   if(result.error)throw result.error;
   if(!current()||result.data.session?.user.id!==id)throw new ApiError(409,'account_changed');
   const address=email?confirmedAddress(await getAccountUser(id)):null;
   if(!current())throw new ApiError(409,'account_changed');
   if(email&&address?.toLowerCase()!==email.toLowerCase())throw new ApiError(409,'email_unconfirmed');
   const next=await gateway.bootstrap();
   if(!current())throw new ApiError(409,'account_changed');
   if(next.user_id!==owner){restartBootstrap();throw new ApiError(409,'account_changed');}
   if(address){
     const confirmedEmailQueries={predicate:({queryKey}: {queryKey:readonly unknown[]})=>
       queryKey[0]==='private'&&queryKey[1]===config.apiBaseUrl&&queryKey[2]===owner&&queryKey[4]==='confirmed-email'&&queryKey[5]===id};
     await queryClient.cancelQueries(confirmedEmailQueries);
     if(!current())throw new ApiError(409,'account_changed');
     queryClient.setQueriesData(confirmedEmailQueries,address);
     queryClient.setQueryData(serverKey(owner,language,'confirmed-email',id),address);
   }
   onProfile(next);return next;
 };
 const step:WelcomeStep=!profileReady?'invitation':!profile?.language_confirmed_at?(inviteDone?'language':'invitation'):'consent';
 return {
   profile,profileReady,ready,owner,isCurrentAccount,acknowledgeAccountMerge,updateCurrentProfile,refreshProfile:profileQuery.refetch,
   signedIn:Boolean(session),identity,authResolved,booting,bootstrapError,logout,recheckIdentity,chooseLanguage,restartBootstrap,
   googleConfigured:isConfigured()&&providers.data?.google!==false,
   welcome:{
     step,busy:authBusy,entering,error:authError,consentChecked,
     enterAvailable:isConfigured()&&providers.data?.guest!==false,
     googleAvailable:!session&&isConfigured()&&providers.data?.google!==false,
     telegramAvailable:!session&&isConfigured()&&Boolean(config.telegramAuthProvider),
     emailAvailable:isConfigured()&&providers.data?.email!==false,
     onEnter:enter,onEnterSettled:enterSettled,onLanguage:chooseLanguage,
     onConsent:consent,onConsentChange:setConsentChecked
   }
 };
}
