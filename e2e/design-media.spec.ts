import {expect,test,type BrowserContext} from '@playwright/test';
import {mockApp,product} from './fixtures';

const photos=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'];
const clip='20000000-0000-4000-8000-000000000001';
const picture=(id:string)=>'https://gateway.test/neutral.svg?photo='+id;
type Rights='none'|'chatpass'|'midnight'|'videopass'|'full'|'midnight-pass'|'gift'|'exhausted';
async function media(context:BrowserContext){
 await mockApp(context,{chats:1,photoSize:300});
 let state:Rights='none',grants=0;
 const features=[['chat','scene_unlock','Scene access'],['one','video_unlock','One clip'],['pass','video_pass','Scene video access']];
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[
  ...features.filter(([,feature])=>feature!=='scene_unlock'||state==='none'||state==='gift'||state==='exhausted')
    .filter(([,feature])=>feature!=='video_pass'||['none','gift','chatpass','midnight'].includes(state))
    .map(([sku,feature_key,title])=>({...product,sku,kind:'feature',title,feature_key,subscription_action:undefined,show_in_panel:true,scene_session_id:'scene1',requires_chat:true})),
  {...product,title:'Base plan',show_in_panel:!['midnight','full','videopass','midnight-pass'].includes(state)},
  {...product,sku:'full',title:'Full plan',subscription_tier:'full',subscription_action:state==='midnight'?'upgrade':'new',
   upgrade:state==='midnight'?{subscription_change:'upgrade',base_sku:product.sku,price:product.price,days:30}:null,
   show_in_panel:!['full','videopass','midnight-pass'].includes(state)}],providers:['test'],pricing_requires_chat:false}}));
 await context.route('**/web/commerce/entitlements',r=>r.fulfill({json:{subscription_sku:null,subscription_until:null,
  subscription_active:['full','midnight','midnight-pass'].includes(state),full_active:state==='full',balances:{}}}));
 await context.route('**/web/chats/chat1/media',r=>r.fulfill({json:{media:photos.map((media_id,i)=>({
  media_id,panel_media_id:media_id,panel_id:String(30+i),scene_session_id:'scene1',media_kind:'photo',unlocked:true,
  photo_url:picture(media_id),created_at:'2026-01-01T00:00:0'+i+'Z'})),video_deliveries:[]}}));
 await context.route('**/web/chats/chat1/media/*/panel*',r=>{const id=new URL(r.request().url()).pathname.split('/').at(-2)!;
  return r.fulfill({json:{media_id:id,photo_url:picture(id),unlocked:true,count:1,position:1,scene_session_id:'scene1',actions:{previous:false,next:false,more:true}}});});
 await context.route('**/web/chats/chat1/media/*/video',r=>{
  if(r.request().method()==='POST'){grants++;return r.fulfill({status:409,json:{error:'stale_video_offer'}});}
  return r.fulfill({json:{media_id:new URL(r.request().url()).pathname.split('/').at(-2),video_id:state==='exhausted'?null:clip,
   animation_available:state!=='exhausted',direct_available:['full','videopass','midnight-pass','gift'].includes(state),full_active:false,video_pass_active:false,
   panel_delivered:false,gift_available:false,scene_session_id:'scene1'}});});
 return {set:(s:Rights)=>{state=s;},grants:()=>grants};
}
for(const [label,width,height] of [['desktop',1180,800],['mobile',390,720],['short',665,440]] as const){
 test('inline offers keep panel branches, media and draft on '+label,async({context,page})=>{
  await page.setViewportSize({width,height});await media(context);
  await page.goto('/#chats/chat1');const panels=page.locator('.chat-photo-panel');
  await expect(panels).toHaveCount(2);const panel=panels.last();
  const drafts=page.getByRole('textbox');await drafts.fill('Saved draft');await drafts.blur();
  await panel.scrollIntoViewIfNeeded();
  const chat=panel.getByRole('button',{name:'Unlock this chat'}),video=panel.getByRole('button',{name:'Animate photo'});
  await chat.click();await expect(panels.first().getByRole('button',{expanded:true})).toHaveCount(0);
  const subscriptions=panel.getByRole('button',{name:'Subscriptions'});
  await subscriptions.click();
  const offers=page.getByRole('dialog',{name:'Subscriptions'});
  await expect(offers.getByRole('button',{name:/Base plan/})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(offers).toHaveCount(0);
  await expect(subscriptions).toBeFocused();
  await expect(chat).toHaveAttribute('aria-expanded','true');
  await video.click();await expect(chat).toHaveAttribute('aria-expanded','false');const one=panel.getByRole('button',{name:/One clip/});
  await expect(one).toBeVisible();
  if(process.env.MP_DESIGN_EVIDENCE&&label!=='short'){
   await panel.evaluate(async el=>{await Promise.allSettled(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
   await page.screenshot({path:process.env.MP_DESIGN_EVIDENCE+'/media-'+label+'.png'});
  }
  await one.click();
  const checkout=page.getByRole('dialog',{name:'Purchase'});
  await expect(checkout.getByRole('heading',{name:'One clip'})).toBeVisible();
  await expect(checkout.getByRole('button',{name:'Back',exact:true})).toHaveCount(0);
  await expect(checkout.getByRole('button',{name:'Confirm purchase'})).toBeEnabled();
  await page.keyboard.press('Escape');await expect(checkout).toHaveCount(0);
  await expect(drafts).toHaveValue('Saved draft');await expect(video).toHaveAttribute('aria-expanded','true');
  await expect(panel.locator('[data-photo-id]')).toHaveAttribute('data-photo-id',photos[1]);expect(new URL(page.url()).hash).toBe('#chats/chat1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 });
}
test('inline offer height moves through intermediate frames and Escape restores keyboard focus',async({context,page})=>{
 await media(context);await page.goto('/#chats/chat1');const panel=page.locator('.chat-photo-panel').last();
 const trigger=panel.getByRole('button',{name:'Unlock this chat'});await trigger.focus();
 for(const reduced of [false,true]){
  await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
  for(const key of ['Enter','Escape']){
   await trigger.evaluate(btn=>{
    const area=document.getElementById(btn.getAttribute('aria-controls')!)!;
    const samples:number[]=[];
    btn.addEventListener('keydown',()=>{
     const start=performance.now();
     const sample=()=>{samples.push(area.getBoundingClientRect().height);
      if(performance.now()-start<300)requestAnimationFrame(sample);else area.dataset.samples=JSON.stringify(samples);
     };sample();
    },{once:true});delete area.dataset.samples;
   });
   await trigger.press(key);const area=panel.locator('.panel-disclosure').first();
   await expect(area).toHaveAttribute('data-samples',/^\[/);
   const samples:number[]=JSON.parse((await area.getAttribute('data-samples'))!);
   const from=samples[0],to=samples.at(-1)!;expect(Math.abs(to-from)).toBeGreaterThan(10);
   expect(samples.some(v=>v>Math.min(from,to)+1&&v<Math.max(from,to)-1)).toBe(!reduced);
  }
  await expect(trigger).toBeFocused();
 }
});
test('server rights select the direct action, subscription branch or exhausted state',async({context,page})=>{
 const fixture=await media(context);
 for(const state of ['chatpass','midnight','videopass','full','midnight-pass','gift','exhausted'] as const){
  fixture.set(state);await page.goto('/#chats/chat1');await page.reload();const panel=page.locator('.chat-photo-panel').last();
  await expect(panel.getByRole('button',{name:'More photos'})).toBeVisible();
  const animate=panel.getByRole('button',{name:'Animate photo'});const initial=fixture.grants();
  if(state==='exhausted'){await expect(animate).toHaveCount(0);continue;}
  await animate.click();
  if(state==='chatpass'||state==='midnight'){
   await expect(panel.getByRole('button',{name:/One clip/})).toBeVisible();await panel.getByRole('button',{name:'Subscriptions'}).click();
   const offers=page.getByRole('dialog',{name:'Subscriptions'});
   await expect(offers.getByRole('button',{name:/Full plan/})).toBeVisible();
   if(state==='midnight')await expect(offers.getByRole('button',{name:/Base plan/})).toHaveCount(0);
   expect(fixture.grants()).toBe(initial);
  }else{
   await expect.poll(fixture.grants).toBe(initial+1);await expect(panel.getByRole('button',{name:/One clip|Subscriptions/})).toHaveCount(0);
  }
 }
});

test('Full from the video branch keeps its captured photo and clip through checkout',async({context,page})=>{
 const fixture=await media(context);
 fixture.set('midnight');
 const posts:object[]=[];
 await context.route('**/web/commerce/purchases**',route=>{
  if(route.request().method()==='POST')posts.push(route.request().postDataJSON());
  return route.fulfill({json:{purchase_id:'fixture-full-video',status:'pending',sku:'full',kind:'subscription',
   provider:'test',price:product.price,checkout_url:null}});
 });
 await page.goto('/#chats/chat1');
 const panel=page.locator('.chat-photo-panel').last();
 const frame=panel.locator('.chat-media-frame');
 const panelAccess=panel.locator('.panel-access');
 const animate=panel.getByRole('button',{name:'Animate photo'});
 await animate.click();
 const subscriptions=panel.getByRole('button',{name:'Subscriptions'});
 await expect(subscriptions).toBeVisible();
 await expect.poll(async()=>Math.abs((await frame.boundingBox())!.width-(await panelAccess.boundingBox())!.width)).toBeLessThan(1);
 await subscriptions.scrollIntoViewIfNeeded();
 const history=page.locator('.chat-history');
 const scrollTop=await history.evaluate(element=>element.scrollTop);
 await subscriptions.click();
 const sheet=page.getByRole('dialog');
 await expect(sheet).toHaveAccessibleName('Subscriptions');
 const isCentered=()=>sheet.evaluate(el=>{
  const bounds=el.getBoundingClientRect();
  return Math.abs(bounds.top+bounds.height/2-innerHeight/2)<1;
 });
 await expect.poll(isCentered).toBe(true);
 await sheet.getByRole('button',{name:/Full plan/}).click();
 await expect(sheet.getByRole('heading',{name:'Full plan'})).toBeVisible();
 await expect.poll(isCentered).toBe(true);
 await expect(sheet.getByRole('button',{name:'Back',exact:true})).toBeVisible();
 await sheet.getByRole('button',{name:'Confirm purchase'}).click();
 await expect(sheet.getByText('Awaiting payment')).toBeVisible();
 expect(posts).toHaveLength(1);
 expect(posts[0]).toMatchObject({sku:'full',chat_code:'chat1',subscription_change:'upgrade'});
 const saved=await page.evaluate(()=>Object.keys(localStorage)
  .filter(key=>key.startsWith('mp:purchase:'))
  .map(key=>JSON.parse(localStorage.getItem(key)!)));
 expect(saved).toContainEqual(expect.objectContaining({purchaseId:'fixture-full-video',chatCode:'chat1',animateMediaId:photos[1],videoId:clip}));
 await page.keyboard.press('Escape');
 await expect(sheet).toHaveCount(0);
 await expect(subscriptions).toBeFocused();
 await expect(animate).toHaveAttribute('aria-expanded','true');
 await expect.poll(()=>history.evaluate(element=>element.scrollTop)).toBeCloseTo(scrollTop,0);
});

test('chat pairs adjacent photos only with replies in the same turn',async({context,page})=>{
 await media(context);
 const at=(second:number)=>`2026-01-01T00:00:0${second}Z`;
 const message=(second:number,turn_no:number,text:string,role='assistant')=>({
  id:`message-${second}`,created_at:at(second),scene_session_id:'scene1',turn_no,text,role,source:'web',
 });
 const longReply='A longer reply that wraps onto another line without horizontal scrolling. '.repeat(3).trim();
 await context.route('**/web/chats/chat1/messages?*',route=>route.fulfill({json:{
  messages:[
   message(0,1,'My reply','user'),{...message(1,2,'Before the photo'),scene_session_id:'previous-scene'},
   {...message(2,2,''),media_kind:'photo',media_id:photos[0],photo_url:picture(photos[0])},
   message(3,2,'This belongs with the photo'),
   {...message(4,3,''),media_kind:'photo',media_id:photos[1],photo_url:picture(photos[1])},
   message(5,4,'This starts a different turn'),
  ],next_before:null,event_cursor:'1',quick_replies:{scene_session_id:'scene1',turn_no:4,options:['Short reply',longReply]},
 }}));
 await page.setViewportSize({width:390,height:800});
 await page.goto('/#chats/chat1');
 const log=page.getByRole('log'),panel=log.locator('.chat-photo-panel').first();
 const caption=panel.getByText('This belongs with the photo');
 const user=log.getByText('My reply'),assistant=log.getByText('Before the photo');
 await expect(caption).toBeVisible();
 await expect(log.locator('article').filter({hasText:'This starts a different turn'})).toHaveClass(/chat-message-assistant/);
 await expect(panel.locator('time')).toHaveAttribute('datetime',at(3));
 await expect(log.locator('.chat-photo-panel').last().locator('time')).toHaveAttribute('datetime',at(4));
 for(const body of [user,assistant,caption]){
  await expect(body).toHaveCSS('font-family',/^Manrope/);
  await expect(body).toHaveCSS('font-size','16px');
  await expect(body).toHaveCSS('line-height','24px');
  await expect(body).toHaveCSS('font-weight','400');
  await expect(body).toHaveCSS('color','rgb(240, 234, 244)');
 }
 await expect(user.locator('..')).toHaveCSS('border-top-width','0px');
 await expect(user.locator('..')).toHaveCSS('padding-top','0px');
 expect((await user.boundingBox())!.x).toBeGreaterThan((await assistant.boundingBox())!.x);
 await expect.poll(()=>panel.evaluate(el=>{
  const rect=(selector:string)=>el.querySelector(selector)!.getBoundingClientRect();
  const photo=rect('.chat-media-frame'),text=rect('p'),time=rect('time'),more=rect('.chat-photo-more');
  return [Math.round(text.top-photo.bottom),Math.round(time.top-text.bottom),Math.round(more.top-time.bottom)];
 })).toEqual([12,4,8]);
 const replies=page.getByLabel('Quick replies');
 const short=replies.getByRole('button',{name:'Short reply'});
 const long=replies.getByRole('button',{name:longReply,exact:true});
 await expect(short).toHaveCSS('font-size','14px');
 await expect(long).toHaveCSS('line-height','20px');
 await expect(long).toHaveCSS('border-top-width','0px');
 expect((await long.boundingBox())!.height).toBeGreaterThan((await short.boundingBox())!.height);
 expect(await replies.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
});
