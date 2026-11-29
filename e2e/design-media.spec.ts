import {expect,test,type BrowserContext} from '@playwright/test';
import {mockApp,product} from './fixtures';

const photos=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'];
const clip='20000000-0000-4000-8000-000000000001';
const picture=(id:string)=>'https://gateway.test/neutral.svg?photo='+id;
type Rights='none'|'chatpass'|'midnight'|'videopass'|'full'|'midnight-pass'|'gift'|'exhausted';
async function media(context:BrowserContext){
 await mockApp(context,{chats:1});
 let state:Rights='none',grants=0;
 const features=[['chat','scene_unlock','Scene access'],['one','video_unlock','One clip'],['pass','video_pass','Scene video access']];
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[
  ...features.filter(([,feature])=>feature!=='scene_unlock'||state==='none'||state==='gift'||state==='exhausted')
    .filter(([,feature])=>feature!=='video_pass'||['none','gift','chatpass','midnight'].includes(state))
    .map(([sku,feature_key,title])=>({...product,sku,kind:'feature',title,feature_key,subscription_action:undefined,show_in_panel:true,scene_session_id:'scene1',requires_chat:true})),
  {...product,title:'Base plan',show_in_panel:!['midnight','full','videopass','midnight-pass'].includes(state)},
  {...product,sku:'full',title:'Full plan',subscription_tier:'full',subscription_action:state==='midnight'?'upgrade':'new',show_in_panel:!['full','videopass','midnight-pass'].includes(state)}],providers:['test'],pricing_requires_chat:false}}));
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
  await panel.getByRole('button',{name:'Subscriptions'}).click();await expect(panel.getByRole('button',{name:/Base plan/})).toBeVisible();
  await panel.getByRole('button',{name:'Back',exact:true}).click();await expect(chat).toHaveAttribute('aria-expanded','true');
  await video.click();await expect(chat).toHaveAttribute('aria-expanded','false');const one=panel.getByRole('button',{name:/One clip/});
  await expect(one).toBeVisible();
  if(process.env.MP_DESIGN_EVIDENCE&&label!=='short'){
   await panel.evaluate(async el=>{await Promise.allSettled(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
   await page.screenshot({path:process.env.MP_DESIGN_EVIDENCE+'/media-'+label+'.png'});
  }
  await one.click();
  await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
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
   await trigger.press(key);const area=panel.locator('.panel-access>.panel-disclosure').first();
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
   await expect(panel.getByRole('button',{name:/Full plan/})).toBeVisible();if(state==='midnight')await expect(panel.getByRole('button',{name:/Base plan/})).toHaveCount(0);
   expect(fixture.grants()).toBe(initial);
  }else{
   await expect.poll(fixture.grants).toBe(initial+1);await expect(panel.getByRole('button',{name:/One clip|Subscriptions/})).toHaveCount(0);
  }
 }
});
