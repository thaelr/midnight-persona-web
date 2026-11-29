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
 await page.getByRole('button',{name:'الشخصيات',exact:true}).click();
 await page.getByRole('button',{name:'تغيير اللغة'}).click();
 await expect(page.locator('html')).toHaveAttribute('dir','ltr');
 await expect(page.getByRole('heading',{name:'Кто сегодня?'})).toBeVisible();
 await page.getByRole('button',{name:'Изменить язык'}).click();await expect(page.getByRole('heading',{name:'Who tonight?'})).toBeVisible();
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
