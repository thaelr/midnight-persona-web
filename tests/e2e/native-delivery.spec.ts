import {test,expect,type BrowserContext,type APIRequestContext} from '@playwright/test';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

test.skip(!process.env.MP_LOCAL_N8N,'Requires the isolated native n8n/Gateway/Postgres stack');
async function nativeBrowser(context:BrowserContext){
 const evidenceRoot=resolve(process.env.MP_TEST_EVIDENCE_DIR??(existsSync('../DELIVERY_MANIFEST.json')?'../verification':'../../verification'));
 const fixture=JSON.parse(readFileSync(resolve(evidenceRoot,'browser-fixture.json'),'utf8'));
 expect(fixture.worker).toBe(true);
 await context.addInitScript(f=>{
  localStorage.setItem('mp.language','en');localStorage.setItem('sb-mp-test-auth-token',JSON.stringify({access_token:f.accessToken,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:36000,expires_at:f.expires,user:{id:f.authId,aud:'authenticated',role:'authenticated',app_metadata:{provider:'anonymous'},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}}));
 },fixture);
 await context.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/config.json')return route.fulfill({json:{apiBaseUrl:fixture.gateway,supabaseUrl:'https://mp-test.supabase.co',supabasePublishableKey:'fixture-public-key',termsUrl:'https://midnightpersona.app/terms',privacyUrl:'https://midnightpersona.app/privacy',telegramAuthProvider:'custom:telegram'}});
  if(['127.0.0.1','localhost'].includes(u.hostname))return route.continue();
  return route.abort();
 });
 const headers={Authorization:'Bearer '+fixture.accessToken};
 return {evidenceRoot,fixture,headers};
}

test('local-integrated native n8n: recovered operation completes once; new browser message reaches Writer and survives reload',async({context,page,request})=>{
 test.setTimeout(60_000);
 const {evidenceRoot,fixture,headers}=await nativeBrowser(context);
 const previous=JSON.parse(readFileSync(resolve(evidenceRoot,'browser-local-http.json'),'utf8'));
 const chatUrl=fixture.gateway+'/web/chats/'+previous.chat_code;
 await waitForCompletion(request,chatUrl,headers,previous.operation_id);
 const recovered=await (await request.get(chatUrl+'/events?after=0&operation_ids='+previous.operation_id,{headers})).json();
 expect(recovered.operations[0].status).toBe('completed');
 const cursors=recovered.events.map((e:any)=>BigInt(e.cursor));
 expect(cursors.every((c:bigint,i:number)=>i===0||c>cursors[i-1])).toBe(true);
 const before=await (await request.get(chatUrl+'/messages',{headers})).json();
 const opening=before.messages.find((m:{role:string;text:string})=>m.role==='assistant'&&m.text==='Hello from the local fixture.');
 expect(opening).toBeTruthy();
 expect(before.messages.filter((m:any)=>m.role==='user'&&m.text==='Neutral local delivery test')).toHaveLength(1);
 await page.goto('/#chats/'+previous.chat_code);await expect(page.getByRole('log')).toBeVisible();
 await expect(page.getByRole('log').getByText(opening.text,{exact:true})).toBeVisible();
 const text='A neutral question about the weather '+crypto.randomUUID().slice(0,8);
 await page.getByRole('textbox').fill(text);
 const post=page.waitForResponse(r=>r.url()===chatUrl+'/messages'&&r.request().method()==='POST');
 await page.getByRole('button',{name:'Send message'}).click();const response=await post;expect(response.status()).toBe(202);
 const operation=await response.json();
 await expect.poll(async()=>{const r=await request.get(chatUrl+'/events?after=0&operation_ids='+operation.operation_id,{headers});return (await r.json()).operations[0]?.status;},{timeout:40_000,intervals:[300,500,1000]}).toBe('completed');
 const after=await (await request.get(chatUrl+'/messages',{headers})).json();
 const user=after.messages.filter((m:any)=>m.role==='user'&&m.text===text);expect(user).toHaveLength(1);
 const replies=after.messages.filter((m:any)=>m.role==='assistant');
 expect(replies.length).toBe(before.messages.filter((m:any)=>m.role==='assistant').length+1);
 const expected=replies.at(-1).text as string;
 expect(expected).toMatch(/^(A cool breeze|Sunlight catches|A small bird|Clouds drift|The fountain|Fresh air)/);
 await page.reload();await expect(page.getByText(text,{exact:true})).toBeVisible();
 await expect(page.getByRole('log').getByText(expected,{exact:true})).toBeVisible();
 await page.waitForTimeout(400); // Allow the existing message entrance animation to finish for visual QA.
 await page.screenshot({path:resolve(evidenceRoot,'local-native-chat.png'),fullPage:true});
 writeFileSync(resolve(evidenceRoot,'browser-native-results.json'),JSON.stringify({classification:'local-integrated browser/HTTP Gateway/Postgres/native n8n/Core/SQL; synthetic Auth/payment/LLM only',recovered_operation_id:previous.operation_id,new_operation_id:operation.operation_id,new_operation_status:'completed',user_rows:user.length,new_assistant_rows:1,numeric_cursors_monotone:true,opening_visible:true},null,2));
});

async function waitForCompletion(request:APIRequestContext,chatUrl:string,headers:Record<string,string>,id:string){
 await expect.poll(async()=>{
   const journal=await (await request.get(chatUrl+'/events?after=0&operation_ids='+id,{headers})).json();
   return journal.operations.find((op:{operation_id:string})=>op.operation_id===id)?.status;
 },{timeout:60_000,intervals:[300,600,1000]}).toBe('completed');
}

test('native release: Fast opening choices, processed reply, scene reset and replay of a lost acknowledgement',async({context,page,request})=>{
 test.skip(!process.env.MP_LOCAL_GOLDEN,'Requires both neutral character modes and the admitted Roleplay turn');
 test.setTimeout(150_000);
 const {evidenceRoot,fixture,headers}=await nativeBrowser(context);
 const previous=JSON.parse(readFileSync(resolve(evidenceRoot,'browser-local-http.json'),'utf8'));
 const model=async()=>await (await request.get('http://127.0.0.1:55453/counts')).json();
 const base=await model();
 const catalog=await (await request.get(fixture.gateway+'/web/characters',{headers})).json();
 const available=catalog.characters.find((c:{chat_code?:string;character_i:number;modes:string[]})=>!c.chat_code&&c.modes.includes('fast'));
 expect(available).toBeTruthy();
 await page.goto('/#characters');
 await page.getByRole('button',{name:'Open catalog'}).click();
 await page.locator(`button[data-catalog-source="${available.character_i}"]`).click();
 const started=page.waitForResponse(r=>r.url()===fixture.gateway+'/web/chats'&&r.request().method()==='POST');
 await page.locator('button.detail-mode').filter({has:page.locator('[data-mode-icon=fast]')}).click();
 const start=await started;expect(start.status()).toBe(202);
 expect(start.request().postDataJSON()).toMatchObject({character_i:available.character_i,scene_mode:'fast'});
 const {chat,operation}=await start.json(), chatUrl=fixture.gateway+'/web/chats/'+chat.chat_code;
 await waitForCompletion(request,chatUrl,headers,operation.operation_id);
 const history=async()=>await (await request.get(chatUrl+'/messages',{headers})).json();
 const opened=await history();
 const active=await (await request.get(chatUrl,{headers})).json();
 expect(opened.quick_replies.scene_session_id).toBe(active.scene_session_id);
 expect(opened.quick_replies.options.length).toBeGreaterThan(0);
 await expect(page.getByRole('log').getByText('Hello from the local fixture.',{exact:true})).toBeVisible();
 const first=opened.quick_replies.options[0], text=typeof first==='string'?first:first.reply_text;
 const accepted=page.waitForResponse(r=>r.url()===chatUrl+'/messages'&&r.request().method()==='POST');
 await page.locator('.chat-quick-replies').getByRole('button',{name:text,exact:true}).click();
 const turn=await accepted;expect(turn.status()).toBe(202);
 const message=await turn.json();await waitForCompletion(request,chatUrl,headers,message.operation_id);
 const after=await history();
 expect(after.messages.filter((m:{role:string;text:string})=>m.role==='user'&&m.text===text)).toHaveLength(1);
 const reply=after.messages.filter((m:{role:string})=>m.role==='assistant').at(-1);
 expect(reply.text).toMatch(/^(A cool breeze|Sunlight catches|A small bird|Clouds drift|The fountain|Fresh air)/);
 expect(after.quick_replies?.options??[]).not.toContainEqual(first);
 await page.reload();await expect(page.getByRole('log').getByText(reply.text,{exact:true})).toBeVisible();

 const oldUrl=fixture.gateway+'/web/chats/'+previous.chat_code;
 const oldScene=await (await request.get(oldUrl,{headers})).json();
 await page.goto('/#chats/'+previous.chat_code);
 await page.getByRole('button',{name:'Open actions menu'}).click();
 await page.getByRole('button',{name:'New scene',exact:true}).click();
 const resetResponse=page.waitForResponse(r=>r.url()===oldUrl+'/reset'&&r.request().method()==='POST');
 await page.getByRole('dialog').getByRole('button',{name:'Turn up the heat',exact:true}).click();
 const reset=await resetResponse;expect(reset.status()).toBe(202);
 const resetOperation=await reset.json();
 await waitForCompletion(request,oldUrl,headers,resetOperation.operation_id);
 const changed=await (await request.get(oldUrl,{headers})).json();
 expect(changed.scene_session_id).not.toBe(oldScene.scene_session_id);expect(changed.scene_mode).toBe('fast');
 const replay=await request.post(oldUrl+'/messages',{headers,data:previous.intent});
 expect((await replay.json()).operation_id).toBe(previous.operation_id);
 const replayScene=await (await request.get(oldUrl,{headers})).json();
 expect(replayScene.scene_session_id).toBe(changed.scene_session_id);
 const oldHistory=await (await request.get(oldUrl+'/messages',{headers})).json();
 expect(oldHistory.messages.filter((m:{role:string;text:string})=>m.role==='user'&&m.text===previous.intent.text)).toHaveLength(1);
 const finish=await model();expect(finish.writer-base.writer).toBe(1);
 expect(finish.forbiddenTelegram).toBe(0);expect(finish.forbiddenMediaDownload).toBe(0);
 writeFileSync(resolve(evidenceRoot,'browser-golden-dialogue.json'),JSON.stringify({roleplay_chat:previous.chat_code,fast_chat:chat.chat_code,
   fast_message:message.operation_id,reset_operation:resetOperation.operation_id,fast_opening_visible:true,opening_options:opened.quick_replies.options.length,
   selected_quick_reply_persisted:true,writer_response_visible_after_reload:true,writer_delta:finish.writer-base.writer,
   roleplay_original_scene:oldScene.scene_session_id,reset_scene:changed.scene_session_id,late_replay_operation:previous.operation_id,
   prior_message_copies:1,active_scene_preserved:true,model_counts:finish},null,2));
});
