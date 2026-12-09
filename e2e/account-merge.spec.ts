import {expect,test} from '@playwright/test';
import {chat,mockApp,profile,userId as authId} from './fixtures';
import {fixture,owner} from './auth-continuity-fixture';

const currentCode='c0102030', archiveCode='c0102031';
const merge={merge_id:'00000000-0000-4000-8000-000000000010',previous_user_id:'u0102030',selected_chat_id:currentCode};
const head='We found your two accounts and merged them into one';

const commerceEntry='/?entry=telegram#profile/access';
for(const entry of [
  {name:'ordinary Web',session:'member',methods:['google'],url:'/#profile/access',oauth:0,link:0},
  {name:'verified Telegram',session:'member',methods:['telegram'],url:commerceEntry,oauth:0,link:0},
  {name:'new Telegram session',session:'none',methods:[],url:commerceEntry,oauth:1,link:0},
  {name:'separate Web session',session:'member',methods:['google'],url:commerceEntry,oauth:0,link:1},
] as const)test('Access & Credits opens directly for '+entry.name,async({context,page})=>{
  const f=await fixture(context,entry.session,{memberMethods:[...entry.methods]});
  await page.goto(entry.url);
  await expect(page.getByRole('dialog',{name:'Access & Credits'})).toBeVisible();
  await expect(page).toHaveURL(/\/#profile\/access$/);
  expect(f.calls.oauth).toBe(entry.oauth);expect(f.calls.linked).toBe(entry.link);
  expect(f.calls.exchange).toBe(entry.oauth+entry.link);
  expect(f.calls.owned).toBe(0);expect(f.calls.guest).toBe(0);expect(f.calls.logout).toBe(0);
  expect(f.result.purchases).toBe(0);
  await page.reload();
  await expect(page.getByRole('dialog',{name:'Access & Credits'})).toBeVisible();
  expect(f.calls.exchange).toBe(entry.oauth+entry.link);
});

for(const destination of ['Access & Credits','character catalog'] as const)
for(const conflict of [true,'callback'] as const)test('an occupied Telegram identity uses the current Web session and preserves '+destination+' ('+conflict+')',async({context,page})=>{
  const f=await fixture(context,'member',{memberMethods:['google'],providerConflict:conflict});
  const catalog=destination==='character catalog';
  const challenge='s'.repeat(43),canonical='u9999999';
  const idToken='confirmed-local-fixture';
  await context.addInitScript(({challenge,idToken})=>{
    window.Telegram={Login:{auth:(options,callback)=>callback(options.nonce===challenge?{id_token:idToken}:{})}};
  },{challenge,idToken});
  let committed=false,completions=0,acks=0;
  const verifiedProfile=()=>({...profile,registered:true,auth_methods:['google'],user_id:committed?canonical:owner,
    pending_account_merge:committed&&!acks?{...merge,previous_user_id:owner}:null});
  for(const path of ['/web/auth/bootstrap','/web/me'])await context.route('**'+path,r=>r.fulfill({json:verifiedProfile()}));
  await context.route('**/web/me/telegram-link',r=>r.fulfill({json:r.request().method()==='POST'?
    {challenge,client_id:'100',expires_at:new Date(Date.now()+60_000).toISOString()}:
    {linked:committed,available:true,telegram_user_id:committed?'100':null}}));
  await context.route('**/web/me/telegram-link/complete',r=>{
    const authorization=r.request().headers().authorization;
    expect(authorization).toMatch(/^Bearer /);
    expect(JSON.parse(Buffer.from(authorization!.split('.')[1],'base64url').toString()).sub).toBe(authId);
    expect(r.request().postDataJSON()).toEqual({challenge,id_token:idToken});
    completions++;
    committed=true;
    if(conflict==='callback'&&completions===1)return r.abort();
    return r.fulfill({json:{linked:true,user_id:canonical}});
  });
  await context.route('**/web/me/account-merge/ack',r=>{acks++;return r.fulfill({json:{acknowledged:true}});});
  await page.goto(catalog?'/?entry=telegram#characters':commerceEntry);
  const proof=page.getByRole('button',{name:'Confirm Telegram',exact:true});
  await expect(proof).toBeVisible();
  expect(committed).toBe(false);
  await expect(page.getByRole('dialog',{name:'Access & Credits'})).toHaveCount(0);
  await proof.click();
  if(catalog)await expect(page).toHaveURL('/#characters');
  else{
    const sheet=page.getByRole('dialog',{name:'Access & Credits'});
    await expect(sheet).toBeVisible();await expect(page).toHaveURL(/\/#profile\/access$/);
    await page.keyboard.press('Escape');
  }
  expect(completions).toBe(conflict==='callback'?2:1);
  expect(f.calls.linked).toBe(1);expect(f.calls.oauth).toBe(0);expect(f.calls.logout).toBe(0);
  expect(f.calls.owned).toBe(0);expect(f.result.purchases).toBe(0);
  await expect(page.getByRole('dialog',{name:head})).toBeVisible();
  await expect(page).toHaveURL(catalog?'/#characters':'/#profile');
  await page.getByRole('button',{name:'Got it'}).click();
  await expect.poll(()=>acks).toBe(1);
  if(catalog){
    await expect(page.getByRole('heading',{name:'Who will it be tonight?'})).toBeVisible();
    await expect(page).toHaveURL('/#characters');
  }
});

test('the explicit gallery route keeps the catalog when a merge notice arrives',async({context,page})=>{
  await mockApp(context,{session:true});
  for(const path of ['/web/auth/bootstrap','/web/me'])await context.route('**'+path,r=>r.fulfill({json:{...profile,pending_account_merge:merge}}));
  await page.goto('/#characters');
  await expect(page.getByRole('dialog',{name:head})).toBeVisible();
  await expect(page).toHaveURL(/#characters$/);
});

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
