import {expect,type BrowserContext} from '@playwright/test';
import {createHash} from 'node:crypto';
import {chat,mockApp,profile,userId as authId} from './fixtures';

export const owner='u1234567',code='c123abcd',entry='/?entry=telegram&chat='+code;
export const historical={id:'h:123',role:'assistant',text:'Prior Telegram history',source:'telegram',scene_session_id:'scene1',turn_no:1,created_at:'2026-01-01T00:00:00Z'};
export type Method='google'|'telegram'|'email';
export function session(methods:Method[],id=authId,email?:string){
 const exp=Math.floor(Date.now()/1000)+3600,provider=methods[0]??'anonymous';
 const confirmed=Boolean(email && methods.includes('email'));
 const token=[{alg:'HS256',typ:'JWT'},{sub:id,exp,is_anonymous:!methods.length}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.fixture';
 return {user:{id,...(confirmed?{email,email_confirmed_at:profile.age_confirmed_at}:{}),aud:'authenticated',role:'authenticated',is_anonymous:!methods.length,app_metadata:{provider},user_metadata:{},identities:methods.map(method=>({user_id:id,provider:method==='telegram'?'custom:telegram':method,identity_data:method==='email'?{email}:{}})),created_at:profile.age_confirmed_at},access_token:token,expires_in:3600,expires_at:exp,refresh_token:'fixture-refresh',token_type:'bearer'};
}
export async function fixture(context:BrowserContext,initial:'guest'|'member'|'none',options:{consent?:boolean;ownedStatus?:number;callback?:'cancel'|'stale'|'foreign';providerConflict?:boolean;exhausted?:boolean;language?:'ru'|'en'|'ar';memberMethods?:Method[];email?:string}={}){
 const result=await mockApp(context,{session:false,chats:1,language:options.language});
 const methods:Method[]=initial==='member'?[...(options.memberMethods??['telegram'])]:[];
 let id=authId,accepted=10,ownedStatus=options.ownedStatus??200,consent=options.consent!==false,pending:Method|null=null,challenge='',lastRedirect='';
 const calls={oauth:0,linked:0,exchange:0,refresh:0,guest:0,logout:0,owned:0,history:0,sends:0,emailLink:0,emailSignIn:0,emailResend:0,verifications:[] as string[],boot:[] as {auth:string;owner:string;used:number;limit:number;methods:Method[];balance:number}[]};
 const q=()=>({used:accepted,limit:methods.length?20:10,registered_limit:20,registration_available:!methods.length});
 const account=()=>({...profile,language:options.language??profile.language,user_id:owner,registered:!!methods.length,auth_methods:[...methods],message_quota:q(),entitlements:{free_video_passes:3},terms_accepted_at:consent?profile.terms_accepted_at:null});
 if(initial!=='none'){
  await context.addInitScript(seed=>{if(!sessionStorage.getItem('fixture-initialized')){sessionStorage.setItem('fixture-initialized','1');localStorage.setItem('sb-mp-test-auth-token',JSON.stringify(seed));}},session(methods,authId,options.email));
 }
 await context.route('**/auth/v1/**',async r=>{
  const req=r.request(),url=new URL(req.url()),path=url.pathname.split('/auth/v1/')[1];
  const body=req.postDataJSON()??{},reply=(value:unknown,status=200)=>r.fulfill({json:value,status});
  const denied=(code:string)=>r.fulfill({status:422,headers:{'X-Supabase-Api-Version':'2024-01-01'},json:{code,error_code:code,msg:code}});
  if(path==='settings')return reply({external:{google:true,email:true,anonymous_users:true}});
  if(path==='signup'){calls.guest++;return reply(session([]));}
  if(path==='authorize'||path==='user/identities/authorize'){
   const link=path.startsWith('user/');
   if(link){calls.linked++;expect(JSON.parse(Buffer.from(req.headers().authorization!.split('.')[1],'base64url').toString()).sub).toBe(id);if(options.providerConflict)return denied('identity_already_exists');}else calls.oauth++;
   const provider=url.searchParams.get('provider');expect(['google','custom:telegram']).toContain(provider);
   pending=provider==='google'?'google':'telegram';challenge=url.searchParams.get('code_challenge')!;
   expect(url.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
   const redirect=new URL(url.searchParams.get('redirect_to')!);
   expect(redirect.origin+redirect.pathname).toBe((process.env.MP_DESIGN_BASE_URL??'http://127.0.0.1:5177')+'/');
   expect(redirect.searchParams.get('auth_return')).toMatch(/^[a-f0-9-]{36}$/);
   if(options.callback==='cancel')redirect.searchParams.set('error','access_denied');
   else redirect.searchParams.set('code','local-code');
   if(options.callback==='stale')redirect.searchParams.set('auth_return','00000000-0000-4000-8000-000000000099');
   lastRedirect=redirect.href;
   return link?reply({url:redirect.href}):r.fulfill({status:302,headers:{location:redirect.href}});
  }
  if(path==='token'){
   if(url.searchParams.get('grant_type')==='pkce'){
    calls.exchange++;expect(body.auth_code).toBe('local-code');expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(challenge);
    if(pending&&!methods.includes(pending))methods.push(pending);
    if(options.exhausted)accepted=20;
    if(options.callback==='foreign')id='00000000-0000-4000-8000-000000000099';
   }else{expect(url.searchParams.get('grant_type')).toBe('refresh_token');calls.refresh++;}
   return reply(session(methods,id,options.email));
  }
  if(path==='user'&&req.method()==='PUT'){calls.emailLink++;expect(req.headers().authorization).toMatch(/^Bearer /);if(body.email==='occupied@example.test')return denied('email_exists');return reply(session(methods,id,options.email).user);}
  if(path==='user')return reply(session(methods,id,options.email).user);
  if(path==='otp'){calls.emailSignIn++;expect(body.create_user).toBe(false);return reply({});}
  if(path==='resend'){calls.emailResend++;expect(body.type).toBe('email_change');return reply({});}
  if(path==='verify'){
   calls.verifications.push(body.type);expect(['email','email_change']).toContain(body.type);
   if(body.token!=='123456')return denied('otp_expired');
   if(!methods.includes('email'))methods.push('email');return reply(session(methods,id,options.email));
  }
  if(path==='logout'){calls.logout++;return reply({});}
  return reply({error:'unexpected_auth_route'},404);
 });
 await context.route('**/web/auth/bootstrap',r=>{
  const current=account(),token=r.request().headers().authorization?.split('.')[1];
  const identity=JSON.parse(Buffer.from(token!,'base64url').toString()).sub;
  calls.boot.push({auth:identity,owner:current.user_id,used:accepted,limit:q().limit,methods:[...methods],balance:current.entitlements.free_video_passes});return r.fulfill({json:current});
 });
 await context.route('**/web/me',r=>r.fulfill({json:account()}));
 await context.route('**/web/me/accept-terms',r=>{consent=true;return r.fulfill({json:account()});});
 const existing={...chat(1),chat_code:code};
 await context.route('**/web/chats',r=>r.fulfill({json:r.request().method()==='GET'?{chats:[existing]}:{error:'unexpected_creation'},status:r.request().method()==='GET'?200:400}));
 await context.route('**/web/chats/'+code,r=>{calls.owned++;return r.fulfill({status:ownedStatus,json:ownedStatus===200?existing:{error:ownedStatus===404?'chat_not_found':'unavailable'}});});
 await context.route('**/web/chats/'+code+'/continuation',r=>r.fulfill({json:{offered:false,separator:'---',messages:[],chat:existing}}));
 await context.route('**/web/chats/'+code+'/messages*',async r=>{
  if(r.request().method()==='GET'){calls.history++;return r.fulfill({json:{messages:[historical],next_before:null,event_cursor:'1',quick_replies:null}});}
  calls.sends++;
  if(accepted>=q().limit)return r.fulfill({status:429,json:{error:'turn_limit',details:q()}});
  accepted++;return r.fallback();
 });
 return {calls,result,quota:q,changeOwned:(status:number)=>{ownedStatus=status;},lastRedirect:()=>lastRedirect};
}
