import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {chat,mockApp,webOrigin} from './fixtures';

test('a receipt returning after a scene reset cannot select a clip or restore its pending status',async({context,page})=>{
 await mockApp(context,{chats:1});
 const photo='10000000-0000-4000-8000-000000000011',clip='20000000-0000-4000-8000-000000000011';
 const nextPhoto='10000000-0000-4000-8000-000000000012';
 const url='/neutral.svg',id='30000000-0000-4000-8000-000000000011';
 const delivery={delivery_id:id,video_id:clip,panel_id:'17',scene_session_id:'scene1',requested_photo_uuid:photo,
  same_photo:false,status:'queued',ready_at:new Date(Date.now()+60_000).toISOString(),source_photo_reveal_at:new Date().toISOString(),
  access_path:'/web/commerce/video-deliveries/'+id};
 let scene='scene1',reads=0;
 let release!:()=>void,returned!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 const responseReleased=new Promise<void>(resolve=>{returned=resolve;});
 await context.route('**/web/chats',r=>r.fulfill({json:{chats:[{...chat(1),scene_session_id:scene}]}}));
 await context.route('**/web/chats/chat1/messages?*',r=>r.fulfill({json:{
  scene_session_id:scene,messages:[],next_before:null,event_cursor:scene==='scene1'?'1':'2',quick_replies:null}}));
 await context.route('**/web/chats/chat1/events?*',r=>{
  const after=new URL(r.request().url()).searchParams.get('after');
  const changed=scene!=='scene1';
  const events=changed&&after!=='2'?[{type:'scene',cursor:'2',created_at:new Date().toISOString(),
   data:{scene_session_id:scene,scene_mode:'fast',character_i:1,turn_no:1,scene_turn_no:0}}]:[];
  return r.fulfill({json:{events,cursor:changed?'2':'1',operations:[]}});
 });
 await context.route('**/web/chats/chat1/media',r=>r.fulfill({json:{
  media:[{media_id:scene==='scene1'?photo:nextPhoto,unlocked:true,media_kind:'photo',photo_url:webOrigin+url,
   panel_media_id:scene==='scene1'?photo:nextPhoto,panel_id:scene==='scene1'?'17':'18',scene_session_id:scene,
   created_at:'2026-01-01T00:00:00Z'}],video_deliveries:scene==='scene1'?[delivery]:[]}}));
 await context.route('**/web/chats/chat1/media/*/panel*',r=>r.fulfill({json:{media_id:scene==='scene1'?photo:nextPhoto,photo_url:webOrigin+url,
  unlocked:true,scene_session_id:scene,position:1,count:1,actions:{previous:false,next:false,more:false}}}));
 await context.route('**/web/commerce/video-deliveries/*',async r=>{
  reads++;await held;await r.fulfill({json:{...delivery,status:'delivered',video_url:'https://gateway.test/old.mp4'}}).catch(()=>{});
  returned();
 });
 await context.route('**/web/chats/chat1/reset',r=>{
  scene='next-scene';
  return r.fulfill({json:{operation_id:id,event_id:id,action:'reset',chat_code:'chat1',status:'completed'}});
 });
 await page.goto('/#chats/chat1');
 await expect.poll(()=>reads).toBe(1);
 await expect(page.getByText('Preparing a photo for animation',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Open actions menu'}).click();
 await page.getByRole('button',{name:'New scene',exact:true}).click();
 await page.getByRole('dialog',{name:'A new scene'}).getByRole('button',{name:'Turn up the heat',exact:true}).click();
 await expect.poll(()=>scene).toBe('next-scene');
 await expect(page.getByRole('dialog',{name:'A new scene'})).toHaveCount(0);
 await expect(page.getByText('Preparing a photo for animation',{exact:true})).toHaveCount(0);
 release();await responseReleased;
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const card=page.locator('.chat-photo-panel');await expect(card.locator('[data-photo-id="'+nextPhoto+'"]')).toBeVisible();
 await expect(page.getByText('Preparing a photo for animation',{exact:true})).toHaveCount(0);
 await expect(card.locator('video')).toHaveCount(0);expect(reads).toBe(1);
});

test('gift then VideoPass on the same panel: replay across tabs, both clips play after reload and URL expiry',async({context,page})=>{
 test.setTimeout(45_000);
 await mockApp(context,{chats:1,photoSize:240});
 const videoViews:Array<{view_id:string;kind:string;content_id:string}>=[];
 await context.route('**/web/chats/*/content-views',route=>{
  videoViews.push(route.request().postDataJSON());return route.fulfill({json:{recorded:true}});
 });
 const photo='10000000-0000-4000-8000-000000000001',source='10000000-0000-4000-8000-000000000002';
 const clips=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
 const ids=['30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002'];
 const image=(id:string)=>webOrigin+'/neutral.svg?photo='+id;
 const ledger:Array<{index:number;key:string;start:number;delivered:boolean}>=[];
 const posts:Array<{client_message_id:string;video_id:string}>=[];
 const signs=[0,0];let gift=1,pass=false,receipts=0,checkouts=0,expired=false,omitPanel=false;
 const expiredUrls=new Set<string>();
 function dto(row:typeof ledger[number]){
  const i=row.index,now=Date.now(),reveal=i?row.start+400:row.start;
  return {delivery_id:ids[i],video_id:clips[i],status:row.delivered?'delivered':'queued',ready_at:new Date(row.start+(i?5400:450)).toISOString(),
   created_at:new Date(row.start).toISOString(),access_path:'/web/commerce/video-deliveries/'+ids[i],panel_id:'87',scene_session_id:'scene1',
   requested_photo_uuid:photo,same_photo:i===0,source_photo_uuid:now>=reveal?(i?source:photo):null,
   source_photo_url:now>=reveal?image(i?source:photo):null,source_photo_reveal_at:new Date(reveal).toISOString()};
 }
 await context.route('**/web/chats/chat1/media',r=>r.fulfill({json:{media:omitPanel?[]:[{media_id:photo,unlocked:true,media_kind:'photo',photo_url:image(photo),panel_media_id:photo,panel_id:'87',scene_session_id:'scene1',created_at:'2026-01-01T00:00:00Z'}],video_deliveries:ledger.map(dto)}}));
 await context.route('**/web/chats/chat1/media/*/panel*',r=>r.fulfill({json:{media_id:photo,photo_url:image(photo),unlocked:true,count:1,position:1,scene_session_id:'scene1',actions:{previous:false,next:false,more:false}}}));
 await context.route('**/web/chats/chat1/media/*/video',async r=>{
  const i=ledger.length,available=i<clips.length&&ledger.every(row=>row.delivered);
  if(r.request().method()==='GET')return r.fulfill({json:{media_id:photo,animation_available:available,video_id:available?clips[i]:null,
    direct_available:available&&(gift>0||pass),gift_available:gift>0,full_active:false,video_pass_active:pass,panel_delivered:i>0,scene_session_id:'scene1'}});
  const body=r.request().postDataJSON();posts.push(body);const saved=ledger.find(row=>row.key===body.client_message_id);
  if(saved)return r.fulfill({status:202,json:dto(saved)});
  if(!available||body.video_id!==clips[i])return r.fulfill({status:409,json:{error:'stale_video_offer'}});
  if(!pass&&gift<=0)return r.fulfill({status:402,json:{error:'payment_required'}});
  if(gift){gift--;pass=true;} // The scene's VideoPass gift also authorizes its next available clip.
  const row={index:i,key:body.client_message_id,start:Date.now(),delivered:false};ledger.push(row);
  if(i===0)return r.abort('connectionreset'); // Server accepted; this tab lost its acknowledgement.
  return r.fulfill({status:202,json:dto(row)});
 });
 await context.route('**/web/commerce/purchases**',r=>{checkouts++;return r.fulfill({status:500,json:{error:'unexpected_checkout'}});});
 await context.route('**/web/commerce/video-deliveries/*',r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!,i=ids.indexOf(id),row=ledger[i];receipts++;
  if(!row)return r.fulfill({status:404,json:{error:'video_delivery_not_found'}});
  if(Date.now()>=Date.parse(dto(row).ready_at))row.delivered=true;
  const immediatelyExpired=expired&&row.delivered&&i===0;
  const url=row.delivered?'https://gateway.test/clips/'+i+'?signature='+ (++signs[i]):null;
  if(url&&immediatelyExpired)expiredUrls.add(url);
  return r.fulfill({json:{...dto(row),...(url?{video_url:url,expires_at:new Date(Date.now()+(immediatelyExpired?-1000:120_000)).toISOString()}:{})}});
 });
 await context.route('**/clips/*',r=>{
  const i=Number(new URL(r.request().url()).pathname.split('/').at(-1));return r.fulfill({contentType:'video/webm',body:readFileSync(resolve('tests/e2e/fixtures',i?'green.webm':'blue.webm'))});
 });
 const card=(p:Page)=>p.locator('.chat-photo-panel'),animate=(p:Page)=>card(p).getByRole('button',{name:/Animate photo/});
 const playable=async(p:Page,i:number)=>{const video=p.locator('video[src*="/clips/'+i+'?"]');await expect(video).toHaveCount(1);await expect.poll(()=>video.evaluate(v=>(v as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);return video;};
 const other=await context.newPage();
 await Promise.all([page.goto('/#chats/chat1'),other.goto('/#chats/chat1')]);
 await expect(animate(page)).toBeEnabled();await expect(animate(other)).toBeEnabled();
 await animate(page).click();await animate(other).click();
 await playable(page,0);await playable(other,0);
 await expect(page.getByText('Could not request the video. Retrying uses the same delivery.',{exact:true})).toBeVisible();
 const notice=page.locator('.chat-notification-anchor .notification-dialog');
 await expect(notice).toHaveText('Could not request the video. Retrying uses the same delivery.');
 await expect(notice.getByRole('button')).toHaveCount(0);
 await expect(notice).toHaveCount(0,{timeout:7500});
 expect(posts).toHaveLength(2);expect(posts[0]).toEqual(posts[1]);expect(ledger.length).toBe(1);
 await other.close();
 const prev=card(page).getByRole('button',{name:'Previous item'}),next=card(page).getByRole('button',{name:'Next item'});
 await prev.click();await animate(page).click();
 await expect(card(page).locator('[data-photo-id="'+source+'"]')).toBeVisible();
 await playable(page,1);expect(posts.at(-1)?.video_id).toBe(clips[1]);expect(posts.at(-1)?.client_message_id).not.toBe(posts[0].client_message_id);
 await page.reload();await playable(page,1);
 await expect(card(page).getByLabel('Photo position')).toHaveText('4/4');await prev.click();
 await expect(card(page).locator('[data-photo-id="'+source+'"]')).toBeVisible();
 expired=true;await prev.click();
 const first=await playable(page,0),old=await first.getAttribute('src');
 expect(expiredUrls.has(old!)).toBe(true);
 expect(videoViews).toHaveLength(0);
 expired=false;await first.evaluate(v=>(v as HTMLVideoElement).play());
 await expect(first).not.toHaveAttribute('src',old!);
 await expect.poll(()=>videoViews.length).toBe(1);
 expect(videoViews[0]).toMatchObject({kind:'video',content_id:ids[0]});
 await prev.click();await expect(card(page).locator('[data-photo-id="'+photo+'"]')).toBeVisible();
 await expect(animate(page)).toHaveCount(0);await next.click();await playable(page,0);
 expect(ledger.map(row=>row.delivered)).toEqual([true,true]);expect(gift).toBe(0);expect(checkouts).toBe(0);expect(receipts).toBeGreaterThan(2);
 omitPanel=true;await page.reload();await playable(page,0);await playable(page,1);
 expect(posts).toHaveLength(3);
});
