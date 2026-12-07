import {createClient,type Provider,type User} from '@supabase/supabase-js';
import {config,isConfigured} from './config';
import {activeAuthIntentKey,expectedOAuthReturn} from './authIntent';
let client:ReturnType<typeof createClient>|null=null;
let callbackCompletion:Promise<string|null>=Promise.resolve(null);
export function auth(){
 if(!isConfigured())throw new Error('Вход станет доступен после подключения сервиса.');
 if(client)return client;
 const url=new URL(location.href);
 const intent=expectedOAuthReturn(activeAuthIntentKey(config.apiBaseUrl,config.supabaseUrl),url);
 client=createClient(config.supabaseUrl,config.supabasePublishableKey,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:Boolean(intent)}});
 if(intent){
  // Auth JS 2.76 removes the code only after its PKCE exchange succeeds.
  // A recovered session with a lost verifier also initializes successfully, leaving the code in place.
  callbackCompletion=client.auth.initialize().then(({error})=>{
   const after=new URL(location.href);
   return !error&&!after.searchParams.has('code')&&after.searchParams.get('auth_return')===intent.id?intent.id:null;
  }).catch(()=>null);
 }
 return client;
}
export async function completedOAuth(id:string){auth();return await callbackCompletion===id;}
export async function getAccountUser(id:string){
 const {data,error}=await auth().auth.getUser();
 if(error)throw error;
 if(data.user?.id!==id)throw {code:'account_changed'};
 return data.user;
}
export function confirmedAddress(user:User){
 const email=user.email?.trim();
 return !user.is_anonymous&&email&&user.email_confirmed_at&&Number.isFinite(Date.parse(user.email_confirmed_at))?email:null;
}
export async function getToken(){if(!isConfigured())return null;const {data,error}=await auth().auth.getSession();if(error)throw error;return data.session?.access_token??null;}
export function localeLanguage(locale?:string,supported:string[]=['ru','en','ar']):string|null{if(!locale?.trim())return null;const normalized=locale.trim().toLowerCase().replaceAll('_','-'),parts=normalized.split('-'),language=parts[0],country=parts.slice(1).find(p=>p.length===2);const exact=supported.find(l=>l.toLowerCase()===normalized)||supported.find(l=>l.toLowerCase()===language);if(exact)return exact;const fallback=['uk','be','kk','ky','tg','uz','tk','hy','az','mo'].includes(language)||['ru','by','ua','kz','kg','tj','uz','tm','am','az','md'].includes(country??'')?'ru':'en';return supported.includes(fallback)?fallback:null;}

/** 2.76.1 serializes provider strings in the PKCE URL; custom IDs predate its union type. */
export function telegramProvider(value:string):Provider {if(!/^custom:[a-z0-9][a-z0-9:-]{0,42}$/.test(value))throw new Error('telegram_provider_unavailable');return value as Provider;}

/** Public GoTrue settings reflect the enabled built-in providers for this project. */
export async function getSignInProviders(signal:AbortSignal){
 const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/auth/v1/settings',{headers:{apikey:config.supabasePublishableKey},signal,credentials:'omit',redirect:'error'});
 if(!response.ok)throw new Error('auth_settings_unavailable');
 const {external}=await response.json();
 return {guest:external?.anonymous_users!==false,google:external?.google!==false,email:external?.email!==false};
}
