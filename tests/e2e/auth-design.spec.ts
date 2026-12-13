import {test,expect,type Page,type BrowserContext} from '@playwright/test';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {fixture,code,entry,historical} from './auth-continuity-fixture';

const output=process.env.MP_DESIGN_EVIDENCE;
const baseline=process.env.MP_DESIGN_PHASE==='before';
const origin=process.env.MP_DESIGN_BASE_URL??'http://127.0.0.1:5177';
const mobile={width:390,height:844}, desktop={width:1280,height:800};
const address='a.long.verified.address.without.spaces.for.wrapping@example.test';
const neutral='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"><defs><linearGradient id="b" x2="1" y2="1"><stop stop-color="#191421"/><stop offset="1" stop-color="#2f2537"/></linearGradient></defs><rect width="1200" height="800" fill="url(#b)"/></svg>';
test.describe.configure({mode:'parallel'});
test.skip(!output,'Opt in with MP_DESIGN_EVIDENCE to record the scoped presentation matrix');

async function metrics(page:Page){
  return page.evaluate(()=>{
    const box=(e:Element)=>{
      const r=e.getBoundingClientRect(),s=getComputedStyle(e);
      return {x:r.x,y:r.y,width:r.width,height:r.height,end:r.right,bottom:r.bottom,font:s.fontSize,weight:s.fontWeight,
        color:s.color,background:s.backgroundColor,direction:s.direction,radius:s.borderRadius,align:s.textAlign,gap:s.gap};
    };
    const el=(q:string)=>document.querySelector(q);
    const sheet=el('[role=dialog]'),field=el('[role=dialog] input'),title=sheet?.querySelector('h2'),close=sheet?.querySelector('header button');
    const row=el('[role=dialog] button[type=submit]'),grip=sheet?.querySelector('.sheet-grip'),back=el('.drawer-sheet-backdrop');
    const links=[...document.querySelectorAll('.invitation button')].filter(e=>!e.classList.contains('enter'));
    return {viewport:[innerWidth,innerHeight],dir:document.documentElement.dir,lang:document.documentElement.lang,
      documentWidth:document.documentElement.scrollWidth,xScroll:scrollX,dialogs:document.querySelectorAll('[role=dialog]').length,
      sheet:sheet?box(sheet):null,title:title?box(title):null,close:close?box(close):null,
      grip:!!grip&&getComputedStyle(grip).display!=='none',blur:back?getComputedStyle(back).backdropFilter:null,
      field:field?{...box(field),type:field.getAttribute('type'),autocomplete:field.getAttribute('autocomplete'),inputmode:field.getAttribute('inputmode'),focused:field===document.activeElement}:null,
      submit:row?box(row):null,resend:el('.auth-secondary-actions>button')?box(el('.auth-secondary-actions>button')!):null,error:el('[role=alert]')?box(el('[role=alert]')!):null,
      welcomeActions:links.map(e=>({text:e.textContent?.trim(),...box(e)})),
      methods:[...document.querySelectorAll('[data-auth-method]')].map(e=>({method:e.getAttribute('data-auth-method'),...box(e)})),
      nestedControls:sheet?.querySelectorAll('button button,button a,a button').length??0,
      headings:[...document.querySelectorAll('h1,h2')].filter(e=>e.getBoundingClientRect().height>0).map(e=>e.textContent?.trim()),
      visibleBackdrop:back?getComputedStyle(back).backgroundColor:null,
      projection:field?.closest('.sheet-content')?{height:field.closest('.sheet-content')!.clientHeight,scrollHeight:field.closest('.sheet-content')!.scrollHeight}:null};
  });
}
for(const [device,viewport] of Object.entries({desktop,mobile}))for(const language of ['ru','en','ar'] as const){
  test(`${device} ${language} authentication design`,async({browser},info)=>{
    test.setTimeout(100_000);
    const isMobile=device==='mobile',dir=join(output!,device+'-'+language);mkdirSync(dir,{recursive:true});
    const copy=JSON.parse(readFileSync(resolve('localization',language,'web.json'),'utf8'));
    const tr=(key:string)=>String(copy[key]??key);
    const snapshots:Record<string,Awaited<ReturnType<typeof metrics>>&{file:string;sha256:string}>={};
    const checks:Record<string,boolean>={};
    const entryScripts=new Set<string>();
    const contexts:BrowserContext[]=[];
    const session=async(initial:'none'|'guest'|'member',options:Parameters<typeof fixture>[2]={})=>{
      const context=await browser.newContext({viewport,isMobile,hasTouch:isMobile,deviceScaleFactor:1,locale:language,
        baseURL:origin,serviceWorkers:'block',reducedMotion:'reduce'});contexts.push(context);
      const data=await fixture(context,initial,{language,...options});
      await context.route('**/web/localizations',r=>r.fulfill({json:{languages:['ru','en','ar'].map(locale=>({locale,display_name:locale}))}}));
      await context.route('**/web/localizations/*/*',r=>{
        const [,locale,namespace]=new URL(r.request().url()).pathname.split('/').slice(-3);
        return r.fulfill({json:{locale,namespace,copy:JSON.parse(readFileSync(resolve('localization',locale,namespace+'.json'),'utf8'))}});
      });
      // All photographic posters and mock character media are replaced before rendering.
      await context.route(/\.(webp|jpg|jpeg|avif)(\?.*)?$/i,r=>r.fulfill({contentType:'image/svg+xml',body:neutral}));
      const page=await context.newPage();
      return {context,page,data,dialog:page.getByRole('dialog')};
    };
    const capture=async(name:string,page:Page)=>{
      await page.evaluate(()=>document.fonts.ready);
      const script=await page.locator('script[type=module][src]').first().getAttribute('src');expect(script).toBeTruthy();entryScripts.add(script!);expect(entryScripts.size).toBe(1);
      const m=await metrics(page);
      expect(m.dir).toBe(language==='ar'?'rtl':'ltr');expect(m.documentWidth).toBeLessThanOrEqual(viewport.width+1);
      expect(m.dialogs).toBeLessThanOrEqual(1);expect(m.nestedControls).toBe(0);
      const bytes=await page.screenshot({path:join(dir,name+'.png'),animations:'disabled',scale:'css'});
      snapshots[name]={...m,file:name+'.png',sha256:createHash('sha256').update(bytes).digest('hex')};
      if(!baseline&&m.sheet){
        expect(m.sheet.width).toBeCloseTo(isMobile?viewport.width:480,0);
        expect(m.sheet.height).toBeLessThanOrEqual(m.viewport[1]*(isMobile?.9:.85)+1);
        expect(m.close?.width).toBeCloseTo(32,0);expect(m.grip).toBe(isMobile);
        expect(m.title?.font).toBe('24px');expect(m.sheet.background).toBe('rgb(9, 7, 13)');
      }
      return m;
    };
    try{
      const start=await session('none');await start.page.goto('/');
      const signIn=start.page.getByRole('button',{name:tr('Sign in with email'),exact:true});await expect(signIn).toBeVisible();
      const welcome=await capture('welcome',start.page);
      expect(welcome.welcomeActions).toHaveLength(3);
      if(!baseline)expect(welcome.welcomeActions.every(a=>a.font==='12px'&&a.weight==='400')).toBe(true);
      await signIn.click();const entryField=start.dialog.locator('input[type=email]');await expect(entryField).toBeVisible();
      await capture('email-sign-in',start.page);
      if(!baseline){
        await expect(entryField).toBeFocused();for(let tab=0;tab<4;tab++){
          await start.page.keyboard.press('Tab');await expect.poll(()=>start.dialog.evaluate(e=>e.contains(document.activeElement))).toBe(true);
        }
        checks.keyboardTabStaysInSheet=true;
      }
      await start.page.goBack();await expect(start.dialog).toHaveCount(0);
      checks.browserBack=true;await start.context.close();

      const chat=await session('guest');await chat.page.clock.install();await chat.page.goto('/#chats/'+code);
      await expect(chat.page.getByRole('log').getByText(historical.text,{exact:true})).toBeVisible();
      const draft=chat.page.getByRole('textbox');await draft.fill('Neutral saved draft.');
      await chat.page.getByRole('button',{name:tr('Send message')}).click();
      await expect(chat.dialog).toBeVisible();await capture('chat-registration',chat.page);
      if(!baseline){
        const arrow=chat.dialog.locator('[data-auth-method=email] [data-icon=upRight]');
        const flip=await arrow.evaluate(e=>{const css=getComputedStyle(e);return {a:new DOMMatrix(css.transform==='none'?undefined:css.transform).a,scale:css.scale};});
        expect(flip.a).toBe(language==='ar'?-1:1);expect(flip.scale).toBe('none');checks.directionalArrow=true;
      }
      const chatBackdrop=chat.page.locator('.drawer-sheet-backdrop');
      if(!baseline)expect(await chatBackdrop.evaluate(e=>getComputedStyle(e).backdropFilter)).toBe('none');
      await chat.dialog.getByRole('button',{name:tr('Email'),exact:true}).click();
      const email=chat.dialog.locator('input[type=email]');await expect(email).toBeVisible();
      if(!baseline){
        await expect(email).toBeFocused();
        await email.fill('invalid.address');await chat.dialog.locator('button[type=submit]').click();
        await expect(email).toHaveAttribute('aria-invalid','true');
        await expect(email).toHaveAccessibleDescription(tr('Enter a valid email address.'));
        await capture('email-invalid',chat.page);
        await email.fill('occupied@example.test');await chat.dialog.locator('button[type=submit]').click();
        await expect(chat.dialog.getByRole('heading')).toHaveText(tr('An account already exists'));
        await capture('email-occupied',chat.page);
        await chat.dialog.getByRole('button',{name:tr('Cancel'),exact:true}).click();
        await expect(chat.dialog).toHaveCount(0);
        await chat.page.getByRole('button',{name:tr('Send message')}).click();
        await chat.dialog.getByRole('button',{name:tr('Email'),exact:true}).click();
      }
      await email.fill(address);
      const before=await capture('email-link',chat.page);
      if(!baseline){expect(before.field?.height).toBe(48);expect(before.field?.direction).toBe('ltr');expect(before.field?.autocomplete).toBe('email');}
      let release!:()=>void,arrived!:()=>void;
      const hold=new Promise<void>(r=>{release=r;}), started=new Promise<void>(r=>{arrived=r;});
      await chat.context.route('**/auth/v1/user',async r=>{if(r.request().method()==='PUT'){arrived();await hold;}return r.fallback();});
      await chat.dialog.locator('button[type=submit]').click();await started;
      const busy=await capture('email-loading',chat.page);
      if(!baseline){expect(busy.field?.y).toBeCloseTo(before.field!.y,0);expect(busy.submit?.height).toBeCloseTo(before.submit!.height,0);}
      release();const otp=chat.dialog.locator('input[autocomplete=one-time-code]');await expect(otp).toBeVisible();
      const resend=chat.dialog.getByRole('button',{name:new RegExp(tr('Resend code'))});await expect(resend).toBeDisabled();
      await otp.fill('000123');await expect(otp).toHaveValue('000123');expect(chat.data.calls.verifications).toHaveLength(0);
      if(!baseline){await expect(otp).toBeFocused();await expect(otp).toHaveAttribute('inputmode','numeric');}
      const otpShot=await capture('otp-resend-disabled',chat.page);
      if(!baseline){expect(otpShot.field?.height).toBe(56);expect(otpShot.field?.font).toBe('24px');expect(otpShot.field?.direction).toBe('ltr');}
      if(isMobile){
        await chat.page.setViewportSize({width:viewport.width,height:450});await otp.focus();
        const keyboard=await capture('otp-reduced-viewport',chat.page);
        expect(keyboard.field?.focused).toBe(true);expect(keyboard.field!.bottom).toBeLessThanOrEqual(450);
        await chat.page.setViewportSize(viewport);
      }
      await chat.dialog.locator('button[type=submit]').click();await expect(chat.dialog.getByRole('alert')).toBeVisible();
      const invalidCode=await capture('otp-error',chat.page);
      if(!baseline){await expect(otp).toHaveAttribute('aria-invalid','true');await expect(otp).toHaveAccessibleDescription(tr('This code is invalid or expired. Check it or request another.'));}
      await chat.page.clock.fastForward(61000);await expect(resend).toBeEnabled();
      const readyResend=await capture('otp-resend-ready',chat.page);
      if(!baseline)expect(readyResend.resend?.y).toBeCloseTo(invalidCode.resend!.y,0);
      await resend.click();await expect.poll(()=>chat.data.calls.emailLink).toBe(baseline?2:3);
      await chat.page.keyboard.press('Escape');await expect(chat.dialog).toHaveCount(0);await expect(draft).toHaveValue('Neutral saved draft.');
      checks.leadingZerosRetained=checks.explicitVerification=checks.resendAfterCooldown=checks.escapePreservesDraft=true;await chat.context.close();

      const account=await session('member',{memberMethods:['email'],email:address});
      if(!baseline)await account.context.route('**/web/me/telegram-link',r=>r.fulfill({json:{linked:true,available:true,telegram_user_id:'900000001'}}));
      await account.page.goto('/#profile');
      await expect(account.page.getByText('Test reader')).toBeVisible();
      if(!baseline){
        const published=account.page.locator('[data-auth-method=email] bdi');
        await expect(published).toHaveText(address);await expect(published).toHaveAttribute('dir','ltr');
        await expect(account.page.locator('[data-auth-method=telegram]')).toContainText(tr('Product account linked'));
        await expect(account.page.locator('[data-auth-method=google]')).toHaveCount(0);
        await published.scrollIntoViewIfNeeded();
      }
      const profile=await capture('profile',account.page);
      if(!baseline)expect(profile.methods.map(m=>m.method)).toEqual(['email','telegram']);
      await account.context.close();

      const fallback=await session('none',{callback:'cancel'});await fallback.page.goto(entry);
      await expect(fallback.page.getByRole('alert')).toBeVisible();await capture('telegram-fallback',fallback.page);
      if(!baseline)await expect(fallback.page.getByRole('button',{name:tr('Sign in with Telegram'),exact:true})).toBeVisible();
      expect(fallback.data.calls.oauth).toBe(1);expect(fallback.data.calls.history).toBe(0);await fallback.context.close();
      const change=await session('member',{ownedStatus:404});await change.page.goto(entry);
      const switchScope=baseline?change.page:change.dialog;await expect(switchScope.getByRole('button',{name:tr('Cancel'),exact:true})).toBeVisible();
      const switchState=await capture('switch-account',change.page);
      if(!baseline)expect(switchState.dialogs).toBe(1);
      await change.page.getByRole('button',{name:tr('Cancel'),exact:true}).click();expect(change.data.calls.logout).toBe(0);
      checks.cancelPreservesSession=true;await change.context.close();
      if(!baseline){
        for(const initial of ['none','member'] as const){
          const attempt=await session(initial),path=initial==='none'?'**/web/auth/bootstrap':'**/web/chats/'+code;
          let allow!:()=>void,observed!:()=>void;const gate=new Promise<void>(r=>{allow=r;}),reached=new Promise<void>(r=>{observed=r;});
          await attempt.context.route(path,async r=>{observed();await gate;return r.fallback();},{times:1});
          try{
            await attempt.page.goto(entry);await reached;
            await expect(attempt.page.locator('.welcome-status .entry-loading')).toBeVisible();
            await expect(attempt.page.locator('.invitation,.app-content.characters,.welcome-continuation')).toHaveCount(0);
            await expect(attempt.page.getByRole('button',{name:tr('Sign in with Telegram'),exact:true})).toHaveCount(0);
            await capture(initial==='none'?'handoff-oauth-loading':'handoff-session-loading',attempt.page);
          }finally{allow();}
          await expect(attempt.page.getByRole('log').getByText(historical.text,{exact:true})).toBeVisible();
          expect(attempt.data.calls.oauth).toBe(initial==='none'?1:0);await attempt.context.close();
        }
        checks.delayedHandoffPreservesTarget=checks.profileVerifiedEmail=checks.emailValidation=checks.fieldErrorDescription=true;
      }
    } finally{
      await Promise.allSettled(contexts.map(c=>c.close()));
      writeFileSync(join(dir,'observations.json'),JSON.stringify({phase:baseline?'before':'after',device,viewport,language,
        entryScripts:[...entryScripts],browser:browser.browserType().name()+' '+browser.version(),scale:1,reducedMotion:'reduce',checks,snapshots,
        limitations:['Physical software keyboard and VoiceOver on iOS were not run. A focused mobile field was checked at a reduced 450 CSS-pixel viewport.','External auth, Gateway and photographic backgrounds were replaced with local fixtures.']},null,2));
      await info.attach('observations',{path:join(dir,'observations.json'),contentType:'application/json'});
    }
  });
}
