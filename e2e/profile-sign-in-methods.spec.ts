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
const owned={provider:'email',user_id:userId,identity_data:{email:address}};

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
  const f=await fixture(context,'member',{language:locale,memberMethods:['email','google'],providerConflict:true});
  await context.route('**/auth/v1/user',r=>r.fulfill({json:{...session(['email']).user,email:address,email_confirmed_at:confirmedAt,identities:[owned]}}));
  await context.route('**/web/me/telegram-link',r=>r.fulfill({json:{available:false,linked:true,telegram_user_id:'100200'}}));
  await page.setViewportSize({width:320,height:700});await page.goto('/#profile');
  const rows=page.locator('.settings-row'),tg=rows.nth(0),google=rows.nth(1),email=rows.nth(2);
  await expect(rows.locator('strong')).toHaveText([copy[locale].Telegram,copy[locale].Google,copy[locale].Email]);
  await expect(tg.locator('small')).toHaveText(copy[locale]['Product account linked']);await expect(tg).toBeEnabled();
  await expect(google).toBeDisabled();await expect(google.locator('small')).toHaveText(copy[locale]['Sign-in method confirmed']);
  await expect(email).toBeDisabled();await expect(email.locator('bdi')).toHaveText(address);
  const layout=await email.evaluate(button=>{
   const arrow=button.querySelector('.profile-open-arrow')!.getBoundingClientRect();
   const text=button.querySelector('small')!,label=text.getBoundingClientRect();
   const bdi=button.querySelector('bdi')!;
   return {wrap:label.height>parseFloat(getComputedStyle(text).lineHeight)*1.5,arrowWidth:arrow.width,
    fit:button.scrollWidth<=button.clientWidth,side:getComputedStyle(button).direction==='rtl'?arrow.right<=label.left:label.right<=arrow.left,
    addressDirection:getComputedStyle(bdi).direction};
  });
  expect(layout).toEqual({wrap:true,arrowWidth:32,fit:true,side:true,addressDirection:'ltr'});
  await page.locator('.profile-product-link').click();
  await expect(page.getByRole('dialog')).toContainText(copy[locale]['Telegram is linked.']);
  expect(f.calls.linked).toBe(0);await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await tg.click();await expect.poll(()=>f.calls.linked).toBe(1);
  await expect(page.getByRole('alert')).toContainText(copy[locale]['This sign-in method could not be confirmed for the current account.']);
 });
}

for(const scenario of ['pending','other user','foreign identity','different address','missing method'] as const){
 test('profile hides an email with '+scenario,async({page,context})=>{
  await fixture(context,'member',{memberMethods:scenario==='missing method'?['google']:['email']});
  let userReads=0;
  await context.route('**/auth/v1/user',route=>{
   userReads++;
   return route.fulfill({json:{...session(['email']).user,id:scenario==='other user'?otherId:userId,
    email:address,email_confirmed_at:scenario==='pending'?null:confirmedAt,new_email:'pending@example.test',
    identities:[{...owned,user_id:scenario==='foreign identity'?otherId:userId,
     identity_data:{email:scenario==='different address'?'previous@example.test':address}}]}});
  });
  await page.goto('/#profile');const row=page.locator('[data-auth-method="email"]');
  await expect(row).toBeVisible();await page.waitForLoadState('networkidle');
  expect(userReads).toBe(scenario==='missing method'?0:1);
  await expect(row.locator('small')).toHaveText(scenario==='missing method'?'Not linked':'Sign-in method confirmed');
  await expect(row).not.toContainText('@');
 });
}
