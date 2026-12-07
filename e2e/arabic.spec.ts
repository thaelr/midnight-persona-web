import {test,expect} from '@playwright/test';
import {mockApp,profile} from './fixtures';

test('Arabic selection survives a dictionary outage, legal navigation and login consent',async({context,page})=>{
 await mockApp(context);
 let selected:string|null=null,accepted=false;
 const user=()=>({...profile,language:selected??'en',language_confirmed_at:selected?profile.language_confirmed_at:null,needs_language_selection:!selected,age_confirmed_at:accepted?profile.age_confirmed_at:null,terms_accepted_at:accepted?profile.terms_accepted_at:null});
 await context.route('**/web/auth/bootstrap',r=>r.fulfill({json:user()}));
 await context.route('**/web/me',r=>{if(r.request().method()==='PATCH')selected=r.request().postDataJSON().language;return r.fulfill({json:user()});});
 await context.route('**/web/localizations',r=>r.fulfill({json:{languages:[{locale:'ru',display_name:'Русский'},{locale:'en',display_name:'English'},{locale:'ar',display_name:'العربية'}]}}));
 await context.route('**/web/localizations/ar/*',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
 await context.route('**/web/me/confirm-age',r=>r.fulfill({json:user()}));
 await context.route('**/web/me/accept-terms',r=>{accepted=true;return r.fulfill({json:user()});});
 await context.route('**/web/commerce/entitlements',r=>r.fulfill({json:{subscription_sku:null,subscription_until:null,subscription_active:false,balances:{free_video_unlocks:1,free_video_passes:2}}}));
 await page.goto('/');
 await page.getByRole('button',{name:'العربية'}).click();
 await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await expect(page.getByRole('checkbox')).toHaveAccessibleName('عمري 18 أو أكثر وأوافق على الشروط.');
 await expect(page.getByRole('link',{name:'شروط الخدمة'})).toHaveAttribute('href',/\/terms\?lang=ar$/);
 const begin=page.getByRole('button',{name:'ابدأ'});await expect(begin).toBeDisabled();
 await page.getByText('عمري 18 أو أكثر وأوافق على الشروط.',{exact:true}).click();await expect(page.getByRole('checkbox')).toBeChecked();await begin.click();
 await expect(page.getByRole('heading',{name:'مع من تودّ أن تلتقي الليلة؟'})).toBeVisible();
 await page.reload();await expect(page.locator('html')).toHaveAttribute('lang','ar');await expect(page.getByRole('heading',{name:'مع من تودّ أن تلتقي الليلة؟'})).toBeVisible();
 await page.getByRole('button',{name:'الملف الشخصي',exact:true}).click();await page.getByRole('button',{name:/مزاياي/}).click();
 await expect(page.getByText('فيديوهات مجانية',{exact:true})).toBeVisible();await expect(page.getByText('بطاقات VideoPass هدية',{exact:true})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:'الفتيات',exact:true}).click();
 await page.getByRole('button',{name:'تغيير اللغة'}).click();
 await page.getByRole('button',{name:'Русский',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('dir','ltr');
 await expect(page.getByRole('heading',{name:'Кто сегодня?'})).toBeVisible();
 await page.getByRole('button',{name:'Изменить язык'}).click();
 await page.getByRole('button',{name:'English',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('lang','en');
 await expect(page.getByRole('heading',{name:'Who will it be tonight?'})).toBeVisible();
});

test('Arabic legal page labels the English edition and restores RTL on Back',async({context,page})=>{
 await mockApp(context,{session:false});
 await page.goto('/terms?lang=ar');
 await expect(page.getByRole('heading',{name:'اتفاقية المستخدم'})).toBeVisible();
 await expect(page.getByText('الوثائق المعتمدة متاحة باللغة الإنجليزية.')).toBeVisible();
 await expect(page.locator('article[lang=en][dir=ltr]')).toContainText('Midnight Persona User Agreement');
 await page.getByRole('link',{name:'سياسة الخصوصية'}).click();
 await expect(page.getByRole('heading',{name:'سياسة الخصوصية'})).toBeVisible();
 await page.getByRole('button',{name:'EN'}).click();await expect(page.locator('html')).toHaveAttribute('dir','ltr');
 await page.goBack();await expect(page.locator('html')).toHaveAttribute('dir','rtl');
 await page.reload();await expect(page.locator('article')).toHaveAttribute('lang','en');
});

for(const [locale,name,title,intro,description] of [
 ['ru','Вивиан','Ночь в отеле','Начало истории','Краткая биография.'],
 ['en','Vivian','Night at the Hotel','Opening scene','A short biography.'],
 ['ar','فيفيان','ليلة في الفندق','بداية القصة','نبذة قصيرة.'],
] as const){
 test(`${locale} character copy reaches the catalog, detail and chat`,async({context,page})=>{
  await mockApp(context,{chats:1,language:locale});
  await context.route('**/web/auth/bootstrap',route=>route.fulfill({json:{...profile,language:locale}}));
  await context.route('**/web/me',route=>route.fulfill({json:{...profile,language:locale}}));
  await context.route('**/web/characters',route=>route.fulfill({json:{characters:[{
   character_i:1,name,age:26,story_title:title,description:`Old lead, 26. ${description}`,
   image_url:null,chat_code:null,modes:['fast','roleplay'],
  }]}}));
  await context.route('**/web/localizations/*/telegram',route=>route.fulfill({json:{
   locale,namespace:'telegram',copy:{character_gallery:{characters:{character_1:{mode_intro:intro,fast_description_html:'<b>Fast</b> A mode description'}}}},
  }}));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  const heading=`${name}, 26`;
  const card=page.getByRole('button').filter({has:page.getByRole('heading',{name:heading,exact:true})});
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.getByRole('heading',{name:heading,level:1,exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
  await expect(page.getByText(intro,{exact:true})).toBeVisible();
  await expect(page.getByText('A mode description',{exact:true})).toBeVisible();
  await expect(page.locator('.detail-bio p')).toHaveText(description);
  await page.goto('/#chats');
  await page.getByRole('button',{name:new RegExp(name)}).click();
  await expect(page.locator('.chat-title strong')).toHaveText(name);
 });
}
