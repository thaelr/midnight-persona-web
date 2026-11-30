import {test,expect,type APIRequestContext} from '@playwright/test';
import {createHash,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {preview,type PreviewServer} from 'vite';

test.skip(!process.env.MP_LOCAL_HANDOFF,'Requires the dedicated local Telegram handoff Gateway');
test.use({ignoreHTTPSErrors:true});
let server: PreviewServer;
const dir=process.env.MP_TEST_EVIDENCE_DIR ?? '';
const dist=resolve(dir,'web-dist');
test.beforeAll(async()=>{
  // Chromium visits an actual HTTPS origin and follows the IDP redirect. Vite
  // serves the pinned release bundle and proxies Web API traffic to the Gateway.
  server=await preview({configFile:false,build:{outDir:dist},preview:{
    host:'127.0.0.1',port:55472,strictPort:true,
    https:{key:readFileSync(resolve(dir,'handoff-key.pem')),cert:readFileSync(resolve(dir,'handoff-cert.pem'))},
    proxy:{'/web/':'http://127.0.0.1:55471'},
  }});
});
test.afterAll(async()=>{
  await server?.close();
});

type TelegramCall={method:string;text:string;reply_markup?:{inline_keyboard?:{text:string;url?:string;callback_data?:string}[][]}};
async function sendTelegramUpdate(request:APIRequestContext,id:number,n:number){
 const response=await request.post('http://127.0.0.1:55679/webhook/fixture-telegram-update',{
   headers:{'x-web-event-secret':'local-web-fixture-secret'},
   data:{update_id:id+n,message:{message_id:n,date:Math.floor(Date.now()/1000),chat:{id,type:'private'},
     from:{id,is_bot:false,first_name:'Local reader',language_code:'en'},text:'A neutral question about the weather '+n}}});
 expect(response.ok()).toBe(true);
}
async function nativeTelegramEntry(request:APIRequestContext,id:number,code:string){
 const recording='http://127.0.0.1:55453/fixture/telegram/'+id;
 expect((await request.post(recording)).ok()).toBe(true);
 const calls=async():Promise<TelegramCall[]>=>(await (await request.get(recording)).json()).calls;
 const writer=/A cool breeze|Sunlight catches|A small bird|Clouds drift|The fountain|Fresh air/;
 await sendTelegramUpdate(request,id,10);
 await expect.poll(async()=>(await calls()).filter(c=>c.method==='sendMessage'&&writer.test(c.text)).length,
   {timeout:60_000,intervals:[300,750,1200]}).toBe(1);
 const tenth=(await calls()).find(c=>c.method==='sendMessage'&&writer.test(c.text))!;
 await sendTelegramUpdate(request,id,11);
 const buttons=async()=>(await calls()).flatMap(c=>c.reply_markup?.inline_keyboard?.flat()??[]);
 await expect.poll(async()=>(await buttons()).filter(b=>b.url?.includes('chat='+code)).length,
   {timeout:60_000,intervals:[300,750,1200]}).toBe(1);
 const button=(await buttons()).find(b=>b.url?.includes('chat='+code))!;
 expect((await calls()).filter(c=>writer.test(c.text))).toHaveLength(1);
 return {url:button.url,buttonText:button.text,telegramAccepted:10,telegramDenied:1,tenthWriterText:tenth.text,recordedButtons:(await buttons()).map(b=>b.text)};
}

test('Telegram daily button opens its original Web conversation through the SDK callback',async({context,page,request})=>{
  test.setTimeout(180_000);
  const f=JSON.parse(readFileSync(resolve(dir,'browser-fixture.json'),'utf8'));
  const handoff=f.handoff;
  if(handoff.nativeTelegram)Object.assign(handoff,await nativeTelegramEntry(request,handoff.telegramId,handoff.code));
  const link=new URL(handoff.url);
  expect(link.origin).toBe('https://127.0.0.1:55472');
  expect(f.gateway).toBe('http://127.0.0.1:55471');
  expect([...link.searchParams.entries()]).toEqual([['entry','telegram'],['chat',handoff.code]]);
  expect(handoff.telegramAccepted).toBe(10);expect(handoff.telegramDenied).toBe(1);
  const state=async()=>(await request.get(f.gateway+'/fixture/handoff-state')).json();
  expect(await state()).toEqual({telegram:10,web:0,operations:0,chats:1,scenes:1});
  await context.addInitScript(()=>localStorage.setItem('mp.language','en'));
  let authorize=0,exchanges=0,guest=0,chatCreates=0,challenge='';
  const requests=new Set<string>();
  const authCode=randomUUID(),authHost='https://mp-test.supabase.co';
  const session={access_token:f.accessToken,refresh_token:'fixture-refresh',expires_at:f.expires,
    expires_in:36000,token_type:'bearer',user:handoff.telegramUser};
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    requests.add(url.origin+url.pathname);
    if(url.origin===link.origin){
      if(url.pathname==='/config.json')return route.fulfill({json:{apiBaseUrl:link.origin,supabaseUrl:authHost,
        supabasePublishableKey:'fixture-public-key',telegramAuthProvider:'custom:telegram',
        termsUrl:'https://web.invalid/terms',privacyUrl:'https://web.invalid/privacy'}});
      if(url.pathname==='/web/chats'&&req.method()==='POST')chatCreates++;
      return route.continue();
    }
    if(url.origin!==authHost)return route.abort();
    if(url.pathname==='/auth/v1/settings')return route.fulfill({json:{external:{google:true,email:true,anonymous_users:true}}});
    if(url.pathname==='/auth/v1/signup'){guest++;return route.abort();}
    if(url.pathname==='/auth/v1/authorize'){
      authorize++;
      expect(url.searchParams.get('provider')).toBe('custom:telegram');
      expect(url.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
      challenge=url.searchParams.get('code_challenge')!;expect(challenge).toMatch(/^[\w-]{43}$/);
      const redirect=new URL(url.searchParams.get('redirect_to')!);
      expect(redirect.origin).toBe(link.origin);
      expect(redirect.searchParams.get('auth_return')).toMatch(/^[\da-f-]{36}$/);
      expect(redirect.searchParams.get('entry')).toBe('telegram');
      expect(redirect.searchParams.get('chat')).toBe(handoff.code);
      redirect.searchParams.set('code',authCode);
      return route.fulfill({status:302,headers:{location:redirect.href}});
    }
    if(url.pathname==='/auth/v1/token'){
      expect(url.searchParams.get('grant_type')).toBe('pkce');exchanges++;
      const body=req.postDataJSON();
      expect(body.auth_code).toBe(authCode);
      expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(challenge);
      return route.fulfill({json:session});
    }
    if(url.pathname==='/auth/v1/user'){
      expect(req.headers().authorization).toBe('Bearer '+f.accessToken);
      return route.fulfill({json:handoff.telegramUser});
    }
    return route.abort();
  });
  const boot=page.waitForResponse(r=>r.url()===link.origin+'/web/auth/bootstrap'&&r.request().method()==='POST',{timeout:20_000});
  await page.goto(link.href);
  const response=await boot.catch(error=>{throw new Error('Handoff bootstrap failed: '+JSON.stringify({authorize,exchanges,guest,requests:[...requests]}),{cause:error});});
  expect(response.status()).toBe(200);
  const owner=await response.json();
  expect(owner.user_id).toBe(f.userId);expect(owner.auth_methods).toEqual(['telegram']);
  expect(owner.message_quota).toEqual({used:10,limit:20,registered_limit:20,registration_available:false});
  await expect(page).toHaveURL(new RegExp('#chats/'+handoff.code+'$'));
  await expect(page.getByRole('log').getByText(handoff.opening,{exact:true})).toBeVisible();
  expect({authorize,exchanges,guest,chatCreates}).toEqual({authorize:1,exchanges:1,guest:0,chatCreates:0});
  const headers={Authorization:'Bearer '+f.accessToken},chatUrl=f.gateway+'/web/chats/'+handoff.code;
  expect((await (await request.get(chatUrl,{headers})).json()).scene_session_id).toBe(handoff.scene);
  const originalMessages=(await (await request.get(chatUrl+'/messages',{headers})).json()).messages as {id:string;role:string;text:string}[];
  if(handoff.nativeTelegram){
    const tenth=originalMessages.find(m=>m.role==='assistant'&&handoff.tenthWriterText.includes(m.text));
    expect(tenth).toBeTruthy();
    await expect(page.getByRole('log').getByText(tenth!.text,{exact:true})).toBeVisible();
  }
  const text='A neutral Web question '+randomUUID().slice(0,8);
  await page.getByRole('textbox').fill(text);
  const sent=page.waitForResponse(r=>r.url()===link.origin+'/web/chats/'+handoff.code+'/messages'&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Send message'}).click();
  const ack=await sent;expect(ack.status()).toBe(202);
  const operation=await ack.json();
  const counts=await state();
  expect(counts).toEqual({telegram:10,web:1,operations:1,chats:1,scenes:1});
  const me=await (await request.get(f.gateway+'/web/me',{headers})).json();
  expect(me.message_quota).toEqual({used:11,limit:20,registered_limit:20,registration_available:false});
  let completed=false;
  if(f.worker){
    const eventsUrl=chatUrl+'/events?after=0&operation_ids='+operation.event_id;
    await expect.poll(async()=>(await (await request.get(eventsUrl,{headers})).json()).operations?.[0]?.status,{timeout:45_000}).toBe('completed');
    const history=(await (await request.get(chatUrl+'/messages',{headers})).json()).messages;
    expect(history.filter((m:{text:string})=>m.text===text)).toHaveLength(1);
    const replies=history.filter((m:{id:string;role:string;text:string})=>m.role==='assistant'&&!originalMessages.some(old=>old.id===m.id));
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toMatch(/^(A cool breeze|Sunlight catches|A small bird|Clouds drift|The fountain|Fresh air)/);
    await page.reload();await expect(page.getByRole('log').getByText(replies[0].text,{exact:true})).toBeVisible();
    completed=true;
  }
  if(handoff.nativeTelegram){
    const recorded=async():Promise<TelegramCall[]>=>(await (await request.get('http://127.0.0.1:55453/fixture/telegram/'+handoff.telegramId)).json()).calls;
    const returnButton=async()=>(await recorded()).flatMap(c=>c.reply_markup?.inline_keyboard?.flat()??[])
      .find(b=>b.callback_data?.startsWith('web_continue:'));
    const model=async()=>(await (await request.get('http://127.0.0.1:55453/counts')).json()).writer;
    const writerCount=await model();await sendTelegramUpdate(request,handoff.telegramId,12);
    await expect.poll(async()=>(await returnButton())?.callback_data,{timeout:30000}).toBe('web_continue:1');
    const id=handoff.telegramId, callback=(await returnButton())!.callback_data;
    const callbackResult=await request.post('http://127.0.0.1:55679/webhook/fixture-telegram-update',{
      headers:{'x-web-event-secret':'local-web-fixture-secret'}, data:{update_id:id+13,callback_query:{
        id:'fixture-'+id+'-13',from:{id,is_bot:false,first_name:'Local reader'},data:callback,
        message:{message_id:19,date:Math.floor(Date.now()/1000),chat:{id,type:'private'}}}}});
    expect(callbackResult.ok()).toBe(true);
    const latest=(await (await request.get(chatUrl+'/messages',{headers})).json()).messages.filter((m:{role:string})=>m.role==='assistant').at(-1);
    await expect.poll(async()=>(await recorded()).some(c=>c.method==='sendMessage'&&c.text===latest.text),{timeout:30000}).toBe(true);
    const denied=await request.post(f.gateway+'/v1/router-decision',{headers:{'x-internal-api-key':'local-integrated-fixture-key'},data:{
      chat_id:id,source:'telegram',source_user_id:id,character_i:1,scene_mode:'roleplay',event_type:'message.text.received',
      message_type:'text',user_message:'Check the Telegram daily limit',update_id:id+14,inbound_message_id:14}});
    expect(await denied.json()).toMatchObject({action:'show_subscription_offer',subscription_offer_reason:'daily_turn_limit',turns_today:11});
    expect(await model()).toBe(writerCount);expect(await state()).toEqual(counts);
  }
  const entry=readFileSync(resolve(dist,'index.html'),'utf8').match(/<script[^>]*src="(\/assets\/[^"]+\.js)"/)?.[1];
  expect(entry).toBeTruthy();
  const served=await request.get(link.origin+entry,{ignoreHTTPSErrors:true});
  expect(served.ok()).toBe(true);
  const digest=(value:Buffer)=>createHash('sha256').update(value).digest('hex');
  const sha256=digest(await served.body());
  expect(sha256).toBe(digest(readFileSync(resolve(dist,entry!.slice(1)))));
  writeFileSync(resolve(dir,'browser-handoff-results.json'),JSON.stringify({entry,sha256,button_text:handoff.buttonText,telegram_accepted:10,
    telegram_denied:1,oauth_calls:authorize,pkce_exchanges:exchanges,anonymous_signups:guest,new_chat_requests:chatCreates,
    owner_and_original_scene_match:true,displayed_telegram_history:true,quota_before:owner.message_quota,quota_after:me.message_quota,
    sql:counts,web_operation_status:completed?'completed':operation.status,writer_reply_verified:completed,
    telegram_tenth_writer_verified:Boolean(handoff.nativeTelegram),telegram_limit_after_web_verified:Boolean(handoff.nativeTelegram),
    recorded_buttons:handoff.recordedButtons},null,2));
});
