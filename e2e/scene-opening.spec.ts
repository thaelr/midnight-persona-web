import {expect,test,type Page} from '@playwright/test';
import {chat,mockApp} from './fixtures';

const scene='scene1',resetScene='scene2';
const mediaId='10000000-0000-4000-8000-000000000051';
const createdAt='2026-02-01T00:00:00Z';
const exposition='A light is on in the hallway.';
const greeting='Were you looking for me?';
const reply='I was just passing.';
const picture=(id:string)=>`https://gateway.test/opening-${id}.svg`;
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="gray"/></svg>';
const roles=(page:Page)=>page.locator('button.detail-mode').filter({has:page.locator('[data-mode-icon=roleplay]')});
const newCharacter={character_i:1,name:'Character 1',description:'Fixture',image_url:'https://gateway.test/neutral.svg',
 gallery_photos:[],modes:['fast','roleplay'],chat_code:null};
const newChat={...chat(1),origin:'web'};
const createResult=(id:string)=>({chat:newChat,operation:{
 operation_id:'scene-operation',event_id:'scene-operation',chat_code:'chat1',action:'scene_start',
 status:'completed',client_message_id:id,
}});
const gate=()=>Promise.withResolvers<void>();
function history(id:string,includePhoto=true){
 const line=(opening_part:string,text:string)=>({id:`${id}-${opening_part}`,role:'assistant',source:'web',
  scene_session_id:id,turn_no:0,created_at:createdAt,opening_part,text});
 return {
  scene_session_id:id,messages:[line('exposition',exposition),...(includePhoto?
   [{...line('photo',''),media_kind:'photo',media_id:mediaId,photo_url:picture(id)}]:[]),line('greeting',greeting)],
  next_before:null,event_cursor:id===scene?'1':'2',quick_replies:{scene_session_id:id,turn_no:0,options:[reply]},
 };
}

test('a new chat reveals greeting and replies one second after its decoded photo, only once',async({context,page})=>{
 const fixture=await mockApp(context,{chats:1});
 let created=false;
 const photo=gate(),refetch=gate(),staleResponse=gate();
 let holdStaleReads=false,staleReads=0;
 await context.route('**/web/characters',async route=>{
  if(holdStaleReads){
   staleReads++;await staleResponse.promise;
   return route.fulfill({json:{characters:[newCharacter]}});
  }
  if(created)await refetch.promise;
  return route.fulfill({json:{characters:[{...newCharacter,chat_code:created?'chat1':null}]}});
 });
 let posts=0;
 await context.route('**/web/chats',async route=>{
  if(route.request().method()==='GET'){
   if(holdStaleReads){
    staleReads++;await staleResponse.promise;
    return route.fulfill({json:{chats:[]}});
   }
   if(created)await refetch.promise;
   return route.fulfill({json:{chats:created?[newChat]:[]}});
  }
  posts++;
  created=true;
  return route.fulfill({json:createResult(route.request().postDataJSON().client_message_id)});
 });
 let firstHistoryDuringFade:boolean|undefined;
 await context.route('**/web/chats/chat1/messages?*',async route=>{
  firstHistoryDuringFade??=await page.locator('.app').getAttribute('data-chat-transition')==='true';
  await route.fulfill({json:history(scene)});
 });
 await context.route('**/opening-scene1.svg',async route=>{await photo.promise;await route.fulfill({contentType:'image/svg+xml',body:svg});});
 await page.goto('/#characters');
 await page.getByRole('button',{name:/Character 1/}).first().click();
 const hello=page.getByText(greeting,{exact:true});
 const quick=page.getByRole('button',{name:reply});
 const send=page.getByRole('button',{name:'Send message'});
 const box=page.getByRole('textbox');
 try{
  await page.clock.setFixedTime(Date.now()+65_000);
  holdStaleReads=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>staleReads).toBe(2);
  holdStaleReads=false;
  await roles(page).click();
  await expect(page.locator('.app')).toHaveAttribute('data-chat-transition','true');
  await expect(page.getByText(exposition,{exact:true})).toBeVisible();
  staleResponse.resolve();
  expect(firstHistoryDuringFade).toBe(true);
  expect(posts).toBe(1);
  await expect(hello).toHaveCount(0);
  await expect(quick).toHaveCount(0);
  await expect(page.locator('.chat-typing')).toHaveCount(0);
  await expect(page.locator('.app')).not.toHaveAttribute('data-chat-transition','true');
  await box.fill('Draft before greeting');
  await expect(box).toHaveValue('Draft before greeting');
  await expect(page.locator('.chat-list-item[aria-current=page]')).toContainText('Character 1');
  await expect(send).toBeDisabled();
  await box.press('Enter');
  expect(fixture.writes.filter(entry=>entry.path.endsWith('/messages'))).toHaveLength(0);
 }finally{staleResponse.resolve();refetch.resolve();photo.resolve();}
 await expect(page.locator('.chat-photo-current img')).toBeVisible();
 await expect(page.getByText(exposition,{exact:true})).toBeVisible();
 await expect(hello).toHaveCount(0);
 await page.waitForTimeout(400);
 await expect(hello).toHaveCount(0);
 await expect(quick).toHaveCount(0);
 await expect(hello).toBeVisible();
 await expect(quick).toBeVisible();
 await expect(send).toBeEnabled();

 let releaseReload!:()=>void;
 const reloadGate=new Promise<void>(resolve=>{releaseReload=resolve;});
 await context.route('**/opening-scene1.svg',async route=>{await reloadGate;await route.fulfill({contentType:'image/svg+xml',body:svg});});
 try{
  await page.reload();
  await expect(hello).toBeVisible();
  await expect(quick).toBeVisible();
 }finally{releaseReload();}
});

for(const reduced of [false,true])test(`a slow mobile chat creation uses ${reduced?'reduced motion':'one transition with a dark loading state'}`,async({context,page})=>{
 await mockApp(context,{chats:1});
 await page.setViewportSize({width:390,height:844});
 if(reduced)await page.emulateMedia({reducedMotion:'reduce'});
 const creation=gate();
 let posts=0,created=false;
 await context.route('**/web/characters',r=>r.fulfill({json:{characters:[{...newCharacter,chat_code:created?'chat1':null}]}}));
 await context.route('**/web/chats',async r=>{
  if(r.request().method()==='GET')return r.fulfill({json:{chats:created?[newChat]:[]}});
  posts++;await creation.promise;created=true;
  await r.fulfill({json:createResult(r.request().postDataJSON().client_message_id)});
 });
 await context.route('**/web/chats/chat1/messages?*',r=>r.fulfill({json:history(scene,false)}));
 await page.goto('/#characters');
 await page.getByRole('button',{name:/Character 1/}).first().click();
 await roles(page).click();
 const app=page.locator('.app');
 try{
  await expect.poll(()=>posts).toBe(1);
  if(reduced)await expect(app).not.toHaveAttribute('data-chat-transition','true');
  else{
   await expect(app).toHaveAttribute('data-chat-transition','true');
   await expect(page.getByText('Loading your story…',{exact:true})).toBeVisible();
   await expect(page.locator('#ambient-backdrop')).toHaveCSS('opacity','0');
  }
  await expect(page).toHaveURL(/#character\/1$/);
  await roles(page).dispatchEvent('click');
 }finally{creation.resolve();}
 await expect(page.getByText(exposition,{exact:true})).toBeVisible();
 await expect(app).not.toHaveAttribute('data-chat-transition','true');
 await expect(page).toHaveURL(/#chats\/chat1$/);
 expect(posts).toBe(1);
});

for(const cancelBy of ['navigation','session expiry'] as const)test(`create chat restores the failed screen, reuses its ID and ignores a response after ${cancelBy}`,async({context,page})=>{
 await mockApp(context,{chats:1});
 const retry=gate(),retryAnswered=gate(),ids:string[]=[];
 await context.route('**/web/characters',r=>r.fulfill({json:{characters:[newCharacter]}}));
 await context.route('**/web/chats',async r=>{
  if(r.request().method()==='GET')return r.fulfill({json:{chats:[]}});
  const id=r.request().postDataJSON().client_message_id as string;
  ids.push(id);
  if(ids.length===1)return r.abort('connectionreset');
  await retry.promise;
  try{await r.fulfill({json:createResult(id)});}finally{retryAnswered.resolve();}
 });
 await page.goto('/#characters');
 await page.getByRole('button',{name:/Character 1/}).first().click();
 await roles(page).click();
 await expect(roles(page)).toBeEnabled();
 await expect(page.locator('.notification-dialog')).toBeVisible();
 await expect(page.locator('.app')).not.toHaveAttribute('inert','');
 await roles(page).click();
 try{
  await expect.poll(()=>ids.length).toBe(2);
  expect(ids[0]).toBe(ids[1]);
  if(cancelBy==='navigation'){
   await page.evaluate(()=>{location.hash='profile';});
   await expect(page.getByRole('heading',{name:'Profile'})).toBeVisible();
  }else{
   await page.evaluate(()=>window.dispatchEvent(new Event('mp-session-expired')));
   await expect(page.locator('.app.entered')).toHaveCount(0);
  }
 }finally{retry.resolve();}
 await retryAnswered.promise;
 await expect(page.locator('.app')).not.toHaveAttribute('data-chat-transition','true');
 await expect(page.locator('.chat-shell')).toHaveCount(0);
 expect(await page.evaluate(()=>location.hash)).toBe(cancelBy==='navigation'?'#profile':'#character/1');
});

for(const missing of [false,true])test(`a standard reset reveals its greeting when the new photo ${missing?'is missing':'fails'}`,async({context,page})=>{
 await mockApp(context,{chats:1});
 let activeScene=scene;
 let rejectPhoto!:()=>void;
 const failPhoto=new Promise<void>(resolve=>{rejectPhoto=resolve;});
 await context.route('**/web/chats/chat1/messages?*',route=>route.fulfill({json:history(activeScene,activeScene!==scene&&!missing)}));
 await context.route('**/web/chats/chat1/events?*',route=>{
  const after=new URL(route.request().url()).searchParams.get('after');
  const events=activeScene===resetScene&&after!=='2'?[{type:'scene',cursor:'2',created_at:createdAt,
   data:{scene_session_id:resetScene,scene_mode:'fast',character_i:1,turn_no:0,scene_turn_no:0}}]:[];
  return route.fulfill({json:{events,cursor:activeScene===scene?'1':'2',operations:[]}});
 });
 await context.route('**/web/chats/chat1/reset',route=>{
  activeScene=resetScene;
  return route.fulfill({json:{operation_id:'reset-operation',event_id:'reset-operation',action:'reset',
   chat_code:'chat1',status:'completed'}});
 });
 await context.route('**/opening-scene2.svg',async route=>{await failPhoto;await route.fulfill({status:404});});
 await page.goto('/#chats/chat1');
 const log=page.getByRole('log',{name:'Message history'});
 const hello=log.getByText(greeting,{exact:true});
 await expect(hello).toBeVisible();
 await page.getByRole('button',{name:'Open actions menu'}).click();
 await page.getByRole('button',{name:'New scene',exact:true}).click();
 await page.getByRole('dialog',{name:'A new scene'}).getByRole('button',{name:'Turn up the heat'}).click();
 try{
  await expect(log.locator('[data-chat-turn="opening-scene2"]')).toBeAttached();
  if(!missing){
   await expect(hello).toHaveCount(0);
   await expect(page.getByRole('button',{name:reply})).toHaveCount(0);
  }
 }finally{rejectPhoto();}
 await expect(hello).toBeVisible({timeout:2000});
 await expect(page.getByRole('button',{name:reply})).toBeVisible();
});

for(const result of ['ready','timeout'] as const)test(`a Fast Skip scene event gates the greeting until its photo is ${result==='ready'?'ready':'timed out'}`,async({context,page})=>{
 await mockApp(context,{chats:1});
 const skipScene='scene-after-fast-skip';
 let activeScene=scene;
 let releasePhoto!:()=>void;
 const photoGate=new Promise<void>(resolve=>{releasePhoto=resolve;});
 await context.route('**/web/chats/chat1/messages?*',route=>route.fulfill({json:history(activeScene,activeScene===skipScene)}));
 await context.route('**/web/chats/chat1/events?*',route=>{
  const after=new URL(route.request().url()).searchParams.get('after');
  const events=activeScene===skipScene&&after!=='2'?[{type:'scene',cursor:'2',created_at:createdAt,
   data:{scene_session_id:skipScene,scene_mode:'fast',character_i:1,turn_no:0,scene_turn_no:0}}]:[];
  return route.fulfill({json:{events,cursor:activeScene===scene?'1':'2',operations:[]}});
 });
 await context.route(`**/opening-${skipScene}.svg`,async route=>{
  await photoGate;
  await route.fulfill({contentType:'image/svg+xml',body:svg});
 });
 try{
  await page.goto('/#chats/chat1');
  await expect(page.getByRole('log',{name:'Message history'}).getByText(greeting,{exact:true})).toBeVisible();
  activeScene=skipScene;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const turn=page.locator(`[data-chat-turn="opening-${skipScene}"]`);
  const hello=turn.getByText(greeting,{exact:true});
  const quick=page.getByRole('button',{name:reply});
  await expect(turn).toBeAttached({timeout:10_000});
  await expect(hello).toHaveCount(0);
  await expect(quick).toHaveCount(0);
  const composer=page.getByRole('textbox');
  await composer.fill('Draft for the new scene');
  const send=page.getByRole('button',{name:'Send message'});
  await expect(send).toBeDisabled();
  if(result==='ready'){
   releasePhoto();
   await expect(turn.locator('.chat-photo-current img')).toBeVisible();
   await expect(hello).toHaveCount(0);
  }
  await expect(hello).toBeVisible({timeout:result==='ready'?2000:5500});
  await expect(quick).toBeVisible();
  await expect(send).toBeEnabled();
  if(result==='timeout'){
   await page.evaluate(()=>{location.hash='chats';});
   await expect(turn).toHaveCount(0);
   await page.evaluate(()=>{location.hash='chats/chat1';});
   await expect(hello).toBeVisible({timeout:2000});
   await expect(quick).toBeVisible();
  }
 }finally{releasePhoto();}
});
