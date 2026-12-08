import {expect,test} from '@playwright/test';
import {code,fixture,historical} from './auth-continuity-fixture';

const origin='https://midnightpersona.app';
const homes={en:'/en/',ru:'/ru/',ar:'/ar/','x-default':'/'} as const;
const entryCopy={en:/Continue as a guest/,ru:/Не хочу оставлять данные/,ar:/المتابعة كزائر/};

test.describe('Public home documents',()=>{
  test.use({javaScriptEnabled:false});

  for(const language of ['en','ru','ar','x-default'] as const){
    const path=homes[language];
    test(`${path} exposes its content and all language alternatives without JavaScript`,async({page})=>{
      const response=await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href',origin+path);
      for(const [alternate,target] of Object.entries(homes)){
        await expect(page.locator(`head link[rel="alternate"][hreflang="${alternate}"]`))
          .toHaveAttribute('href',origin+target);
      }
      await expect(page.getByRole('heading',{level:1}).first()).toBeVisible();
      if(language==='x-default'){
        await expect(page).toHaveTitle(/language/i);
        for(const target of ['/en/','/ru/','/ar/']){
          await expect(page.locator(`a[href="${target}"]`).first()).toBeVisible();
        }
        return;
      }
      await expect(page.locator('html')).toHaveAttribute('lang',language);
      const script={en:/[a-z]{3}/i,ru:/[а-яё]{3}/i,ar:/[\u0600-\u06ff]{3}/}[language];
      await expect(page).toHaveTitle(script);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content',script);
      await expect(page.locator('main p').first()).toHaveText(script);
      if(language==='ar')await expect(page.locator('html')).toHaveAttribute('dir','rtl');
    });
  }
});

test('language links override stored preferences and the guest can still enter',async({page,context})=>{
  const {calls}=await fixture(context,'none',{language:'ru'});
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  for(const language of ['ar','ru','en'] as const){
    await page.locator(`a[href="${homes[language]}"]`).first().click();
    await expect(page).toHaveURL(url=>url.pathname===homes[language]);
    await expect(page.getByRole('button',{name:entryCopy[language]})).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang',language);
    await expect(page.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.getByRole('button',{name:entryCopy[language]}).click({trial:true});
    await page.locator(`a[href="${language==='en'?'/about':'/about/'+language}"]`).click({trial:true});
  }
  await page.getByRole('button',{name:entryCopy.en}).click();
  await expect.poll(()=>calls.guest).toBe(1);
  await expect(page.getByRole('heading',{name:/^(?:Who will it be tonight\?|Кто сегодня\?)$/})).toBeVisible();
});

test('an existing session can open its chat directly under a language URL',async({page,context})=>{
  const {calls}=await fixture(context,'guest');
  await page.goto('/ru/#chats/'+code);
  await expect(page.getByRole('log').getByText(historical.text)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang','ru');
  expect(calls.guest).toBe(0);
});

test('legal documents and About retain their own content and metadata',async({page,context})=>{
  await fixture(context,'none');
  await page.goto('/about/ru');
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href',origin+'/about/ru');
  await expect(page.getByRole('heading',{name:/Каждая история начинается в полночь/})).toBeVisible();
  await page.goto('/terms?lang=en');
  await expect(page.locator('main article')).toContainText('Midnight Persona User Agreement');
  for(const path of Object.values(homes)){
    await expect(page.locator(`head link[rel="canonical"][href="${origin}${path}"]`)).toHaveCount(0);
  }
  await expect(page.locator('head link[rel="alternate"][hreflang="x-default"][href="https://midnightpersona.app/"]')).toHaveCount(0);
});
