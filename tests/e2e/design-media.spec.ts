import {expect,test,type BrowserContext} from '@playwright/test';
import {mockApp,product,userId as fixtureUserId} from './fixtures';
import eyeMotion from '../../src/components/eye-morph.json' with {type:'json'};

const photos=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'];
const clip='20000000-0000-4000-8000-000000000001';
const picture=(id:string)=>'https://gateway.test/neutral.svg?photo='+id;
type Rights='none'|'chatpass'|'midnight'|'videopass'|'full'|'midnight-pass'|'gift'|'exhausted';
async function media(context:BrowserContext){
 await mockApp(context,{chats:1,photoSize:300,authMethods:['email']});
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
  const chat=panel.getByRole('button',{name:'Chat access'}),video=panel.getByRole('button',{name:'Animate photo'});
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
  await expect(checkout.getByRole('button',{name:'Continue to payment'})).toBeEnabled();
  await page.keyboard.press('Escape');await expect(checkout).toHaveCount(0);
  await expect(drafts).toHaveValue('Saved draft');await expect(video).toHaveAttribute('aria-expanded','true');
  await expect(panel.locator('[data-photo-id]')).toHaveAttribute('data-photo-id',photos[1]);expect(new URL(page.url()).hash).toBe('#chats/chat1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 });
}
test('inline offer height moves through intermediate frames and Escape restores keyboard focus',async({context,page})=>{
 await media(context);await page.goto('/#chats/chat1');const panel=page.locator('.chat-photo-panel').last();
 const trigger=panel.getByRole('button',{name:'Chat access'});await trigger.focus();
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
test('manual history scrolling cancels a media disclosure reveal',async({context,page})=>{
 await media(context);
 await page.setViewportSize({width:390,height:680});
 await page.goto('/#chats/chat1');
 const log=page.getByRole('log',{name:'Message history'});
 const trigger=log.locator('.chat-photo-panel').last().getByRole('button',{name:'Chat access'});
 await trigger.click();
 const area=log.locator('.chat-photo-panel').last().locator('.panel-disclosure').first();
 await page.mouse.wheel(0,-10000);
 await expect.poll(()=>log.evaluate(el=>el.scrollTop)).toBe(0);
 await area.evaluate(async el=>{await Promise.allSettled(el.getAnimations().map(animation=>animation.finished));});
 await expect.poll(()=>log.evaluate(el=>el.scrollTop)).toBe(0);
});
test('server rights select the direct action, subscription branch or exhausted state',async({context,page})=>{
 const fixture=await media(context);
 for(const state of ['chatpass','midnight','videopass','full','midnight-pass','gift','exhausted'] as const){
  fixture.set(state);await page.goto('/#chats/chat1');await page.reload();const panel=page.locator('.chat-photo-panel').last();
  await expect(panel.getByRole('button',{name:'Another photo'})).toBeVisible();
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

test.describe('touch media eye',()=>{
 test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:720}});
 test('opens once after continuous row visibility and survives gallery refresh',async({context,page})=>{
  await media(context);
  await page.goto('/#chats/chat1');
  const panel=page.locator('.chat-photo-panel').last();
  const row=panel.getByRole('button',{name:'Animate photo'});
  const eye=row.locator('[data-eye=video]');
  const aperture=eye.locator('mask path').first();
  const scrollAway=async()=>{
   await page.getByRole('log').press('Home');
   await expect(row).not.toBeInViewport();
  };
  await expect(eye).toBeAttached();
  await scrollAway();
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeInViewport({ratio:.6});
  await expect(aperture).toHaveAttribute('d',eyeMotion.eyePath.closed);
  await scrollAway();
  await page.waitForTimeout(1100);
  await expect(aperture).toHaveAttribute('d',eyeMotion.eyePath.closed);
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await expect(eye).toHaveCount(0);
  await page.waitForTimeout(1100);
  await row.click();
  await expect(aperture).toHaveAttribute('d',eyeMotion.eyePath.closed,{timeout:500});
  await expect(aperture).toHaveAttribute('d',eyeMotion.eyePath.open);
  await scrollAway();
  await row.scrollIntoViewIfNeeded();
  await expect(aperture).toHaveAttribute('d',eyeMotion.eyePath.open,{timeout:500});
  const refreshed=page.waitForResponse(response=>new URL(response.url()).pathname==='/web/chats/chat1/media'&&response.ok());
  await panel.getByRole('button',{name:'Another photo'}).click();
  await refreshed;
  await expect(aperture).toHaveAttribute('d',eyeMotion.eyePath.open,{timeout:500});
  await row.click();
  await expect(row.locator('[data-icon=minus]')).toBeVisible();
  await row.click();
  await expect(aperture).toHaveAttribute('d',eyeMotion.eyePath.open,{timeout:500});
 });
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
 await page.evaluate(()=>{window.open=()=>null;});
 await sheet.getByRole('button',{name:'Continue to payment'}).click();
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
   message(0,1,'My reply','user'),message(1,1,'*She looks up* Before the photo. *She smiles* Hello!\n\n*unfinished'),
   {...message(2,2,''),media_kind:'photo',media_id:photos[0],photo_url:picture(photos[0])},
   message(3,2,'*She gestures* This belongs with the photo'),
   {...message(4,3,''),media_kind:'photo',media_id:photos[1],photo_url:picture(photos[1])},
   message(5,4,'This starts a different turn'),
  ],next_before:null,event_cursor:'1',quick_replies:{scene_session_id:'scene1',turn_no:4,options:['*I pause* Short reply',longReply]},
 }}));
 await page.setViewportSize({width:390,height:800});
 await page.goto('/#chats/chat1');
 const log=page.getByRole('log'),panel=log.locator('.chat-photo-panel').first();
 const caption=panel.locator('p.chat-media-text');
 const user=log.locator('.chat-message-user p').filter({hasText:'My reply'}),assistant=log.locator('.chat-message-assistant p').filter({hasText:'Before the photo'});
 await expect(caption).toBeVisible();
 await expect(panel.locator('.chat-dialogue-action')).toHaveText('She gestures');
 await expect(assistant.locator('.chat-dialogue-action')).toHaveText(['She looks up','She smiles']);
 await expect(assistant.locator('.chat-dialogue-paragraph')).toHaveText([
  'She looks up Before the photo. She smiles Hello!', '*unfinished',
 ]);
 await expect(assistant.locator('.chat-dialogue-action').first()).toHaveCSS('font-style','oblique 10deg');
 await expect(log.locator('article').filter({hasText:'This starts a different turn'})).toHaveClass(/chat-message-assistant/);
 const photoTurn=log.locator('.chat-turn').filter({hasText:'This belongs with the photo'});
 await expect(photoTurn.locator('time')).toHaveCount(1);
 await expect(photoTurn.locator('time')).toHaveAttribute('datetime',at(2));
 await expect(log.locator('.chat-turn').filter({hasText:'This starts a different turn'}).locator('time')).toHaveAttribute('datetime',at(5));
 for(const body of [user,assistant,caption]){
  await expect(body).toHaveCSS('font-family',/^Manrope/);
  await expect(body).toHaveCSS('font-size','16px');
  await expect(body).toHaveCSS('line-height','24px');
  await expect(body).toHaveCSS('font-weight','500');
  await expect(body).toHaveCSS('color','rgb(240, 234, 244)');
 }
 await expect(user.locator('..')).toHaveCSS('border-top-width','0px');
 await expect(user.locator('..')).toHaveCSS('padding-top','0px');
 expect((await user.boundingBox())!.x).toBeGreaterThan((await assistant.boundingBox())!.x);
 const replies=page.getByLabel('Quick replies');
 const short=replies.getByRole('button',{name:'I pause Short reply'});
 await expect(short.locator('.chat-dialogue-action')).toHaveText('I pause');
 const long=replies.getByRole('button',{name:longReply,exact:true});
 await expect(short).toHaveCSS('font-size','16px');
 await expect(long).toHaveCSS('line-height','24px');
 await expect(long).toHaveCSS('border-top-width','0px');
 expect((await long.boundingBox())!.height).toBeGreaterThan((await short.boundingBox())!.height);
 expect(await replies.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
});

for(const earlier of [false,true])test(`history hydrates a grouped panel before the gallery ${earlier?'when its anchor is paginated':'on the first page'}`,async({context,page})=>{
 await mockApp(context,{chats:1,photoSize:150});
 await page.setViewportSize({width:1280,height:1440});
 const [root,child]=photos,scene='scene1',panelId='55';
 const at=(second:number)=>new Date(Date.UTC(2026,0,1,0,0,second)).toISOString();
 const reply={id:'t:4',text:'The panel belongs to this reply.',role:'assistant',source:'web',scene_session_id:scene,turn_no:4,created_at:at(4)};
 const member=(id:string)=>({media_id:id,media_kind:'photo',scene_session_id:scene,panel_id:panelId,panel_media_id:root,
  anchor_message_id:reply.id,unlocked:true,photo_url:picture(id),created_at:at(id===root?5:6)});
 const panelMedia=photos.map(member);
 const photoMessages=panelMedia.map((photo,i)=>({...reply,id:'m:'+i,text:'',created_at:photo.created_at,
  media_kind:'photo',media_id:photo.media_id,photo_url:photo.photo_url,panel_id:panelId}));
 const independent={...photoMessages[1],id:'m:telegram',source:'telegram',turn_no:7,created_at:at(7),panel_id:null};
 let galleryReads=0;
 const gallery=Promise.withResolvers<void>();
 await context.route('**/web/chats/chat1/messages?*',r=>{
  const before=new URL(r.request().url()).searchParams.get('before');
  const messages=before?[reply]:[...(earlier?[]:[reply]),...photoMessages,independent];
  return r.fulfill({json:{messages,panel_media:panelMedia,scene_session_id:scene,
   next_before:earlier&&!before?'older':null,event_cursor:'0',quick_replies:null}});
 });
 await context.route('**/web/chats/chat1/media',async r=>{
  galleryReads++;
  await gallery.promise;
  await r.fulfill({json:{media:[...panelMedia].reverse(),video_deliveries:[]}});
 });
 await context.route('**/media/'+root+'/panel*',r=>{
  const id=r.request().method()==='POST'?child:new URL(r.request().url()).searchParams.get('current_media_id')??root;
  return r.fulfill({json:{media_id:id,scene_session_id:scene,unlocked:true,photo_url:picture(id),
   position:id===root?1:2,count:2,actions:{previous:id===child,next:id===root,more:false}}});
 });
 const log=page.getByRole('log');
 const card=log.locator('.chat-photo-panel').filter({hasText:reply.text});
 await page.goto('/#chats/chat1');
 try{
  await expect.poll(()=>galleryReads).toBe(1);
  await expect(log.locator('[data-chat-photo-message="m:telegram"]')).toBeVisible();
  if(earlier){
   await expect(log.locator('.chat-photo-panel')).toHaveCount(1);
   await expect(card).toHaveCount(0);
   await log.getByRole('button',{name:'Earlier messages ↑'}).click();
  }
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('[data-photo-id]')).toHaveAttribute('data-photo-id',root);
  await expect(log.locator('.chat-photo-panel')).toHaveCount(2);
  await expect(log.locator('[data-chat-photo-message="m:0"],[data-chat-photo-message="m:1"]')).toHaveCount(0);
  await card.evaluate(element=>{element.setAttribute('data-hydrated-node','original');});
  await card.getByRole('button',{name:'Next item'}).click();
  await expect(card.locator('[data-photo-id]')).toHaveAttribute('data-photo-id',child);
  const response=page.waitForResponse(r=>r.url().endsWith('/web/chats/chat1/media'));
  gallery.resolve();
  await response;
 }finally{gallery.resolve();}
 await expect(card).toHaveAttribute('data-hydrated-node','original');
 await expect(card.locator('[data-photo-id]')).toHaveAttribute('data-photo-id',child);
 await expect(log.locator('.chat-photo-panel')).toHaveCount(2);
});

test('Web offer waits for its scene anchor and keeps its node through unlock, replay and reload',async({context,page})=>{
 await mockApp(context,{chats:1,photoSize:150});
 const code='chat1',scene='scene1',id=photos[1],opening=photos[0];
 const at=(turn:number)=>new Date(Date.UTC(2026,0,1,0,0,turn)).toISOString();
 const message=(id:string,text:string,turn:number)=>({id,text,role:'assistant',source:'web',scene_session_id:scene,turn_no:turn,created_at:at(turn)});
 const anchor=message('t:4','The anchored reply.',4);
 const rows=[{...message('m:start','',0),media_kind:'photo',media_id:opening,photo_url:picture(opening)},
  message('t:1','The opening reply.',1),message('t:2','Earlier in the conversation.',2)];
 const offer={media_id:id,media_kind:'photo',scene_session_id:scene,panel_id:'55',panel_media_id:id,
  anchor_message_id:anchor.id,turn_no:4,price:null,price_required:0,sku:'free-photo'};
 const locked={...offer,created_at:at(3),unlocked:false,conditions:{price:null,price_required:0}};
 const access={unlocked:true,media_id:id,media_kind:'photo',scene_session_id:scene,panel_id:'55',photo_url:picture(id)};
 let cursor=0,offered=false,opened=false,galleries=0,blockGallery=false,lastSeen=-1;
 let release!:()=>void;const held=new Promise<void>(resolve=>{release=resolve;});
 const events:{cursor:string;type:string;created_at:string;data:object}[]=[];
 const add=(type:string,data:object)=>{events.push({cursor:String(++cursor),type,created_at:at(cursor+2),data});};
 await context.route('**/web/chats/'+code+'/messages*',r=>r.fulfill({json:{messages:rows,next_before:null,event_cursor:String(cursor),quick_replies:null}}));
 await context.route('**/web/chats/'+code+'/events*',async r=>{
  const after=Number(new URL(r.request().url()).searchParams.get('after'));
  lastSeen=cursor;
  await r.fulfill({json:{cursor:String(cursor),events:events.filter(e=>Number(e.cursor)>after),operations:[]}});
 });
 await context.route('**/web/chats/'+code+'/media',async r=>{
  galleries++;
  const snapshot=offered?[opened?{...access,panel_media_id:id,anchor_message_id:anchor.id,created_at:at(12)}:locked]:[];
  if(blockGallery)await held;
  await r.fulfill({json:{media:[...snapshot,
   {...locked,media_id:clip,panel_media_id:clip,panel_id:'89',scene_session_id:'unloaded-scene'},
   {...locked,media_id:photos[0],panel_media_id:photos[0],panel_id:'90',scene_session_id:'older-scene',anchor_message_id:'t:70'}],video_deliveries:[]}});
 });
 await context.route('**/media/'+id+'/unlock',r=>{opened=true;return r.fulfill({json:access});});
 await context.route('**/media/'+id+'/panel*',async r=>{if(blockGallery)await held;await r.fulfill({json:{media_id:id,unlocked:true,photo_url:picture(id),scene_session_id:scene,count:1,position:1,actions:{more:false,next:false,previous:false}}});});
 const wake=async()=>{const target=cursor;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect.poll(()=>lastSeen).toBe(target);};
 const cards=page.locator('.chat-history-inner .chat-turn article');
 const panel=cards.filter({hasText:anchor.text});
 await page.goto('/#chats/chat1');await expect(cards.getByText('Earlier in the conversation.')).toBeVisible();await expect.poll(()=>lastSeen).toBe(0);
 offered=true;add('media_offer',offer);await wake();
 await expect(page.getByText('A photo for you')).toHaveCount(0);
 rows.push(anchor,message('t:5','The following reply.',5));
 add('message',anchor);add('message',rows.at(-1)!);await wake();
 await expect(panel.getByRole('button',{name:/Get photo/})).toBeVisible();
 const position=()=>cards.evaluateAll(items=>items.map(item=>item.textContent).findIndex(text=>text?.includes('The anchored reply.')));
 const before=await position();expect(before).toBeGreaterThan(1);
 await panel.locator('.chat-photo-panel').evaluate(el=>{el.setAttribute('data-node-proof','original');});
 const initialGalleries=galleries;blockGallery=true;
 try {
  // A legacy video refresh took a locked snapshot before the authoritative photo grant.
  add('video_delivered',{delivery_id:clip,requested_photo_uuid:id,scene_session_id:scene});await wake();
  await expect.poll(()=>galleries).toBe(initialGalleries+1);
  await panel.getByRole('button',{name:/Get photo/}).click();
  const image=panel.locator('img');await expect(image).toBeVisible();
  await expect.poll(()=>image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth>0)).toBe(true);
  expect(galleries).toBe(initialGalleries+1);
  add('media_offer',offer);await wake();await expect(image).toBeVisible();
  await expect(panel.locator('[data-node-proof="original"]')).toHaveCount(1);expect(await position()).toBe(before);
 }finally{blockGallery=false;release();}
 await expect(panel.locator('img')).toBeVisible();
 await page.reload();await expect(panel.locator('img')).toBeVisible();expect(await position()).toBe(before);
 await expect(cards.filter({hasText:'The following reply.'})).toHaveCount(1);
 await expect(page.getByText('A photo for you')).toHaveCount(0);
});

test('sending from idle wakes events before the POST acknowledgement',async({context,page})=>{
 await mockApp(context,{chats:1});
 let polls=0,posted=false,ack!:()=>void;const delayed=new Promise<void>(resolve=>{ack=resolve;});
 await context.route('**/web/chats/chat1/events*',r=>{polls++;return r.fallback();});
 await context.route('**/web/chats/chat1/messages*',async r=>{
  if(r.request().method()==='POST'){posted=true;await delayed;}await r.fallback();
 });
 await page.goto('/#chats/chat1');await expect.poll(()=>polls).toBeGreaterThan(0);
 await page.getByRole('textbox').fill('Wake the conversation');
 const before=polls;
 try {
  await page.getByRole('button',{name:'Send message'}).click();await expect.poll(()=>posted).toBe(true);
  await expect.poll(()=>polls,{timeout:2000}).toBeGreaterThan(before);
  await expect.poll(()=>polls,{timeout:2400}).toBeGreaterThan(before+1);
 }finally{ack();}
});

for(const outcome of ['immediate','recovery','changed price'] as const)test(
 outcome==='recovery'?'recovered CRD photo receipt returns only to its original chat':
 outcome==='changed price'?'a changed CRD photo price requires a fresh confirmation':'confirmed CRD photo receipt wakes the same anchored panel without reloading its gallery',
 async({context,page})=>{
 const recovery=outcome==='recovery';
 await mockApp(context,{chats:recovery?2:1,authMethods:['email'],photoSize:100});
 const id=photos[1],scene='scene1',time='2026-02-01T00:00:00Z',title='This reply owns the credit photo.';
 const detail={media_id:id,media_kind:'photo',scene_session_id:scene,panel_id:'52',panel_media_id:id,anchor_message_id:'t:3'};
 const locked={...detail,unlocked:false,sku:recovery?'payment_media_2':'payment_media_1',conditions:{price:{amount:'10',currency:'CRD'},price_required:10},created_at:time};
 const reply={id:'t:3',role:'assistant',source:'web',text:title,scene_session_id:scene,turn_no:3,created_at:time};
 const plan={...product,kind:'photo',sku:locked.sku,title:'Photo',price:{amount:'10',currency:'RUB'},providers:[],
  settlement_methods:['credits'],credit_price:10,requires_chat:true,scene_session_id:scene,free_available:false};
 const receipt={purchase_id:'paid-photo-receipt',sku:plan.sku,kind:'photo',status:'fulfilled',provider:'credits',
  settlement:'credits',price:{amount:'10',currency:'CRD'},media_id:id,checkout_url:null};
 let galleryReads=0,balance=50,granted=false,fulfilledReads=0;const posts:Record<string,unknown>[]=[];
 await context.route('**/web/chats/chat1/messages*',r=>r.fulfill({json:{messages:[reply],next_before:null,event_cursor:granted?'1':'0',quick_replies:null}}));
 await context.route('**/web/chats/chat1/media',r=>{galleryReads++;return r.fulfill({json:{media:[granted?{...detail,unlocked:true,photo_url:picture(id)}:locked],video_deliveries:[]}});});
 await context.route('**/web/chats/chat1/media/*/unlock',r=>r.fulfill({status:402,json:{error:'payment_required'}}));
 await context.route('**/web/chats/chat1/events*',r=>{
  const after=new URL(r.request().url()).searchParams.get('after');
  const events=granted&&after==='0'?[{cursor:'1',type:'media_unlocked',created_at:time,data:{...detail,photo_url:picture(id)}}]:[];
  return r.fulfill({json:{events,operations:[],cursor:granted?'1':'0'}});
 });
 const sceneOffer={...plan,sku:'scene-fixture',title:'Scene access',kind:'feature',feature_key:'scene_unlock',credit_price:20,show_in_panel:true};
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[plan,sceneOffer],credit_topup:{sku:'credit_topup',min_base:100,max_base:10000,registration_reward:50,quotes:{}},providers:[],pricing_requires_chat:false}}));
 await context.route('**/web/commerce/entitlements',r=>r.fulfill({json:{subscription_sku:null,subscription_until:null,balances:{},
  credit_eligible:true,credit_balance:balance,credit_hold:false}}));
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='POST'){posts.push(r.request().postDataJSON());balance-=10;granted=!recovery;}
  if(granted&&r.request().method()==='GET')fulfilledReads++;
  return r.fulfill({json:granted?receipt:{...receipt,status:'fulfillment_pending'}});
 });
 await page.goto('/#chats/chat1');
 const card=page.locator('article.chat-media').filter({hasText:title});
 const photoAction=card.getByRole('button',{name:'Unlock photo',exact:true});
 await expect(photoAction).toBeVisible();
 await expect(photoAction).not.toContainText('10 CRD');
 const eye=card.locator(`[data-eye=${recovery?'intimate':'photo'}]`);
 await expect(eye).toBeVisible();
 expect(posts).toHaveLength(0);
 const sheet=page.getByRole('dialog');
 await photoAction.click();
 const pay=card.getByRole('button',{name:'Pay 10 CRD',exact:true});
 await expect(pay).toBeVisible();
 await expect(eye).toBeHidden();
 await expect(sheet).toHaveCount(0);
 expect(posts).toHaveLength(0);
 await card.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(photoAction).toBeFocused();
 await photoAction.click();
 await pay.press('Escape');
 await expect(photoAction).toBeFocused();
 expect(posts).toHaveLength(0);
 await photoAction.click();
 await card.getByRole('button',{name:'Chat access'}).click();
 await expect(pay).toHaveCount(0);
 await expect(photoAction).toBeEnabled();
 await photoAction.click();
 if(outcome==='changed price')plan.credit_price=12;
 await pay.click();
 if(outcome==='changed price'){
  await expect(sheet.getByText('12 CRD',{exact:true})).toBeVisible();
  expect(posts).toHaveLength(0);
  return;
 }
 await expect.poll(()=>posts.length).toBe(1);
 await expect(sheet).toHaveCount(0);
 if(recovery){
   await page.evaluate(()=>{location.hash='chats/chat2';});
   await expect(sheet).toHaveCount(0);
   await page.getByRole('button',{name:'Open actions menu'}).click();
   await page.getByRole('button',{name:'Language',exact:true}).click();
   const otherDialog=page.getByRole('dialog',{name:'Language'});await expect(otherDialog).toBeVisible();
   granted=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await expect.poll(()=>fulfilledReads,{timeout:10000}).toBeGreaterThan(0);
   await expect(otherDialog).toBeVisible();await expect(page).toHaveURL(/#chats\/chat2$/);
   await page.keyboard.press('Escape');await page.evaluate(()=>{location.hash='chats/chat1';});
 }
 await expect(sheet).toHaveCount(0,{timeout:2500});
  await expect(card.locator('img')).toBeVisible();await expect(card.locator('img')).toHaveAttribute('src',picture(id));
  await page.getByRole('textbox').fill('Continue the conversation');await expect(page.getByRole('textbox')).toBeFocused();
 expect(posts).toHaveLength(1);expect(posts[0]).toMatchObject({sku:plan.sku,settlement:'credits',media_id:id,
  expected_scene_session_id:scene,expected_price:{amount:'10',currency:'CRD'}});
 if(!recovery)expect(galleryReads).toBe(1);expect(balance).toBe(40);
});

for(const denial of ['locked','forbidden'])test('stale panel URL and duplicate unlock cannot outlive a '+denial+' gallery response',async({context,page})=>{
 await mockApp(context,{chats:1,photoSize:90});
 const id=photos[1],scene='scene1',at='2026-01-01T00:00:00Z',oldUrl=picture(id)+'&v=old',newUrl=picture(id)+'&v=new';
 const identity={media_id:id,media_kind:'photo',scene_session_id:scene,panel_id:'5',panel_media_id:id,anchor_message_id:'t:2'};
 const grant={...identity,unlocked:true,photo_url:newUrl};
 const savedPrefix='mp.chat.'+encodeURIComponent('https://gateway.test:'+fixtureUserId);
 await context.addInitScript(prefix=>{
  sessionStorage.setItem(prefix+'.operations.chat1',JSON.stringify({pending:{status:'processing',action:'message'}}));
  sessionStorage.setItem(prefix+'.outbox.chat1',JSON.stringify([{id:'pending-client',text:'Unconfirmed private draft',createdAt:'2026-01-01T00:00:00Z',status:'accepted',operationId:'pending'}]));
 },savedPrefix);
 const messages=[{id:'t:2',text:'A renewable photo',role:'assistant',source:'web',scene_session_id:scene,turn_no:2,created_at:at},
  {id:'history-photo',media_kind:'photo',media_id:id,photo_url:oldUrl,text:'',role:'assistant',source:'web',scene_session_id:scene,turn_no:2,created_at:at}];
 let cursor=0,panelReads=0,galleryReads=0,seen=-1,finishPanel!:()=>void,finishGallery!:()=>void,finishEvents!:()=>void;
 const lateEvents=new Promise<void>(r=>{finishEvents=r;});
 const pendingPanel=new Promise<void>(r=>{finishPanel=r;}),pendingGallery=new Promise<void>(r=>{finishGallery=r;});
 const events:{type:string;data:object;created_at:string;cursor:string}[]=[];
 const add=(type:string,data:object)=>events.push({type,data,cursor:String(++cursor),created_at:at});
 await context.route('**/web/chats/chat1/messages*',r=>r.fulfill({json:{messages,next_before:null,event_cursor:'0',quick_replies:null}}));
 await context.route('**/web/chats/chat1/events*',async r=>{
  const after=Number(new URL(r.request().url()).searchParams.get('after'));seen=cursor;
  if(cursor===4)await lateEvents;
  await r.fulfill({json:{cursor:String(cursor),events:events.filter(e=>Number(e.cursor)>after),operations:[]}});
 });
 await context.route('**/web/chats/chat1/media',async r=>{
  if(++galleryReads===1)return r.fulfill({json:{media:[{...grant,photo_url:oldUrl}],video_deliveries:[]}});
  await pendingGallery;
  await r.fulfill(denial==='forbidden'?{status:403,json:{error:'forbidden'}}:
   {json:{media:[{...identity,unlocked:false,sku:'fixture',conditions:{price:null,price_required:10}}],video_deliveries:[]}});
 });
 await context.route('**/media/'+id+'/panel*',async r=>{
  panelReads++;await pendingPanel;await r.fulfill({json:{media_id:id,unlocked:true,photo_url:oldUrl,count:1,position:1,
   scene_session_id:scene,actions:{previous:false,next:false,more:false}}});
 });
 const wake=async()=>{await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await expect.poll(()=>seen).toBe(cursor);};
 const card=page.locator('article.chat-media').filter({hasText:'A renewable photo'});
 await page.goto('/#chats/chat1');await expect(card.locator('img')).toHaveAttribute('src',oldUrl);
 await expect.poll(()=>panelReads).toBe(1);
 try{
  add('media_unlocked',grant);await wake();await expect(card.locator('img')).toHaveAttribute('src',newUrl);
  finishPanel();await expect(card.getByLabel('Photo position')).toHaveText('1/1');
  await expect(card.locator('img')).toHaveAttribute('src',newUrl);
  await card.getByRole('button',{name:'Open photo'}).click();
  await expect(page.locator('.photo-lightbox-full')).toHaveAttribute('src',newUrl);
  add('video_delivered',{delivery_id:clip,requested_photo_uuid:id,scene_session_id:scene});await wake();
  await expect.poll(()=>galleryReads).toBe(2);
  add('media_unlocked',grant);await wake();
  await expect.poll(()=>page.evaluate(()=>Object.keys(sessionStorage).some(key=>key.endsWith('.cursor.chat1')&&sessionStorage.getItem(key)==='"3"'))).toBe(true);
  if(denial==='forbidden'){add('media_unlocked',grant);await wake();}
  finishGallery();
  await expect(page.locator('.photo-lightbox-full')).toHaveCount(0);
  await expect(page.locator('.chat-photo-panel img')).toHaveCount(0);
  if(denial==='locked')await expect(card.getByRole('button',{name:/View offer/})).toBeVisible();
  else{
   finishEvents();await expect(page.getByRole('log').getByText('Unconfirmed private draft')).toHaveCount(0);
   const saved=await page.evaluate(prefix=>({outbox:JSON.parse(sessionStorage.getItem(prefix+'.outbox.chat1')!),operations:JSON.parse(sessionStorage.getItem(prefix+'.operations.chat1')!),cursor:JSON.parse(sessionStorage.getItem(prefix+'.cursor.chat1')!)}),savedPrefix);
   expect(saved.outbox[0]).toMatchObject({id:'pending-client',operationId:'pending'});expect(saved.operations.pending.status).toBe('processing');expect(saved.cursor).toBe('3');
   await expect(page.locator('.chat-photo-panel img,.photo-lightbox-full')).toHaveCount(0);
  }
 }finally{finishPanel();finishGallery();finishEvents();}
});
