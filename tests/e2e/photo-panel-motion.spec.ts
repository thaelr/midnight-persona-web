import {expect,test} from '@playwright/test';
import {mockApp,product} from './fixtures';

const scene='scene1',before='10000000-0000-4000-8000-000000000021';
const after='10000000-0000-4000-8000-000000000022',third='10000000-0000-4000-8000-000000000023';
const url=(id:string)=>`https://gateway.test/panel-photo-${id}.svg`;
const at='2026-02-01T00:00:00Z',sku='payment_media_2';
const photo=(id:string)=>({media_id:id,media_kind:'photo',scene_session_id:scene,panel_id:'54',
 panel_media_id:before,unlocked:true,photo_url:url(id),created_at:at});
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="gray"/></svg>';

test('manual navigation keeps the old square frame through a delayed decode and an image failure',async({context,page})=>{
 await mockApp(context,{chats:1});
 let imageRelease!:()=>void,navRelease!:()=>void,retryRelease!:()=>void,posted=0,galleryReads=0,retrying=false;
 const imageGate=new Promise<void>(resolve=>{imageRelease=resolve;});
 const navGate=new Promise<void>(resolve=>{navRelease=resolve;});
 const retryGate=new Promise<void>(resolve=>{retryRelease=resolve;});
 let selected=before;
 await context.route('**/panel-photo-*.svg',async route=>{
  if(route.request().url()===url(after))await imageGate;
  if(route.request().url()===url(third)){
   if(!retrying)return route.fulfill({status:404});
   await retryGate;
  }
  await route.fulfill({contentType:'image/svg+xml',body:svg});
 });
 await context.route('**/web/chats/chat1/media',route=>{
  galleryReads++;return route.fulfill({json:{media:[photo(before)],video_deliveries:[]}});
 });
 await context.route('**/web/chats/chat1/media/*/panel*',async route=>{
  if(route.request().method()==='POST'){
   posted++;
   if(selected===before){await navGate;selected=after;}
   else selected=third;
  }
  return route.fulfill({json:{sku,media_id:selected,photo_url:url(selected),unlocked:true,
   scene_session_id:scene,position:[before,after,third].indexOf(selected)+1,count:3,
   actions:{previous:true,next:true,more:true}}});
 });
 await page.goto('/#chats/chat1');
 const panel=page.locator('.chat-photo-panel'),frame=panel.locator('.chat-media-frame');
 const image=panel.locator('.chat-photo-current img'),next=panel.getByRole('button',{name:'Next item'});
 await expect(image).toHaveAttribute('src',url(before));
 await expect(panel.getByLabel('Photo position')).toHaveText('1/3');
 const size=await frame.boundingBox();
 expect(size!.height).toBeCloseTo(size!.width,0);
 try{
  await next.click();await expect.poll(()=>posted).toBe(1);
  await expect(next).toBeDisabled();
  await expect(image).toHaveAttribute('src',url(before));
  await expect(panel.locator('.chat-photo-current')).toHaveAttribute('data-dim','true');
  navRelease();
  await expect.poll(()=>galleryReads).toBeGreaterThan(1);
  await expect(panel.locator('.chat-photo-wait')).toBeVisible();
  await expect(panel.getByLabel('Photo position')).toHaveText('1/3');
  expect((await frame.boundingBox())!.height).toBe(size!.height);
 }finally{navRelease();imageRelease();}
 await expect(image).toHaveAttribute('src',url(after));
 await expect(panel.getByLabel('Photo position')).toHaveText('2/3');
 await expect(panel.locator('.chat-photo-wait,.chat-photo-previous')).toHaveCount(0);
 await next.click();
 await expect(panel.getByRole('alert')).toContainText('Could not load the photo');
 await expect(image).toHaveAttribute('src',url(after));
 await expect(panel.getByLabel('Photo position')).toHaveText('2/3');
 retrying=true;
 await page.emulateMedia({reducedMotion:'reduce'});
 try{
  await panel.getByRole('button',{name:'Refresh',exact:true}).click();
  await expect(panel.locator('.chat-photo-wait')).toHaveCSS('animation-name','none');
  await expect(image).toHaveCSS('filter','none');
 }finally{retryRelease();}
 await expect(image).toHaveAttribute('src',url(third));
 await expect(panel.locator('.chat-photo-previous')).toHaveCount(0);
 expect(posted).toBe(2);
 await page.evaluate(()=>{document.documentElement.dir='rtl';});
 const previous=panel.getByRole('button',{name:'Previous item'});
 expect((await previous.boundingBox())!.x).toBeGreaterThan((await next.boundingBox())!.x);
});

for(const paid of [true,false])test(`another photo ${paid?'reuses the offer after cancel and requires explicit payment':'uses the existing free unlock without checkout'}`,async({context,page})=>{
 await mockApp(context,{chats:1,authMethods:['email']});
 let regens=0,spent=0,unlocks=0,granted=false,eventSent=false,offerFormed=false;
 let release!:()=>void;
 const forming=new Promise<void>(resolve=>{release=resolve;});
 const price={amount:'12',currency:'CRD'};
 const offer={media_id:after,sku,conditions:{price:paid?price:null,price_required:paid?12:0}};
 const grant=photo(after);
 const plan={...product,kind:'photo',sku,title:'Photo',price:{amount:'12',currency:'USD'},providers:[],
  settlement_methods:['credits'],credit_price:12,requires_chat:true,scene_session_id:scene,free_available:false};
 await context.route('**/panel-photo-*.svg',route=>route.fulfill({contentType:'image/svg+xml',body:svg}));
 await context.route('**/web/commerce/catalog*',route=>route.fulfill({json:{products:[plan],providers:[],
  credit_topup:{sku:'credit_topup',min_base:100,max_base:10000,registration_reward:50,quotes:{}},pricing_requires_chat:false}}));
 await context.route('**/web/commerce/entitlements',route=>route.fulfill({json:{subscription_sku:null,subscription_until:null,
  credit_eligible:true,credit_balance:50,credit_hold:false,balances:{}}}));
 await context.route('**/web/chats/chat1/events*',route=>{
  const afterCursor=new URL(route.request().url()).searchParams.get('after');
  const events=eventSent&&afterCursor!=='2'?[{type:'media_unlocked',cursor:'2',created_at:at,data:grant}]:[];
  return route.fulfill({json:{events,cursor:eventSent?'2':'1',operations:[]}});
 });
 await context.route('**/web/chats/chat1/media',route=>route.fulfill({json:{media:[photo(before),
  ...(granted?[grant]:offerFormed?[{...offer,scene_session_id:scene,panel_id:'54',panel_media_id:before,
   media_kind:'photo',created_at:at,unlocked:false}]:[])],video_deliveries:[]}}));
 await context.route('**/web/chats/chat1/media/*/panel*',async route=>{
  if(route.request().method()==='POST'){
   regens++;await forming;offerFormed=true;
  }
  const id=granted&&new URL(route.request().url()).searchParams.get('current_media_id')===after?after:before;
  return route.fulfill({json:{sku,media_id:id,photo_url:url(id),unlocked:true,scene_session_id:scene,
   position:id===before?1:2,count:granted?2:1,actions:{previous:false,next:false,more:!granted},
   ...(route.request().method()==='POST'?{offer}:{})}});
 });
 await context.route('**/web/chats/chat1/media/*/unlock',route=>{
  unlocks++;granted=true;
  return route.fulfill({json:grant});
 });
 await context.route('**/web/commerce/purchases**',route=>{
  if(route.request().method()==='POST'){
   spent++;granted=true;eventSent=true;
   expect(route.request().postDataJSON()).toMatchObject({sku,media_id:after,expected_price:price});
  }
  return route.fulfill({json:{purchase_id:'another-photo-receipt',sku,kind:'photo',status:'fulfilled',
   provider:'credits',settlement:'credits',price,media_id:after,checkout_url:null}});
 });
 await page.goto('/#chats/chat1');
 const panel=page.locator('.chat-photo-panel');
 const another=panel.getByRole('button',{name:'Another photo',exact:true});
 const pay=panel.getByRole('button',{name:'Pay 12 CRD',exact:true});
 await expect(another.locator('[data-eye=intimate]')).toBeVisible();
 try{
  await another.click();
  await expect.poll(()=>regens).toBe(1);
  await expect(another).toBeDisabled();
  await page.mouse.move(0,0);
  await expect(another.locator('mask path').first()).toHaveAttribute('d',/C6\.9 6\.8/);
  await expect(panel.locator('.chat-photo-current')).not.toHaveAttribute('data-dim','true');
  expect(spent).toBe(0);
 }finally{release();}
 if(paid){
  await expect(pay).toBeEnabled();expect(spent).toBe(0);
  await panel.getByRole('button',{name:'Cancel'}).click();
  await another.click();await expect(pay).toBeEnabled();
  expect(regens).toBe(1);expect(spent).toBe(0);
  await pay.click();
  await expect.poll(()=>spent).toBe(1);
 }else await expect(pay).toHaveCount(0);
 await expect(panel.locator('.chat-photo-current img')).toHaveAttribute('src',url(after));
 expect(regens).toBe(1);expect(spent).toBe(paid?1:0);expect(unlocks).toBe(paid?0:1);
 await expect(page.getByRole('dialog',{name:'Purchase'})).toHaveCount(0);
});

for(const long of [false,true])test(`photo navigation keeps panel geometry in a ${long?'long':'short'} dialogue`,async({context,page})=>{
 await mockApp(context,{chats:1});
 await page.setViewportSize({width:1280,height:1000});
 let current=before,releaseAvailability!:()=>void;
 const holdAvailability=new Promise<void>(resolve=>{releaseAvailability=resolve;});
 const history=Array.from({length:long?30:1},(_,index)=>({
  id:`layout-${index}`,role:'assistant',text:`A message in the dialogue ${index}`,source:'web',scene_session_id:scene,
  turn_no:index+1,created_at:new Date(Date.UTC(2026,0,1,0,0,index)).toISOString(),
 }));
 await context.route('**/web/chats/chat1/messages?*',route=>route.fulfill({json:{
  scene_session_id:scene,messages:history,next_before:null,event_cursor:'1',quick_replies:null,
 }}));
 await context.route('**/panel-photo-*.svg',route=>route.fulfill({contentType:'image/svg+xml',body:svg}));
 await context.route('**/web/chats/chat1/media',route=>route.fulfill({json:{media:[photo(before),photo(after)],video_deliveries:[]}}));
 await context.route('**/web/chats/chat1/media/*/panel*',route=>{
  const action=route.request().method()==='POST'?route.request().postDataJSON().action:null;
  if(action==='photo_next')current=after;
  if(action==='photo_prev')current=before;
  return route.fulfill({json:{sku,media_id:current,unlocked:true,photo_url:url(current),scene_session_id:scene,
   position:current===before?1:2,count:2,actions:{previous:true,next:true,more:current===before}}});
 });
 await context.route('**/web/chats/chat1/media/*/video',async route=>{
  const id=new URL(route.request().url()).pathname.split('/').at(-2);
  if(id===after)await holdAvailability;
  const available=id===before||!long;
  return route.fulfill({json:{media_id:id,scene_session_id:scene,
   video_id:available?'20000000-0000-4000-8000-000000000001':null,
   animation_available:available,direct_available:available,full_active:false,video_pass_active:false,panel_delivered:false}});
 });
 await context.route('**/web/commerce/catalog*',route=>route.fulfill({json:{products:[{
  ...product,sku:'unlock-fixture',title:'Scene access',kind:'feature',feature_key:'scene_unlock',
  subscription_action:undefined,requires_chat:true,scene_session_id:scene,
 }],providers:['test'],pricing_requires_chat:false}}));
 await page.goto('/#chats/chat1');
 const panel=page.locator('.chat-photo-panel');
 const animate=panel.getByRole('button',{name:'Animate photo',exact:true});
 const unlock=panel.getByRole('button',{name:'Chat access'});
 const another=panel.getByRole('button',{name:'Another photo',exact:true});
 const next=panel.getByRole('button',{name:'Next item'});
 const frame=panel.locator('.chat-media-frame'),actions=panel.locator('.chat-media-actions');
 const measure=async()=>{
  const [photo,rows]=await Promise.all([frame.boundingBox(),actions.boundingBox()]);
  return {top:Math.round(photo!.y),bottom:Math.round(photo!.y+photo!.height),rows:Math.round(rows!.height)};
 };
 await expect(animate).toBeEnabled();
 await expect(unlock).toBeEnabled();
 await expect(another).toBeVisible();
 await expect(next).toBeEnabled();
 const geometry=await measure(),trigger=await unlock.getAttribute('id');
 try{
  await next.click();
  await expect(panel.locator('.chat-photo-current img')).toHaveAttribute('src',url(after));
  await expect(animate).toBeDisabled();
  await expect(animate).toHaveAttribute('aria-busy','true');
  await expect(another).toHaveCount(0);
  await expect(unlock).toHaveAttribute('id',trigger!);
  expect(await measure()).toEqual(geometry);
 }finally{releaseAvailability();}
 if(long)await expect(animate).toHaveCount(0);
 else await expect(animate).toBeEnabled();
 expect(await measure()).toEqual(geometry);

 await unlock.click();
 await expect(unlock).toHaveAttribute('aria-expanded','true');
 await panel.getByRole('button',{name:'Previous item'}).click();
 await expect(panel.locator('.chat-photo-current img')).toHaveAttribute('src',url(before));
 await expect(unlock).toHaveAttribute('aria-expanded','true');
 await expect(unlock).toHaveAttribute('id',trigger!);
});
