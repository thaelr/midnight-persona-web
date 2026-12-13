import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {mockApp,profile as profileForOtp,userId as authId} from './fixtures';
import {code,entry,fixture,historical,owner,session,type Method} from './auth-continuity-fixture';

test.use({baseURL:process.env.MP_DESIGN_BASE_URL??'http://127.0.0.1:5177'});

const showChat=async(page:Page)=>{await expect(page).toHaveURL(new RegExp('#chats/'+code+'$'));await expect(page.getByRole('log').getByText(historical.text)).toBeVisible();};
const galleryEntry='/?entry=telegram#characters';
const showCatalog=async(page:Page)=>{await expect(page).toHaveURL('/#characters');await expect(page.getByRole('heading',{name:'Who will it be tonight?'})).toBeVisible();};
const requestCode=async(page:Page,address='reader@example.test')=>{await page.getByLabel('Email',{exact:true}).fill(address);await page.getByRole('button',{name:'Send code',exact:true}).click();};
const confirmCode=async(page:Page,token='123456')=>{await page.getByLabel('One-time code').fill(token);await page.getByRole('button',{name:'Confirm code'}).click();};

for(const matchingAddress of [true,false])test('OTP on a Google mailbox without an email identity '+(matchingAddress?'opens its account':'rejects a different confirmed address'),async({context,page})=>{
 const address='reader@example.test';
 const f=await fixture(context,'none',{email:address});
 const methods:Method[]=['google','telegram'];
 await context.route('**/auth/v1/verify',route=>route.fulfill({json:session(methods,authId,matchingAddress?address:'different@example.test')}));
 await context.route('**/web/auth/bootstrap',route=>route.fulfill({json:{
   ...profileForOtp,user_id:owner,registered:true,auth_methods:methods
 }}));
 await page.goto('/');
 await page.getByRole('button',{name:'Sign in with email'}).click();
 await requestCode(page,address);await confirmCode(page);
 if(matchingAddress){
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('navigation',{name:'Main navigation'})).toBeVisible();
 }else await expect(page.getByText('This sign-in method could not be confirmed for the current account.')).toBeVisible();
 expect(f.calls.emailSignIn).toBe(1);
});

test('an OTP for one UID cannot finish on a second tab’s new session even when its email matches',async({context,page})=>{
 const address='reader@example.test',method:Method[]=['google','telegram'];
 await fixture(context,'none',{email:address});
 await context.route('**/auth/v1/verify',r=>r.fulfill({json:session(method,authId,address)}));
 let pending=false,release!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 await context.route('**/web/auth/bootstrap',async r=>{
  if(!pending){pending=true;await held;}
  await r.fulfill({json:{...profileForOtp,user_id:owner,registered:true,auth_methods:[...method,'email']}});
 });
 await page.goto('/');await page.getByRole('button',{name:'Sign in with email'}).click();
 await requestCode(page,address);await confirmCode(page);
 try{
  await expect.poll(()=>pending).toBe(true);
  await page.evaluate(s=>{
   localStorage.setItem('sb-mp-test-auth-token',JSON.stringify(s));
   const channel=new BroadcastChannel('sb-mp-test-auth-token');channel.postMessage({event:'SIGNED_IN',session:s});channel.close();
  },session(method,'00000000-0000-4000-8000-000000000099',address));
  await expect(page.getByText('This sign-in method could not be confirmed for the current account.')).toBeVisible();
 }finally{release();}
});

for(const method of ['telegram','google','email'] as Method[])test(method+' registration after admission refusal keeps IDs, history, balance, usage and draft through subsequent sign-in',async({context,page})=>{
 const f=await fixture(context,'guest');await page.goto('/#chats/'+code);await showChat(page);
 const input=page.getByRole('textbox',{name:'Your message'});await input.fill('Keep this draft');
 await page.getByRole('button',{name:'Send message'}).click();const panel=page.getByRole('dialog');await expect(panel).toContainText('remaining free messages today: 10');
 await panel.getByRole('button',{name:method==='google'?'Google':method==='telegram'?'Telegram':'Email',exact:true}).click();
 if(method==='email'){
  await requestCode(page);expect(f.quota().limit).toBe(10);await confirmCode(page,'000000');await expect(panel.getByRole('alert')).toContainText('invalid or expired');
  await confirmCode(page);
 }
 await showChat(page);await expect(input).toHaveValue('Keep this draft');await expect(panel).toHaveCount(0);
 expect(f.calls.sends).toBe(1);expect(f.calls.boot.at(-1)).toEqual({auth:authId,owner,used:10,limit:20,methods:[method],balance:3});
 await page.getByRole('button',{name:'Send message'}).click();await expect.poll(()=>f.quota().used).toBe(11);
 await page.goto('/#profile');await page.getByRole('button',{name:'Sign out',exact:true}).click();
 if(method==='email'){await page.getByRole('button',{name:'Sign in with email'}).click();await requestCode(page);await confirmCode(page);}
 else await page.getByRole('button',{name:'Continue with '+(method==='google'?'Google':'Telegram')}).click();
 await expect.poll(()=>f.calls.boot.at(-1)?.used).toBe(11);
 await expect(page.getByRole('button',{name:'Sign out',exact:true}).or(page.getByRole('button',{name:'Girls',exact:true})).first()).toBeVisible();
 await page.goto('/#chats/'+code);await showChat(page);
 expect(f.calls.boot.at(-1)).toEqual({auth:authId,owner,used:11,limit:20,methods:[method],balance:3});
 expect(f.calls.guest).toBe(0);expect(f.calls.logout).toBe(1);
 if(method==='email'){expect(f.calls.emailLink).toBe(1);expect(f.calls.emailSignIn).toBe(1);expect(f.calls.verifications).toEqual(['email_change','email_change','email']);}
 else{expect(f.calls.linked).toBe(1);expect(f.calls.oauth).toBe(1);expect(f.calls.exchange).toBe(2);}
});
test('Telegram button starts OAuth automatically, checks ownership and asks only for missing consent',async({context,page})=>{
 const f=await fixture(context,'none',{consent:false});await page.goto(entry);const check=page.getByRole('checkbox');await expect(check).toBeVisible();
 expect(f.calls.history).toBe(0);expect(f.calls.owned).toBe(1);await page.reload();await expect(check).toBeVisible();await page.getByText("I'm 18 or older and agree to the terms.").click();await page.getByRole('button',{name:'BEGIN'}).click();await showChat(page);
 expect(f.calls).toMatchObject({oauth:1,linked:0,exchange:1,guest:0,owned:2});expect(f.quota()).toMatchObject({used:10,limit:20});
});
test('owned permanent session opens Telegram chat directly; replayed callback cannot open it',async({context,page})=>{
 const f=await fixture(context,'member');await page.goto(entry);await showChat(page);expect(f.calls.oauth).toBe(0);
 await page.goto(entry+'&auth_return=00000000-0000-4000-8000-000000000090&code=already-used');await expect(page.getByRole('button',{name:'Retry'})).toBeVisible();expect(f.calls.owned).toBe(1);
});
test('Telegram gallery starts OAuth automatically and keeps the catalog through consent and reload',async({context,page})=>{
 const f=await fixture(context,'none',{consent:false});
 await page.goto(galleryEntry);
 const check=page.getByRole('checkbox');
 await expect(check).toBeVisible();
 const redirect=new URL(f.lastRedirect());
 expect(redirect.hash).toBe('#characters');
 expect(redirect.searchParams.get('entry')).toBe('telegram');
 expect(redirect.searchParams.has('chat')).toBe(false);
 await page.reload();
 await expect(check).toBeVisible();
 await page.getByText("I'm 18 or older and agree to the terms.").click();
 await page.getByRole('button',{name:'BEGIN'}).click();
 await showCatalog(page);
 await page.reload();
 await showCatalog(page);
 expect(f.calls).toMatchObject({oauth:1,linked:0,exchange:1,guest:0,owned:0,history:0});
});
test('an existing Telegram session opens the character catalog without OAuth',async({context,page})=>{
 const f=await fixture(context,'member');
 await page.goto(galleryEntry);
 await showCatalog(page);
 expect(f.calls).toMatchObject({oauth:0,linked:0,exchange:0,logout:0,owned:0});
});
for(const current of ['none','member'] as const)test('cancelled Telegram gallery handoff keeps the '+current+' session',async({context,page})=>{
 const f=await fixture(context,current,{memberMethods:['google'],callback:'cancel'});
 if(current==='none'){
  await page.goto('/#characters');
  await expect(page.getByRole('button',{name:'Sign in with email'})).toBeVisible();
  expect(f.calls.oauth).toBe(0);
 }
 await page.goto(galleryEntry);
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(page).toHaveURL('/#characters');
 if(current==='none')await expect(page.getByRole('button',{name:'Sign in with email'})).toBeVisible();
 else await showCatalog(page);
 expect(f.calls).toMatchObject({oauth:current==='none'?1:0,linked:current==='member'?1:0,exchange:0,logout:0,owned:0});
});
test('a transient ownership error retries without OAuth; confirmed absence asks before switching',async({context,page})=>{
 const f=await fixture(context,'member',{ownedStatus:503});
 await page.goto(entry);await expect(page.getByRole('alert')).toContainText('Could not complete');
 f.changeOwned(404);await page.getByRole('button',{name:'Retry'}).click();await expect(page.getByRole('dialog').getByRole('button',{name:'Sign in with Telegram',exact:true})).toBeVisible();await page.getByRole('button',{name:'Cancel'}).click();await expect(page).toHaveURL(/#chats$/);
 expect(f.calls).toMatchObject({oauth:0,linked:0,logout:0,history:0});
 await page.goto(entry);await expect(page.getByRole('dialog').getByRole('button',{name:'Sign in with Telegram',exact:true})).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'Sign in with Telegram',exact:true}).click();await expect(page.getByText('This conversation is unavailable. You can return to your chats.')).toBeVisible();
 expect(f.calls).toMatchObject({oauth:1,exchange:1,linked:0,logout:1,history:0});
});
for(const mode of ['cancel','stale'] as const)test('a '+mode+' Telegram callback shows fallback and never loops',async({context,page})=>{
 const f=await fixture(context,'none',{callback:mode});await page.goto(entry);const retry=page.getByRole('button',{name:'Sign in with Telegram',exact:true});await expect(retry).toBeVisible();await page.reload();await expect(retry).toBeVisible();
 expect(f.calls).toMatchObject({oauth:1,linked:0,exchange:0,owned:0,history:0,guest:0});
 await retry.click();await expect.poll(()=>f.calls.oauth).toBe(2);
 await expect(retry).toBeVisible();expect(f.calls).toMatchObject({exchange:0,owned:0,guest:0});
});
for(const conflict of ['google','telegram','callback','email'] as const)test('guest '+conflict+' conflict prompts for a separate sign-in after consent',async({context,page})=>{
 const f=await fixture(context,'guest',{providerConflict:conflict});
 await page.goto('/#chats/'+code);await showChat(page);
 const draft=page.getByRole('textbox',{name:'Your message'}),panel=page.getByRole('dialog');
 const trigger=async()=>{
  await draft.fill('Private guest draft');await page.getByRole('button',{name:'Send message'}).click();
  if(conflict==='telegram')await panel.getByRole('button',{name:'Telegram',exact:true}).click();
  else{
   await panel.getByRole('button',{name:'Email',exact:true}).click();
   const google=panel.getByRole('button',{name:'Continue with Google'});
   await expect(google).toBeEnabled();await expect(panel.getByLabel('Email',{exact:true})).toHaveValue('');
   if(conflict==='email')await requestCode(page,'occupied@example.test');
   else await google.click();
  }
  await expect(panel.getByRole('heading')).toHaveText('An account already exists');
 };
 await trigger();
 expect(f.calls).toMatchObject({logout:0,oauth:0,exchange:0});
 await panel.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(panel).toHaveCount(0);await showChat(page);await expect(draft).toHaveValue('Private guest draft');
 expect(f.calls.logout).toBe(0);

 await trigger();
 await panel.getByRole('button',{name:'Sign in to your account',exact:true}).click();
 if(conflict==='email'){
  await expect(panel.getByLabel('Email',{exact:true})).toHaveValue('occupied@example.test');
  await expect(panel.getByRole('button',{name:'Continue with Google'})).toHaveCount(0);
  await panel.getByRole('button',{name:'Send code'}).click();await confirmCode(page);
 }
 await expect.poll(()=>f.calls.boot.at(-1)?.owner).toBe('u8765432');
 await expect(page).not.toHaveURL(new RegExp('#chats/'+code+'$'));
 await expect(page.getByText(historical.text)).toHaveCount(0);
 expect(f.calls).toMatchObject({guest:0,logout:1,oauth:conflict==='email'?0:1});
 await page.goto('/#chats/'+code);
 await expect(page.getByRole('textbox',{name:'Your message'})).toHaveValue('');
 await expect(page.getByText(historical.text)).toHaveCount(0);
});
test('a verified link with no remaining messages opens the existing offer once without a second send',async({context,page})=>{
 const f=await fixture(context,'guest',{exhausted:true});await page.goto('/#chats/'+code);await page.getByRole('textbox').fill('Saved');await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Telegram',exact:true}).click();await expect(page.getByRole('dialog').getByText('Access & Credits')).toBeVisible();
 await page.keyboard.press('Escape');await expect(page.getByRole('textbox')).toHaveValue('Saved');expect(f.calls.sends).toBe(1);
});
const intentKey='mp.auth.intent:https://mp-test.supabase.co:https://gateway.test';
test('cancel on a stale Telegram callback keeps the newer intent and PKCE verifier without an existing session',async({context,page})=>{
 const f=await fixture(context,'none');await page.goto('/');await expect(page.getByRole('button',{name:'Sign in with email'})).toBeVisible();
 const shared=await page.evaluate(({key,chat})=>{
  const id=crypto.randomUUID(),stored=JSON.stringify({id,operation:'handoff',method:'telegram',target:'chat',chat,owner:null,authId:null,phase:'oauth',expires:Date.now()+300000});
  const verifier=JSON.stringify('fixture-preserved-verifier');
  sessionStorage.setItem(key,stored);localStorage.setItem(key+':oauth',id);localStorage.setItem('sb-mp-test-auth-token-code-verifier',verifier);
  return [stored,id,verifier];
 },{key:intentKey,chat:code});
 await page.goto(entry+'&auth_return=00000000-0000-4000-8000-000000000092&code=obsolete');
 await expect(page.getByRole('button',{name:'Sign in with Telegram',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(page).toHaveURL(/#chats$/);
 expect(await page.evaluate(key=>[sessionStorage.getItem(key),localStorage.getItem(key+':oauth'),localStorage.getItem('sb-mp-test-auth-token-code-verifier')],intentKey)).toEqual(shared);
 expect(f.calls).toMatchObject({oauth:0,exchange:0,owned:0,guest:0});
});
for(const scenario of ['missing verifier','older tab','expired'] as const)test(scenario+' cannot apply a callback using an already registered session',async({context,page})=>{
 const f=await fixture(context,'member');await page.goto('/#profile');await expect(page.getByText('Test reader')).toBeVisible();
 const {id,winner,verifier}=await page.evaluate(({key,mode,chat})=>{
  const id=crypto.randomUUID(),winner=mode==='older tab'?crypto.randomUUID():id;
  const verifier=mode==='missing verifier'?null:JSON.stringify('fixture-new-attempt-verifier');
  sessionStorage.setItem(key,JSON.stringify({id,operation:'handoff',method:'telegram',target:'chat',chat,owner:null,authId:null,phase:'oauth',expires:Date.now()+(mode==='expired'?-2:300000)}));
  localStorage.setItem(key+':oauth',winner);
  if(verifier)localStorage.setItem('sb-mp-test-auth-token-code-verifier',verifier);
  return {id,winner,verifier};
 },{key:intentKey,mode:scenario,chat:code});
 await page.goto(entry+'&auth_return='+id+'&code=stale');await expect(page.getByRole('button',{name:'Retry'})).toBeVisible();
 expect(f.calls).toMatchObject({exchange:0,owned:0,history:0,logout:0,linked:0,oauth:0});
 expect(await page.evaluate(key=>[localStorage.getItem(key+':oauth'),localStorage.getItem('sb-mp-test-auth-token-code-verifier'),JSON.parse(localStorage.getItem('sb-mp-test-auth-token')!).user.id],intentKey)).toEqual([winner,verifier,authId]);
});
test('cancelling an old link preserves the independently signed-in account',async({context,page})=>{
 const f=await fixture(context,'guest');await page.goto('/#profile');await page.locator('button[data-auth-method=email]').click();
 const changed=session(['telegram'],'00000000-0000-4000-8000-000000000099');
 await page.evaluate(s=>{localStorage.setItem('sb-mp-test-auth-token',JSON.stringify(s));const channel=new BroadcastChannel('sb-mp-test-auth-token');channel.postMessage({event:'SIGNED_IN',session:s});channel.close();},changed);
 await expect(page.getByRole('dialog').getByRole('alert')).toContainText('current account');await page.keyboard.press('Escape');
 expect(f.calls.logout).toBe(0);expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('sb-mp-test-auth-token')!).user.id)).toBe(changed.user.id);
});
test('guest retries the authenticated email update after cooldown and can return to the method chooser',async({context,page})=>{
 const f=await fixture(context,'guest');await page.clock.install();await page.goto('/#chats/'+code);await page.getByRole('textbox').fill('Saved draft');await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Email'}).click();await requestCode(page);
 const resend=page.getByRole('button',{name:'Resend code'});await expect(resend).toBeDisabled();await page.clock.fastForward(61000);await resend.click();
 await expect.poll(()=>f.calls.emailLink).toBe(2);await page.getByRole('button',{name:'Change email address'}).click();await page.getByRole('button',{name:'Back',exact:true}).click();
 await expect(page.getByRole('dialog').getByRole('button',{name:'Telegram',exact:true})).toBeVisible();
 expect(f.calls.emailSignIn).toBe(0);expect(f.quota().limit).toBe(10);
});
test('a different Auth UID returned by linking cannot apply a chat or reopen its draft',async({context,page})=>{
 const f=await fixture(context,'guest',{callback:'foreign'});await page.goto('/#chats/'+code);await page.getByRole('textbox').fill('private original draft');await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Telegram'}).click();await expect(page.getByRole('alert')).toContainText('current account');await expect(page.getByRole('textbox')).toHaveCount(0);
 expect(f.calls.owned).toBe(0);expect(f.calls.sends).toBe(1);
});
test('OAuth restores the chat history scroll position captured when registration opened',async({context,page})=>{
 await fixture(context,'guest');
 const rows=Array.from({length:36},(_,n)=>({...historical,id:'row:'+n,text:'History row '+n+' '.repeat(8)+'through the conversation.',turn_no:n+1,created_at:new Date(Date.UTC(2026,0,1,0,n)).toISOString()}));
 let pending!:()=>void,received!:()=>void;const hold=new Promise<void>(resolve=>{pending=resolve;}),started=new Promise<void>(resolve=>{received=resolve;});
 await context.route('**/web/chats/'+code+'/messages*',async r=>{
  if(r.request().method()==='GET')return r.fulfill({json:{messages:rows,next_before:null,event_cursor:'1',quick_replies:null}});
  received();await hold;return r.fallback();
 });
 await page.goto('/#chats/'+code);
 const log=page.getByRole('log');await expect(log.getByText(rows.at(-1)!.text,{exact:false})).toBeAttached();
 await page.getByRole('textbox').fill('draft while reading');await page.getByRole('button',{name:'Send message'}).click();await started;
 const top=await log.evaluate(el=>{
  el.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,bubbles:true}));
  el.scrollTo({top:150,behavior:'instant'});
  return el.scrollTop;
 });
 expect(top).toBe(150);
 pending();await page.getByRole('dialog').getByRole('button',{name:'Google'}).click();
 await expect(page).toHaveURL(new RegExp('#chats/'+code+'$'));await expect(log.getByText(rows.at(-1)!.text,{exact:false})).toBeAttached();
 await expect.poll(()=>log.evaluate(el=>el.scrollTop)).toBe(150);
});
test.describe('mobile email entry',()=>{
 test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 for(const locale of ['en','ru','ar'] as const)test(locale+' shows accessible labels, direction and Browser Back',async({context,page})=>{
  const dict=JSON.parse(readFileSync(resolve('localization',locale,'web.json'),'utf8'));
  const labels=(key:string)=>dict[key]??key;
  const entryLabel=labels('Sign in with email'),emailLabel=labels('Email'),sendLabel=labels('Send code');
  await mockApp(context,{session:false,language:locale});
  await context.route('**/web/localizations/*/web',route=>route.fulfill({json:{locale,namespace:'web',copy:dict}}));
  await page.goto('/');await page.getByRole('button',{name:entryLabel,exact:true}).click();
  const form=page.getByRole('dialog');await expect(form.getByLabel(emailLabel,{exact:true})).toBeVisible();await expect(form.getByRole('button',{name:sendLabel})).toBeVisible();
  expect(await page.locator('html').getAttribute('dir')).toBe(locale==='ar'?'rtl':'ltr');
  await page.goBack();await expect(form).toHaveCount(0);await expect(page.getByRole('button',{name:entryLabel,exact:true})).toBeVisible();
 });
});
