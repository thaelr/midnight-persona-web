import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {mockApp} from './fixtures';

test('gift then VideoPass on the same panel: replay across tabs, both clips play after reload and URL expiry',async({context,page})=>{
 test.setTimeout(45_000);
 await mockApp(context,{chats:1});
 const photo='10000000-0000-4000-8000-000000000001',source='10000000-0000-4000-8000-000000000002';
 const clips=['20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002'];
 const ids=['30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002'];
 const image=(id:string)=>'http://127.0.0.1:5177/neutral.svg?photo='+id;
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
  const i=Number(new URL(r.request().url()).pathname.split('/').at(-1));return r.fulfill({contentType:'video/webm',body:readFileSync(resolve('e2e/fixtures',i?'green.webm':'blue.webm'))});
 });
 const card=(p:Page)=>p.locator('.chat-photo-panel'),animate=(p:Page)=>card(p).getByRole('button',{name:/Animate photo/});
 const playable=async(p:Page,i:number)=>{const video=p.locator('video[src*="/clips/'+i+'?"]');await expect(video).toHaveCount(1);await expect.poll(()=>video.evaluate(v=>(v as HTMLVideoElement).readyState)).toBeGreaterThanOrEqual(2);return video;};
 const other=await context.newPage();
 await Promise.all([page.goto('/#chats/chat1'),other.goto('/#chats/chat1')]);
 await expect(animate(page)).toBeEnabled();await expect(animate(other)).toBeEnabled();
 await animate(page).click();await animate(other).click();
 await playable(page,0);await playable(other,0);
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
 expired=false;await first.evaluate(v=>(v as HTMLVideoElement).play());
 await expect(first).not.toHaveAttribute('src',old!);
 await prev.click();await expect(card(page).locator('[data-photo-id="'+photo+'"]')).toBeVisible();
 await expect(animate(page)).toHaveCount(0);await next.click();await playable(page,0);
 expect(ledger.map(row=>row.delivered)).toEqual([true,true]);expect(gift).toBe(0);expect(checkouts).toBe(0);expect(receipts).toBeGreaterThan(2);
 omitPanel=true;await page.reload();await playable(page,0);await playable(page,1);
 expect(posts).toHaveLength(3);
});
