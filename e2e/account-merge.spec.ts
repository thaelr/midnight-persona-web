import {expect,test} from '@playwright/test';
import {chat,mockApp,profile} from './fixtures';
import {fixture,owner} from './auth-continuity-fixture';

const currentCode='c0102030', archiveCode='c0102031';
const merge={merge_id:'00000000-0000-4000-8000-000000000010',previous_user_id:'u0102030',selected_chat_id:currentCode};
const head='We found your two accounts and merged them into one';

test('a committed merge survives a lost bootstrap response and an acknowledgement with a lost response',async({context,page})=>{
  await mockApp(context,{session:true});
  let pending=true,attempts=0,acks=0;
  const webProfile=()=>({...profile,registered:true,auth_methods:['google','telegram'],pending_account_merge:pending?merge:null});
  await context.route('**/web/auth/bootstrap',route=>++attempts===1?route.abort():route.fulfill({json:webProfile()}));
  await context.route('**/web/me',route=>route.fulfill({json:webProfile()}));
  await context.route('**/web/me/account-merge/ack',route=>{
    expect(route.request().postDataJSON()).toEqual({merge_id:merge.merge_id});
    pending=false;acks++;return route.abort();
  });
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Restoring access'})).toBeVisible();
  await page.getByRole('button',{name:'Retry',exact:true}).first().click();
  const dialog=page.getByRole('dialog',{name:head});
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(new RegExp('#chats/'+currentCode+'$'));
  expect(acks).toBe(0);
  await dialog.getByRole('button',{name:'Got it'}).click();
  await expect.poll(()=>acks).toBe(1);
  await page.reload();
  await expect.poll(()=>attempts).toBeGreaterThan(2);
  await expect(dialog).toHaveCount(0);
});

test('a former duplicate dialog is absent from the list and its deep link cannot be opened',async({context,page})=>{
  await mockApp(context,{session:true});
  const active={...chat(2),chat_code:currentCode,character_i:1};
  const profileWithNotice={...profile,pending_account_merge:merge};
  await context.route('**/web/auth/bootstrap',route=>route.fulfill({json:profileWithNotice}));
  await context.route('**/web/me',route=>route.fulfill({json:profileWithNotice}));
  await context.route('**/web/me/account-merge/ack',route=>route.fulfill({json:{acknowledged:true}}));
  await context.route('**/web/chats',route=>route.fulfill({json:{chats:[active]}}));
  for(const suffix of ['messages*','media','events*','continuation'])
    await context.route('**/web/chats/'+archiveCode+'/'+suffix,route=>route.fulfill({status:404,json:{error:'chat_not_found'}}));
  await page.goto('/#chats/'+archiveCode);
  await page.getByRole('dialog',{name:head}).getByRole('button',{name:'Got it'}).click();
  await expect(page.getByText('Retained conversation')).toHaveCount(0);
  await expect(page.getByText('This conversation is read-only.')).toHaveCount(0);
  await expect(page.getByText('Archive')).toHaveCount(0);
  await expect(page.locator('.chat-photo-button')).toHaveCount(0);
  await page.goto('/#chats');
  await expect(page.locator('.chat-list-item')).toHaveCount(1);
});

for(const acknowledged of [false,true])test('a verified Telegram return handles a changed product owner '+(acknowledged?'after another tab dismissed its notice':'with a pending notice'),async({context,page})=>{
  const f=await fixture(context,'member',{memberMethods:['google']});
  await context.route('**/web/auth/bootstrap',async route=>{
    if(!f.calls.refresh)return route.fallback();
    return route.fulfill({json:{...profile,user_id:'u9999999',registered:true,auth_methods:['google','telegram'],
      pending_account_merge:acknowledged?null:{...merge,previous_user_id:owner,selected_chat_id:null}}});
  });
  await page.goto('/#profile');
  await page.locator('button.settings-row').filter({has:page.getByText('Telegram',{exact:true})}).click();
  if(acknowledged){
    await expect(page.getByRole('heading',{name:'Profile',exact:true})).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('This sign-in method could not be confirmed for the current account.')).toHaveCount(0);
    expect(f.calls.owned).toBe(0);
  }else await expect(page.getByRole('dialog',{name:head})).toBeVisible();
  expect(f.calls.exchange).toBe(1);
});

test('returning from the Telegram bot surfaces the confirmed account merge',async({context,page})=>{
  await mockApp(context,{session:true,authMethods:['google']});
  let linked=false;
  const current=()=>({...profile,registered:true,auth_methods:['google'],pending_account_merge:linked?merge:null});
  await context.route('**/web/auth/bootstrap',r=>r.fulfill({json:current()}));
  await context.route('**/web/me',r=>r.fulfill({json:current()}));
  await context.route('https://t.me/midnight_persona_bot',r=>{
    linked=true;
    return r.fulfill({contentType:'text/html',body:'<title>Telegram fixture</title>'});
  });
  await page.goto('/#profile');
  const opened=page.waitForEvent('popup');
  await page.getByRole('link',{name:'Telegram · History, subscription and memories',exact:true}).click();
  const bot=await opened;
  await expect(bot).toHaveTitle('Telegram fixture');
  await bot.close();
  await page.reload();
  await expect(page.getByRole('dialog',{name:head})).toBeVisible();
});
