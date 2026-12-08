import {test,expect} from '@playwright/test';
import {fixture,session} from './auth-continuity-fixture';
import {userId} from './fixtures';
import ar from '../localization/ar/web.json' with {type:'json'};
import en from '../localization/en/web.json' with {type:'json'};
import ru from '../localization/ru/web.json' with {type:'json'};

const copy={ar,en,ru};
const address='long.confirmed.address.for.this.reader.at.the.mobile.viewport@example.test';
const otherId='00000000-0000-4000-8000-000000000099';
const confirmedAt='2026-01-01T00:00:00Z';

for(const locale of ['ru','en','ar'] as const){
 test(locale+' welcome keeps all available methods on one line or stacks all three when text needs more space',async({page,context})=>{
  await fixture(context,'none',{language:locale});
  await page.setViewportSize({width:320,height:700});await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir',locale==='ar'?'rtl':'ltr');
  const methods=page.locator('.welcome-methods button');
  const labels=[copy[locale].Google,copy[locale].Telegram,copy[locale].Email];
  await expect(methods).toHaveText(labels);
  const rects=()=>methods.evaluateAll(buttons=>buttons.map(b=>{
   const {x,y,width,height}=b.getBoundingClientRect();return {x,y,width,height};
  }));
  let [a,b,c]=await rects();
  expect(a.y).toEqual(b.y);expect(b.y).toEqual(c.y);
  expect(Math.round(locale==='ar'?a.x-b.x-b.width:b.x-a.x-a.width)).toBe(24);
  const typography=await methods.first().evaluate(el=>{
   const style=getComputedStyle(el);return [style.fontSize,style.fontWeight,style.whiteSpace];
  });
  expect(typography).toEqual(['12px','400','nowrap']);
  // Font enlargement makes even the short labels outgrow the narrow viewport.
  await page.addStyleTag({content:'.welcome-methods button{font-size:34px}'});
  await expect(page.locator('.welcome-methods')).toHaveAttribute('data-stacked','true');
  [a,b,c]=await rects();
  expect(Math.round(b.y-a.y-a.height)).toBe(12);expect(Math.round(c.y-b.y-b.height)).toBe(12);
  await methods.nth(2).focus();await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').locator('input[type=email]')).toBeFocused();
 });
 test(locale+' profile separates Telegram product linking from credentials and wraps the verified email',async({page,context})=>{
  const f=await fixture(context,'member',{language:locale,memberMethods:['google'],providerConflict:true});
  await context.route('**/auth/v1/user',r=>r.fulfill({json:{...session(['google'],userId,address).user}}));
  await context.route('**/web/me/telegram-link',r=>r.fulfill({json:{available:false,linked:true,telegram_user_id:'100200'}}));
  await page.setViewportSize({width:320,height:700});await page.goto('/#profile');
  const rows=page.locator('.settings-row'),email=rows.nth(0),tg=rows.nth(1);
  await expect(rows.locator('strong')).toHaveText([copy[locale].Email,copy[locale].Telegram]);
  await expect(tg.locator('small')).toHaveText(copy[locale]['Product account linked']);await expect(tg).toBeEnabled();
  await expect(email).toBeEnabled();await expect(email.locator('bdi')).toHaveText(address);
  const layout=await email.evaluate(button=>{
   const arrow=button.querySelector('.profile-open-arrow')!.getBoundingClientRect();
   const text=button.querySelector('small')!,label=text.getBoundingClientRect();
   const bdi=button.querySelector('bdi')!;
   return {wrap:label.height>parseFloat(getComputedStyle(text).lineHeight)*1.5,arrowWidth:arrow.width,
    fit:button.scrollWidth<=button.clientWidth,side:getComputedStyle(button).direction==='rtl'?arrow.right<=label.left:label.right<=arrow.left,
    addressDirection:getComputedStyle(bdi).direction};
  });
  expect(layout).toEqual({wrap:true,arrowWidth:32,fit:true,side:true,addressDirection:'ltr'});
  await email.click();
  const sheet=page.getByRole('dialog'),field=sheet.getByLabel(copy[locale]['New email'],{exact:true});
  await expect(sheet.getByRole('heading')).toHaveText(copy[locale]['Change email']);
  await expect(field).toBeFocused();await expect(field).toHaveAttribute('dir','ltr');
  await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);
  const botUrl='https://t.me/midnight_persona_bot';
  const bot=page.getByRole('link',{name:copy[locale].Telegram+' · '+copy[locale]['History, subscription and memories'],exact:true});
  await expect(bot).toHaveAttribute('href',botUrl);
  await expect(bot).toHaveAttribute('target','_blank');
  await expect(page.getByRole('button',{name:copy[locale]['Link Telegram'],exact:true})).toHaveCount(0);
  await context.route(botUrl,route=>route.fulfill({contentType:'text/html',body:'<title>Telegram fixture</title>'}));
  const profileUrl=page.url();
  const [popup]=await Promise.all([page.waitForEvent('popup'),bot.click()]);
  await expect(popup).toHaveURL(botUrl);
  await expect(popup).toHaveTitle('Telegram fixture');
  await popup.close();
  await expect(page).toHaveURL(profileUrl);
  await expect(tg).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(f.calls).toMatchObject({linked:0,oauth:0,exchange:0});
  await tg.click();await expect.poll(()=>f.calls.linked).toBe(1);
  await expect(page.getByRole('alert')).toContainText(copy[locale]['This sign-in method could not be confirmed for the current account.']);
 });
}

test('an unlinked account keeps a separate Telegram linking dialog',async({page,context})=>{
 const f=await fixture(context,'member',{memberMethods:['google']});
 await context.route('https://oauth.telegram.org/js/telegram-login.js*',route=>route.fulfill({
  contentType:'application/javascript',body:'window.Telegram={Login:{auth(){}}};'
 }));
 let challenges=0;
 await context.route('**/web/me/telegram-link',route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{available:true,linked:false,telegram_user_id:null}});
  challenges++;
  return route.fulfill({json:{challenge:'fixture-challenge',client_id:'100',expires_at:new Date(Date.now()+60_000).toISOString()}});
 });
 await page.goto('/#profile');
 await expect(page.getByRole('link',{name:'Telegram · History, subscription and memories',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Link Telegram',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Link Telegram'});
 await expect(dialog.getByRole('button',{name:'Confirm Telegram'})).toBeEnabled();
 expect(challenges).toBe(1);
 expect(f.calls).toMatchObject({linked:0,oauth:0,exchange:0});
});

for(const scenario of ['pending','other user'] as const){
 test('profile hides '+scenario+' email',async({page,context})=>{
  await fixture(context,'member',{memberMethods:['google']});
  await context.route('**/auth/v1/user',route=>route.fulfill({json:{
   ...session(['google'],userId,address).user,id:scenario==='other user'?otherId:userId,
   email_confirmed_at:scenario==='pending'?null:confirmedAt,new_email:'pending@example.test'
  }}));
  await page.goto('/#profile');
  const row=page.locator('[data-auth-method="email"]');
  await expect(row).toBeVisible();
  if(scenario==='pending')await expect(row).toContainText('Not linked');
  await expect(row).not.toContainText('@');
 });
}

test('Google profile changes email with two codes, resends to the current address and can sign in again',async({page,context})=>{
 const next='new@example.test';
 const f=await fixture(context,'member',{memberMethods:['google'],email:address});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.clock.install();
 await page.goto('/#profile');

 const row=page.locator('[data-auth-method="email"]'),dialog=page.getByRole('dialog');
 await expect(row).toContainText(address);await row.click();
 await expect(dialog.getByRole('heading')).toHaveText('Change email');
 await expect(dialog.getByRole('button',{name:'Continue with Google'})).toHaveCount(0);
 await dialog.getByLabel('New email').fill('occupied@example.test');
 await dialog.getByRole('button',{name:'Send code'}).click();
 await expect(dialog.getByRole('alert')).toHaveText('This email address is already in use.');
 expect(f.calls.logout).toBe(0);
 await dialog.getByLabel('New email').fill(next);
 await dialog.getByRole('button',{name:'Send code'}).click();

 const otp=dialog.getByLabel('One-time code'),confirm=dialog.getByRole('button',{name:'Confirm',exact:true});
 const submit=async(token:string)=>{await otp.fill(token);await confirm.click();};
 await expect(dialog.locator('.auth-recipient')).toHaveText(address);
 await submit('000000');await expect(dialog.getByRole('alert')).toContainText('invalid or expired');
 await submit('234567');
 await expect(dialog.getByRole('heading')).toHaveText('Confirm your new email');
 await expect(otp).toHaveValue('');await expect(otp).toBeFocused();
 await expect(dialog.locator('.auth-recipient')).toHaveText(next);
 expect(f.calls.refresh).toBe(0);

 const resend=dialog.getByRole('button',{name:'Request new codes'});
 await expect(resend).toBeDisabled();
 await page.clock.fastForward(61000);
 await resend.click();
 await expect(dialog.getByRole('heading')).toHaveText('Confirm your current email');
 await expect(otp).toBeFocused();
 await submit('234568');await expect(dialog.getByRole('heading')).toHaveText('Confirm your new email');
 await submit('123457');
 await expect(dialog).toHaveCount(0);
 await expect(row).toContainText(next);
 await expect(page.getByText('Email changed',{exact:true})).toBeVisible();
 expect(f.calls).toMatchObject({emailResend:1,logout:0,recipients:[address,address,address,next]});
 expect(f.calls.boot.at(-1)).toMatchObject({auth:userId,methods:['google','email']});

 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await expect.poll(()=>f.calls.logout).toBe(1);
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem('sb-mp-test-auth-token')===null)).toBe(true);
 await page.getByRole('button',{name:'Sign in with email'}).click();
 await dialog.getByLabel('Email',{exact:true}).fill(next);
 await dialog.getByRole('button',{name:'Send code'}).click();
 await otp.fill('123456');await dialog.getByRole('button',{name:'Confirm code'}).click();
 await expect(row).toContainText(next);
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await Promise.all([
  page.waitForURL(url=>!url.searchParams.has('auth_return')&&url.hash===''),
  page.getByRole('button',{name:'Continue with Google'}).click()
 ]);
 await expect.poll(()=>f.calls.oauth).toBe(1);
 await expect(page.getByRole('button',{name:'Sign in with email'})).toHaveCount(0);
 await page.goto('/#profile');await expect(row).toContainText(next);
 expect(f.calls.guest).toBe(0);
 expect(f.calls.boot.at(-1)).toMatchObject({auth:userId,methods:['google','email']});
});

test('registered user adds email with a single code and can close and reopen a pending request',async({page,context})=>{
 const next='added@example.test';
 const f=await fixture(context,'member');
 await page.goto('/#profile');
 const row=page.locator('[data-auth-method=email]'),dialog=page.getByRole('dialog');
 await expect(row).toContainText('Not linked');
 const send=async()=>{
  await row.click();await expect(dialog.getByRole('heading')).toHaveText('Add email');
  await dialog.getByLabel('Email',{exact:true}).fill(next);
  await dialog.getByRole('button',{name:'Send code'}).click();
  await expect(dialog.getByRole('heading')).toHaveText('Confirm your new email');
 };
 await send();
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
 await expect(row).toContainText('Not linked');
 await send();
 await dialog.getByLabel('One-time code').fill('123457');
 await dialog.getByRole('button',{name:'Confirm',exact:true}).click();
 await expect(dialog).toHaveCount(0);
 await expect(row).toContainText(next);
 await expect(page.getByText('Email added',{exact:true})).toBeVisible();
 expect(f.calls).toMatchObject({logout:0,recipients:[next],emailSignIn:0});
 expect(f.calls.boot.at(-1)).toMatchObject({auth:userId,methods:['telegram','email']});
});
