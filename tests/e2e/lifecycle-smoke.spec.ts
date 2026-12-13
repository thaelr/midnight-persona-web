import {expect,test} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {mockApp} from './fixtures';

test('repeated profile, sheet and chat navigation releases polling and DOM listeners',async({context,page,browserName})=>{
 test.skip(browserName!=='chromium','Heap and listener observations use Chromium CDP.');
 test.setTimeout(60000);
 const fixture=await mockApp(context,{chats:2});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(()=>{
  const active=new Set<number>(),install=window.setInterval.bind(window),remove=window.clearInterval.bind(window);
  window.setInterval=(...args:Parameters<typeof window.setInterval>)=>{const id=install(...args);active.add(id);return id;};
  window.clearInterval=(id?:number)=>{if(id!==undefined)active.delete(id);remove(id);};
  Object.defineProperty(window,'__liveTestIntervals',{get:()=>active.size});
 });
 const cdp=await context.newCDPSession(page);
 const active=new Set<object>(),failures:string[]=[];
 page.on('request',r=>{if(new URL(r.url()).hostname==='gateway.test')active.add(r);});
 page.on('requestfinished',r=>active.delete(r));page.on('requestfailed',r=>active.delete(r));
 page.on('pageerror',e=>failures.push(e.message));
 await page.goto('/#profile');
 const profile=page.getByRole('button',{name:/^Access & Credits/});
 const events=()=>Object.entries(fixture.counts).reduce((n,[key,count])=>n+(key.endsWith('/events')?count:0),0);
 const cooldown=()=>page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const listeners=async(scope:string)=>{
  const {result}=await cdp.send('Runtime.evaluate',{expression:scope,objectGroup:'mp-rc-probe'});
  const response=await cdp.send('DOMDebugger.getEventListeners',{objectId:result.objectId!});
  return response.listeners.filter(l=>['focus','online','visibilitychange','popstate','storage','hashchange'].includes(l.type)).map(l=>l.type).sort();
 };
 const rows=[];
 for(let cycle=0;cycle<7;cycle++){
  await profile.click();await expect(page.getByRole('dialog').first()).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Chats',exact:true}).click();await page.locator('.chat-list-item').first().click();
  await expect(page.getByRole('textbox')).toBeEditable();await cooldown();
  await page.getByRole('button',{name:'Close conversation'}).first().click();
  await page.getByRole('button',{name:'Profile',exact:true}).click();await expect(profile).toBeVisible();await cooldown();
  await expect.poll(()=>active.size).toBe(0);
  await cdp.send('HeapProfiler.collectGarbage');
  const counters=await cdp.send('Memory.getDOMCounters'),heap=await cdp.send('Runtime.getHeapUsage');
  const viewport=await page.evaluate(()=>({
   liveDom:document.querySelectorAll('*').length,intervals:Reflect.get(window,'__liveTestIntervals') as number,
   overlays:document.querySelectorAll('[role=dialog],dialog[open]').length,blocked:document.querySelector('.app')?.hasAttribute('inert')
  }));
  const windowListeners=await listeners('window'),documentListeners=await listeners('document');
  await cdp.send('Runtime.releaseObjectGroup',{objectGroup:'mp-rc-probe'});
  rows.push({cycle,...viewport,...counters,heap:heap.usedSize,windowListeners,documentListeners,events:events(),
   requests:Object.values(fixture.counts).reduce((n,count)=>n+count,0),pending:active.size});
 }
 const path=process.env.MP_WEB_LIFECYCLE_EVIDENCE;
 if(path)await writeFile(path,JSON.stringify({route:'profile → subscription sheet → chats → open and close chat → profile',rows,errors:failures},null,2));
 const settled=rows.slice(2);
 for(const row of settled){
  expect(row.windowListeners).toEqual(settled[0].windowListeners);expect(row.documentListeners).toEqual(settled[0].documentListeners);
  expect(row.intervals).toBe(settled[0].intervals);expect(row.liveDom).toBe(settled[0].liveDom);
  expect(row.overlays).toBe(0);expect(row.blocked).toBeFalsy();expect(row.pending).toBe(0);
 }
 for(let i=1;i<settled.length;i++)expect(settled[i].events-settled[i-1].events).toBeLessThanOrEqual(2);
 expect(failures).toEqual([]);
});
