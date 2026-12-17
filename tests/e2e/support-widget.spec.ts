import {expect,test,type Page} from '@playwright/test';
import {mockApp,userId} from './fixtures';

const origin='https://support.midnightpersona.app';
const button=(page:Page)=>page.getByRole('button',{name:'Open support chat',exact:true});

// The support service owns the session and the language picker. The host can
// only report visibility and a locale hint; it cannot read the conversation.
async function stubSupport(page:Page){
 const loads:string[]=[];
 await page.route(origin+'/**',route=>{
  loads.push(route.request().url());
  expect(route.request().headers().referer).toBeUndefined();
  return route.fulfill({contentType:'text/html; charset=utf-8',body:`
   <button lang="ru">Русский</button><textarea hidden></textarea>
   <script>
    const choice=document.querySelector('button'),draft=document.querySelector('textarea');
    addEventListener('message',e=>{
     if(e.source!==parent||e.data.type!=='mp-support:visibility')return;
     document.body.dataset.active=String(e.data.active);
     parent.postMessage({type:'mp-support:ready'},e.origin);
     choice.onclick=()=>{
      choice.hidden=true;draft.hidden=false;
      parent.postMessage({type:'mp-support:language',lang:'ru'},e.origin);
     };
     onkeydown=key=>{if(key.key==='Escape')parent.postMessage({type:'mp-support:escape'},e.origin)};
    });
   </script>`});
 });
 return loads;
}

test('support is lazy and keeps one private frame across language, expansion, Back and reopening',async({page,context})=>{
 await mockApp(context,{supportWidgetOrigin:origin});
 const loads=await stubSupport(page);
 await page.goto('/?source=test#profile');
 await expect(button(page)).toBeVisible();
 expect(loads).toEqual([]);
 await button(page).click();
 const dialog=page.getByRole('dialog');
 const frame=dialog.frameLocator('iframe');
 const draft=frame.getByRole('textbox');
 await expect(draft).toHaveCount(0);
 await frame.getByRole('button',{name:'Русский'}).click();
 await draft.fill('Черновик');
 await page.getByRole('button',{name:'Развернуть чат'}).click();
 await expect(page).toHaveURL(/source=test&support=chat#profile$/);
 expect(await dialog.evaluate(d=>d.clientWidth===innerWidth)).toBe(true);
 await page.goBack();
 await expect(page).toHaveURL(/source=test#profile$/);
 await expect(draft).toHaveValue('Черновик');
 await page.goForward();
 await expect(page.getByRole('button',{name:'Свернуть чат'})).toBeVisible();
 await page.goBack();
 await expect(page.getByRole('button',{name:'Развернуть чат'})).toBeVisible();
 await draft.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(button(page)).toBeFocused();
 await expect(page.frameLocator('iframe').locator('body')).toHaveAttribute('data-active','false');
 await button(page).click();
 await expect(draft).toHaveValue('Черновик');
 await page.getByRole('button',{name:'Закрыть чат'}).click();
 await expect(dialog).toHaveCount(0);
 expect(loads).toEqual([origin+'/support/widget/?embed=1&lang=en']);
});

test('mobile profile hands focus and Back to the chat after closing the contact sheet',async({context,page})=>{
 await page.setViewportSize({width:320,height:568});
 await page.emulateMedia({reducedMotion:'reduce'});
 await mockApp(context,{supportWidgetOrigin:origin});
 await stubSupport(page);
 await page.goto('/#profile');
 const nav=page.getByRole('navigation',{name:'Main navigation'});
 await expect(nav).toBeVisible();
 const launchBox=await button(page).boundingBox(),navBox=await nav.boundingBox();
 expect(launchBox!.y+launchBox!.height).toBeLessThan(navBox!.y);
 await page.getByRole('button',{name:'Support',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Open support chat'}).click();
 const panel=page.getByRole('dialog',{name:'Support',exact:true});
 await expect(panel.frameLocator('iframe').getByRole('button')).toBeVisible();
 expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.getByRole('button',{name:'Expand chat'}).click();
 await page.getByRole('button',{name:'Collapse chat'}).click();
 await expect(page).toHaveURL(/\/#profile$/);
 await page.goBack();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(page).toHaveURL(/\/#profile$/);
 await button(page).click();
 const title=await panel.getByRole('heading').boundingBox();
 await page.mouse.move(title!.x+12,title!.y+12);
 await page.mouse.down();
 await page.mouse.move(title!.x+12,title!.y+165,{steps:10});
 await page.mouse.up();
 await expect(panel).toHaveCount(0);
});

test('an untrusted origin leaves the existing contact sheet available',async({context,page})=>{
 await mockApp(context,{supportWidgetOrigin:origin+'.example.org'});
 await page.goto('/#profile');
 await page.getByRole('button',{name:'Support',exact:true}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await expect(button(page)).toHaveCount(0);
 await expect(page.locator('iframe')).toHaveCount(0);
});

test('opening the full chat by URL preserves the guest route and uses the site language only as a hint',async({page,context})=>{
 await mockApp(context,{session:false,language:'ru',supportWidgetOrigin:origin});
 const loads=await stubSupport(page);
 await page.goto('/ru/?preview=1&support=chat#profile');
 const panel=page.getByRole('dialog');
 await expect(panel.frameLocator('iframe').getByRole('button',{name:'Русский'})).toBeVisible();
 await expect(panel.getByRole('button',{name:'Свернуть чат'})).toBeVisible();
 expect(loads).toEqual([origin+'/support/widget/?embed=1&lang=ru']);
 const count=await page.evaluate(()=>history.length);
 await page.reload();
 await expect(panel.getByRole('button',{name:'Свернуть чат'})).toBeVisible();
 expect(await page.evaluate(()=>history.length)).toBe(count);
 await page.getByRole('button',{name:'Закрыть чат'}).click();
 await expect(page).toHaveURL(/\/ru\/\?preview=1#profile$/);
 expect(await page.evaluate(()=>history.state?.mpOverlayPath??[])).toEqual([]);
 await page.getByRole('button',{name:'Поддержка',exact:true}).click();
 await panel.getByRole('button',{name:'Открыть чат с поддержкой'}).click();
 await expect(panel.frameLocator('iframe').getByRole('button')).toBeVisible();
 expect(loads).toHaveLength(2);
});

test('signing out isolates the old draft and scopes storage without sending an account ID',async({context,page})=>{
 await mockApp(context,{supportWidgetOrigin:origin});
 const loads=await stubSupport(page);
 await page.goto('/#profile');
 await page.getByRole('button',{name:'Sign out'}).waitFor();
 await button(page).click();
 const frame=page.frameLocator('iframe');
 await frame.getByRole('button').click();
 await frame.getByRole('textbox').fill('Private');
 const signedIn=await page.locator('iframe').getAttribute('src');
 expect(signedIn).not.toContain(userId);
 await page.getByRole('button',{name:'Закрыть чат'}).click();
 await page.getByRole('button',{name:'Sign out'}).click();
 await expect(page.getByRole('button',{name:'Sign out'})).toHaveCount(0);
 await button(page).click();
 await expect(frame.getByRole('button')).toBeVisible();
 const guest=await page.locator('iframe').getAttribute('src');
 expect(new URL(guest!).hash).not.toBe(new URL(signedIn!).hash);
 expect(loads.every(url=>!url.includes('#')&&!url.includes(userId))).toBe(true);
});

test('on a narrow screen the launcher clears the composer as the draft grows',async({page,context})=>{
 await mockApp(context,{supportWidgetOrigin:origin});
 await page.setViewportSize({width:390,height:780});
 await page.goto('/#chats/chat1');
 const composer=page.getByRole('textbox',{name:'Your message'});
 await composer.fill('one\ntwo\nthree\nfour');
 const launchBox=await button(page).boundingBox(),field=await composer.boundingBox();
 expect(launchBox!.y+launchBox!.height<=field!.y||launchBox!.x>=field!.x+field!.width).toBe(true);
 await button(page).click();
 await page.keyboard.press('Escape');
 await expect(composer).toHaveValue('one\ntwo\nthree\nfour');
});

test('a blocked frame can be retried and another window cannot impersonate support',async({page,context})=>{
 await mockApp(context,{supportWidgetOrigin:origin});
 await page.route(origin+'/**',route=>route.abort());
 await page.goto('/#profile');
 await page.clock.install();
 await button(page).click();
 await expect(page.locator('iframe')).toHaveCount(1);
 await page.evaluate(origin=>{
  const data={type:'mp-support:ready'};
  dispatchEvent(new MessageEvent('message',{data,origin,source:window}));
  dispatchEvent(new MessageEvent('message',{data,origin:'https://example.invalid',source:document.querySelector('iframe')!.contentWindow}));
 },origin);
 await page.clock.fastForward(11000);
 const retry=page.getByRole('button',{name:'Retry'});
 await expect(retry).toBeVisible();
 await stubSupport(page);
 await retry.click();
 await expect(page.frameLocator('iframe').getByRole('button')).toBeVisible();
});
