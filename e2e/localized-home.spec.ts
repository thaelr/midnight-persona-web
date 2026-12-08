import {expect,test,type Request} from '@playwright/test';
import {code,fixture,historical} from './auth-continuity-fixture';
import {profile} from './fixtures';

const origin='https://midnightpersona.app';
const homes={en:'/en/',ru:'/ru/',ar:'/ar/','x-default':'/'} as const;
const entryCopy={en:/Continue as a guest/,ru:/Продолжить без регистрации/i,ar:/المتابعة كزائر/};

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
      expect(await page.locator('main').evaluate(main=>getComputedStyle(main).backgroundImage)).toBe('none');
      if(language==='ar')await expect(page.locator('html')).toHaveAttribute('dir','rtl');
    });
  }
});

test('language URLs localize the invitation for a new visitor',async({page,context})=>{
  await fixture(context,'none',{language:null});
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  for(const language of ['ar','ru','en'] as const){
    await page.goto(homes[language]);
    await expect(page.getByRole('heading',{name:'Midnight Persona'})).toBeVisible();
    const entry=page.getByRole('button',{name:entryCopy[language]});
    await expect(entry).toHaveText({en:'ENTER',ru:'Продолжить без регистрации',ar:'دخول'}[language]);
    await expect(page.locator('html')).toHaveAttribute('lang',language);
    await expect(page.locator('html')).toHaveAttribute('dir',language==='ar'?'rtl':'ltr');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.getByRole('button',{name:entryCopy[language]}).click({trial:true});
    await expect(page.locator('.home-intro, .home-links')).toHaveCount(0);
    expect(await page.evaluate(()=>localStorage.getItem('mp.language'))).toBeNull();
  }
});

for(const locale of ['en','ru','ar'] as const){
 test(`a new guest completes onboarding in ${locale}`,async({page,context})=>{
  const labels={
    en:{language:'English',begin:'BEGIN',nav:'Main navigation'},
    ru:{language:'Русский',begin:'Выбрать персонажа',nav:'Главное меню'},
    ar:{language:'العربية',begin:'ابدأ',nav:'التنقل الرئيسي'},
  }[locale];
  const {calls}=await fixture(context,'none',{language:null});
  let account={...profile,language_confirmed_at:null as string|null,age_confirmed_at:null as string|null,
    terms_accepted_at:null as string|null,needs_language_selection:true};
  const writes:string[]=[];
  await context.route('**/web/auth/bootstrap',route=>route.fulfill({json:account}));
  await context.route('**/web/me',route=>{
    if(route.request().method()==='PATCH'){
      writes.push('language');
      account={...account,language:route.request().postDataJSON().language,
        language_confirmed_at:profile.language_confirmed_at,needs_language_selection:false};
    }
    return route.fulfill({json:account});
  });
  await context.route('**/web/me/confirm-age',route=>{
    writes.push('age');
    account={...account,age_confirmed_at:profile.age_confirmed_at};
    return route.fulfill({json:account});
  });
  await context.route('**/web/me/accept-terms',route=>{
    writes.push('terms');
    account={...account,terms_accepted_at:profile.terms_accepted_at};
    return route.fulfill({json:account});
  });
  await context.route('**/web/localizations',route=>route.fulfill({json:{languages:[
    {locale:'en',display_name:'English'},{locale:'ru',display_name:'Русский'},{locale:'ar',display_name:'العربية'},
  ]}}));
  await context.route('**/web/localizations/ru/web',route=>route.fulfill({json:{locale:'ru',namespace:'web',copy:{ENTER:'ENTER',BEGIN:'BEGIN'}}}));
  await page.goto(homes[locale]);
  const languageOption=page.getByRole('button',{name:labels.language,exact:true});
  await expect(languageOption).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button',{name:entryCopy[locale]}).click();
  await expect.poll(()=>calls.guest).toBe(1);
  await expect(languageOption).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  expect(writes).toEqual([]);
  await languageOption.click();
  const begin=page.getByRole('button',{name:labels.begin});
  await expect(begin).toHaveText(labels.begin);
  await expect(begin).toBeDisabled();
  expect(writes).toEqual(['language']);
  const consent=page.getByRole('checkbox');
  await consent.press('Space');
  await expect(consent).toBeChecked();
  await begin.click();
  await expect(page.getByRole('navigation',{name:labels.nav})).toBeVisible();
  expect(writes).toEqual(['language','age','terms']);
 });
}

test('a confirmed account language takes priority on a localized chat URL',async({page,context})=>{
  const {calls}=await fixture(context,'member',{language:null});
  await page.goto('/ru/#chats/'+code);
  await expect(page.getByRole('log').getByText(historical.text)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href',origin+'/ru/');
  await expect(page).toHaveURL(url=>url.pathname==='/ru/' && url.hash==='#chats/'+code);
  expect(calls.guest).toBe(0);
});

test('reload paints only the solid background while the app config is pending',async({page,context})=>{
  await fixture(context,'none');
  await page.goto('/ar/');
  await expect(page.getByRole('button',{name:entryCopy.en})).toBeVisible();
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/config.json',async route=>{
    await pending;
    await route.fallback();
  });
  const config=page.waitForRequest('**/config.json');
  const earlyImages:string[]=[];
  const recordImage=(request:Request)=>{
    if(request.resourceType()==='image')earlyImages.push(request.url());
  };
  page.on('request',recordImage);
  try{
    await page.reload({waitUntil:'domcontentloaded'});
    await config;
    await expect(page.locator('html')).toHaveCSS('background-color','rgb(9, 7, 13)');
    await expect(page.locator('#root')).toBeEmpty();
    await expect(page.getByRole('heading')).toHaveCount(0);
    expect(earlyImages.some(url=>url.includes('midnight-violet-hero.webp'))).toBe(false);
  }finally{
    page.off('request',recordImage);
    release();
  }
  await expect(page.getByRole('button',{name:entryCopy.en})).toBeVisible();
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
