import {expect,test,type Locator} from '@playwright/test';
import {mockApp} from './fixtures';

const scene='scene1',chat='#chats/chat1';
const time=(id:number)=>new Date(Date.UTC(2026,0,1,0,0,id)).toISOString();
const message=(id:number,text=`History entry ${id}.`)=>({
 id:`row-${id}`,created_at:time(id),scene_session_id:scene,turn_no:id,text,role:'assistant',source:'web',
});
const metrics=(log:Locator)=>log.evaluate(el=>({
 top:el.scrollTop,gap:el.scrollHeight-el.scrollTop-el.clientHeight,height:el.clientHeight,
}));

test('dialogue follows media and composer resize, preserves reading, and opens a long reply at its start',async({context,page})=>{
 await mockApp(context,{chats:1});
 await page.setViewportSize({width:390,height:900});
 await page.emulateMedia({reducedMotion:'reduce'});
 const rows=Array.from({length:24},(_,i)=>message(i+1));
 let currentScene=scene,snapshot:object[]=rows;
 let cursor=1;
 const events:{cursor:string;created_at:string;type:string;data:object}[]=[];
 const emit=async(type:string,data:object)=>{
  events.push({cursor:String(++cursor),created_at:time(cursor),type,data});
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 };
 let imageRequested!:()=>void,releaseImage!:()=>void;
 const requested=new Promise<void>(resolve=>{imageRequested=resolve;});
 const released=new Promise<void>(resolve=>{releaseImage=resolve;});
 await context.route('**/web/chats/chat1/messages?*',route=>route.fulfill({json:{
  scene_session_id:currentScene,messages:snapshot,next_before:null,event_cursor:String(cursor),quick_replies:null,
 }}));
 await context.route('**/web/chats/chat1/events?*',route=>{
  const after=Number(new URL(route.request().url()).searchParams.get('after'));
  return route.fulfill({json:{events:events.filter(event=>Number(event.cursor)>after),cursor:String(cursor),operations:[]}});
 });
 await context.route('**/delayed-chat-photo.svg',async route=>{
  imageRequested();await released;
  await route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="140"/>'});
 });
 const log=page.getByRole('log',{name:'Message history'});
 const down=page.getByRole('button',{name:'Back to latest messages'});
 const assertAtEnd=()=>expect.poll(async()=>Math.abs((await metrics(log)).gap)).toBeLessThan(2);
 await page.goto('/'+chat);
 await expect(log.getByText('History entry 24.')).toBeVisible();
 await assertAtEnd();

 await emit('message',message(25,'An incoming short reply.'));
 await expect(log.getByText('An incoming short reply.')).toBeVisible();
 await assertAtEnd();
 await emit('message',{...message(26,''),media_kind:'photo',media_id:'10000000-0000-4000-8000-000000000078',
  photo_url:'https://gateway.test/delayed-chat-photo.svg'});
 try{await requested;}finally{releaseImage();}
 await expect.poll(()=>log.locator('img').last().evaluate((img:HTMLImageElement)=>img.naturalHeight)).toBe(140);
 await assertAtEnd();
 await page.getByRole('textbox').fill('a draft that wraps onto a few lines '.repeat(12));
 // Keep the square photo shorter than the resized history viewport.
 await page.setViewportSize({width:390,height:810});
 await assertAtEnd();

 await log.hover();await page.mouse.wheel(0,-550);
 await expect(down).toBeVisible();
 const readingTop=(await metrics(log)).top;
 await emit('message',message(27,'This incoming reply must stay below the viewport.'));
 await expect(log.getByText('This incoming reply must stay below the viewport.')).toBeAttached();
 await expect.poll(async()=>Math.abs((await metrics(log)).top-readingTop)).toBeLessThan(3);
 snapshot=[...rows,...events.filter(event=>event.type==='message').map(event=>event.data)];
 await page.evaluate(()=>{location.hash='profile';});
 await expect(log).toHaveCount(0);
 await page.evaluate(hash=>{location.hash=hash;},chat);
 await expect(log.getByText('This incoming reply must stay below the viewport.')).toBeAttached();
 await expect.poll(async()=>Math.abs((await metrics(log)).top-readingTop)).toBeLessThan(3);
 const arrowBefore=await down.boundingBox();
 await emit('quick_replies',{scene_session_id:scene,turn_no:27,options:['Quick response']});
 await expect(page.getByRole('button',{name:'Quick response'})).toBeVisible();
 await expect.poll(async()=>((await down.boundingBox())?.y??Infinity)).toBeLessThan(arrowBefore!.y);
 await down.click();
 await assertAtEnd();
 await expect(down).toHaveCount(0);

 const long='Long incoming reply with several lines of narration. '.repeat(38).trim();
 await emit('message',message(28,long));
 const turn=log.locator('.chat-turn').filter({hasText:long});
 await expect(turn).toBeAttached();
 await expect.poll(async()=>{
  const [visible,reply]=await Promise.all([log.boundingBox(),turn.boundingBox()]);
  return {start:Math.round(reply!.y-visible!.y),taller:reply!.height>visible!.height};
 }).toEqual({start:0,taller:true});
 await expect(down).toBeVisible();

 currentScene='scene-after-fast-skip';
 const beginning='A new scene starts at this line. '.repeat(40).trim();
 snapshot=[
  {...message(1,beginning),id:'new-opening',scene_session_id:currentScene,opening_part:'exposition'},
  {...message(2,'Welcome to the new scene.'),id:'new-greeting',scene_session_id:currentScene,opening_part:'greeting'},
 ];
 await emit('scene',{scene_session_id:currentScene,scene_mode:'fast',character_i:1,turn_no:0,scene_turn_no:0});
 await expect(log.getByText(beginning,{exact:true})).toBeAttached();
 await expect.poll(async()=>(await metrics(log)).top).toBeLessThan(35);
 await expect(down).toBeVisible();
 await emit('quick_replies',{scene_session_id:currentScene,turn_no:1,options:['Continue the scene']});
 await page.getByRole('button',{name:'Continue the scene'}).click();
 await expect(log.getByText('Continue the scene',{exact:true})).toBeVisible();
 await assertAtEnd();
 await expect(page.getByRole('textbox')).toHaveValue('');
});

test('prepending preserves the visible passage and the return arrow can rebase an old window',async({context,page})=>{
 await mockApp(context,{chats:1});
 await page.emulateMedia({reducedMotion:'reduce'});
 const rows=Array.from({length:1000},(_,i)=>message(i+21));
 const earlier=Array.from({length:20},(_,i)=>message(i+1));
 let latestReads=0;
 await context.route('**/web/chats/chat1/messages?*',route=>{
  const before=new URL(route.request().url()).searchParams.get('before');
  if(!before&&latestReads===1){latestReads++;return route.fulfill({status:503,json:{error:'unavailable'}});}
  const batch=before?earlier:++latestReads===1?rows:rows.slice(-50).concat(message(1021,'Latest snapshot.'));
  return route.fulfill({json:{scene_session_id:scene,messages:batch,
   next_before:before?null:latestReads===1?'previous':null,event_cursor:'1',quick_replies:null}});
 });
 await page.goto('/'+chat);
 const log=page.getByRole('log',{name:'Message history'});
 const early=log.getByRole('button',{name:'Earlier messages ↑'});
 await expect(log.getByText('History entry 1020.',{exact:true})).toBeAttached();
 await log.hover();await page.mouse.wheel(0,-120000);
 await expect(early).toBeInViewport();
 const passage=log.getByText('History entry 21.',{exact:true});
 const before=await passage.boundingBox();
 await early.click();
 await expect(log.getByText('History entry 1.',{exact:true})).toBeAttached();
 await expect.poll(async()=>Math.abs((await passage.boundingBox())!.y-before!.y)).toBeLessThan(3);
 const down=page.getByRole('button',{name:'Back to latest messages'});
 const readingPosition=(await metrics(log)).top;
 await down.click();
 await expect(page.getByRole('status').filter({hasText:'Could not load this conversation. Try again.'})).toBeVisible();
 await expect(down).toBeEnabled();
 await expect.poll(async()=>Math.abs((await metrics(log)).top-readingPosition)).toBeLessThan(3);
 await down.click();
 await expect(log.getByText('Latest snapshot.')).toBeVisible();
 await expect.poll(async()=>Math.abs((await metrics(log)).gap)).toBeLessThan(2);
 await expect(down).toHaveCount(0);
});
