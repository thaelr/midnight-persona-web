import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import {chat,mockApp,profile,webOrigin} from './fixtures';
import publicConfig from '../public/config.json' with {type:'json'};

const origin=webOrigin;
const neutral='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#352348"/><circle cx="300" cy="300" r="110" fill="#765994"/><path d="M0 800L300 440L600 800" fill="#4d3466"/></svg>';
async function visualFixture(context:BrowserContext,options?:Parameters<typeof mockApp>[1]){
 const requests=await mockApp(context,options);
 await context.route('**/neutral.svg*',r=>r.fulfill({contentType:'image/svg+xml',body:neutral}));
 await context.route('**/menu_gallery/*',r=>r.fulfill({contentType:'image/svg+xml',body:neutral}));
 return requests;
}
async function settled(page:Page){await expect(page.locator('.catalog-motion-root')).toHaveAttribute('data-catalog-moving','false');}
async function swipe(page:Page,selector:string,dx:number,dy=0){
 const box=await page.locator(selector).boundingBox();expect(box).toBeTruthy();
 const x=box!.x+box!.width*.55,y=box!.y+box!.height*.45;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();
}

for(const width of [390,1280])test(`chat transition follows rapid browser Back and releases interaction at ${width}px`,async({context,page})=>{
 await visualFixture(context);
 await page.setViewportSize({width,height:844});
 await page.goto('/#chats');
 const list=page.locator('.chat-list-item').first(),app=page.locator('.app');
 await list.click();
 await expect(app).toHaveAttribute('inert','');
 await page.goBack();
 await expect(page).toHaveURL(/#chats$/);
 await expect(list).toBeVisible();
 await list.click();
 const composer=page.getByRole('textbox');
 await expect(composer).toBeEditable();
 const close=page.getByRole('button',{name:'Close conversation'}).filter({visible:true}).first();
 await close.click();
 await expect(app).toHaveAttribute('inert','');
 await page.goBack();
 await expect(page).toHaveURL(/#chats\/chat1$/);
 await composer.fill('Recovered focus');
 await expect(composer).toHaveValue('Recovered focus');
 await page.emulateMedia({reducedMotion:'reduce'});
 await close.click();await expect(page).toHaveURL(/#chats$/);
 await page.getByRole('button',{name:'Profile',exact:true}).click();
 await expect(page.getByText('Test reader')).toBeVisible();
});

test('motion: continuous carousel, loop, interruption and axis isolation',async({context,page})=>{
 await visualFixture(context);await page.setViewportSize({width:390,height:844});await page.goto('/');
 const root=page.locator('.catalog-motion-root');await expect(root).toHaveAttribute('data-catalog-active','1');
 const card=page.locator('[data-catalog-source="1"]');
 const arrow=card.locator('.card-open');
 await expect(arrow).toHaveCSS('width','32px');
 await expect(arrow).toHaveCSS('height','32px');
 await expect(arrow.locator('svg')).toHaveCSS('width','18px');
 await card.hover({position:{x:24,y:24}});
 await expect(arrow).toHaveCSS('background-color','rgb(240, 234, 244)');
 await expect(arrow).toHaveCSS('color','rgb(9, 7, 13)');
 await page.mouse.move(0,0);
 await expect(arrow).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await page.getByRole('button',{name:'Previous character',exact:true}).click();await settled(page);await expect(root).toHaveAttribute('data-catalog-active','vote');
 await page.getByRole('button',{name:'Next character',exact:true}).click();await settled(page);await expect(root).toHaveAttribute('data-catalog-active','1');
 await swipe(page,'.catalog-stage',-180);await settled(page);await expect(root).toHaveAttribute('data-catalog-active','2');
 await expect(page).toHaveURL(/\/$/);const active=await root.getAttribute('data-catalog-active');
 await swipe(page,'.catalog-stage',5,100);await expect(root).toHaveAttribute('data-catalog-active',active!);
 for(let i=0;i<4;i++)await page.getByRole('button',{name:'Next character',exact:true}).click({force:true});
 await settled(page);await expect(root).toHaveAttribute('data-catalog-detail','');
 const ids=await page.locator('[data-catalog-id]').evaluateAll(items=>items.map(item=>item.getAttribute('data-catalog-id')));expect(new Set(ids).size).toBe(ids.length);
 expect(ids.length).toBeLessThanOrEqual(5);
 await page.setViewportSize({width:1440,height:900});await settled(page);
 await expect.poll(()=>page.locator('.catalog-card-motion').evaluateAll(nodes=>nodes.filter(n=>Number(getComputedStyle(n).opacity)>.1).length)).toBeGreaterThanOrEqual(3);
});

test('motion: selected image survives Grid/Swipe, detail and return',async({context,page})=>{
 await visualFixture(context);await page.setViewportSize({width:390,height:844});await page.goto('/');
 await page.getByRole('button',{name:'Next character',exact:true}).click();await settled(page);
 const id=await page.locator('.catalog-motion-root').getAttribute('data-catalog-active');
 const card=page.locator(`[data-catalog-source="${id}"]`);await card.evaluate(el=>el.setAttribute('data-identity-probe','retained'));
 await page.getByRole('button',{name:'Open catalog'}).click();await expect(card).toHaveAttribute('data-identity-probe','retained');
 await card.click();await expect(page.locator('.catalog-detail[data-catalog-present=true]')).toBeVisible();
 await expect(page.locator('.catalog-detail .character-gallery .portrait').first()).toBeVisible();
 const back=page.getByRole('button',{name:'Back to girls'});
 await expect(back).toHaveCSS('width','48px');
 await expect(back.locator('.detail-return-cutout > [data-icon]')).toHaveAttribute('width','26');
 const mobileBack=await back.boundingBox(),mobilePhoto=await page.locator('.character-gallery').boundingBox();
 expect(mobileBack!.y+mobileBack!.height).toBeLessThan(mobilePhoto!.y);
 await back.click();await expect(page.locator('.catalog-motion-root')).toHaveAttribute('data-catalog-mode','grid');
 await expect(card).toBeFocused();await page.getByRole('button',{name:'Open carousel'}).click();await settled(page);
 await expect(page.locator('.catalog-motion-root')).toHaveAttribute('data-catalog-active',id!);
 await page.getByRole('button',{name:'Profile',exact:true}).click();await page.getByRole('button',{name:'Girls',exact:true}).click();
 await expect(page.locator('.catalog-motion-root')).toHaveAttribute('data-catalog-active',id!);
 await card.click();
 const continueRow=page.getByRole('button',{name:'Continue conversation'});
 await expect(continueRow.locator('[data-mode-icon=roleplay]')).toBeVisible();
 await expect(continueRow.locator('.catalog-open-arrow')).toBeVisible();
 await continueRow.click();
 await expect(page).toHaveURL(new RegExp(`#chats/chat${id}$`));
});

test('character detail leaves the ambient visible and keeps the scene anchored while swiping',async({context,page})=>{
 await visualFixture(context);
 const scene='An unexpected meeting.\nThe city is still awake.';
 const hint='Take your time and let the story unfold.';
 await context.route('**/web/localizations/en/telegram',route=>route.fulfill({json:{
  locale:'en',namespace:'telegram',copy:{
   scene_mode:{fast_button:'🔥 Fast',roleplay_button:'🌙 Roleplay'},
   character_gallery:{characters:{character_1:{mode_intro:scene,roleplay_description_html:'<b>Roleplay</b><br>'+hint}}}
  }
 }}));
 let mode:string|undefined;
 await context.route('**/web/characters',route=>route.fulfill({json:{characters:[
  {character_i:1,name:'Character 1',age:26,story_title:'Night at the Hotel',description:'Character 1, 26. The whole biography stays here.'+'\nAnother line of the biography.'.repeat(12),image_url:origin+'/neutral.svg',modes:['fast','roleplay'],chat_code:null}
 ]}}));
 await context.route('**/web/chats',route=>{
  if(route.request().method()!=='POST')return route.fallback();
  mode=route.request().postDataJSON().scene_mode;
  return route.fulfill({json:{chat:{...chat(1),scene_mode:mode},operation:null}});
 });
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/');
 await page.getByRole('button',{name:'Open catalog'}).click();
 const portrait=page.locator('[data-catalog-source="1"]');
 await expect(portrait).toBeVisible();
 await page.locator('.ambient img').evaluate(img=>(img as HTMLImageElement).decode());
 const clip={x:32,y:200,width:80,height:100};
 const world=await page.screenshot({clip});
 await portrait.click();
 const detail=page.locator('.catalog-detail');
 const title=detail.getByRole('heading',{name:'Night at the Hotel'});
 const situation=detail.getByText('An unexpected meeting. The city is still awake.');
 const gallery=detail.getByRole('button',{name:'Next photo'});
 await expect(detail).toHaveAttribute('data-catalog-switching','false');
 await expect(title).toBeVisible();
 await expect(situation).toBeVisible();
 await expect(situation).toHaveText(scene,{useInnerText:true});
 await expect(situation).toHaveCSS('color','rgb(240, 234, 244)');
 await expect(detail).toBeFocused();
 expect(await page.screenshot({clip})).toEqual(world);

 const header=page.locator('.app-header');
 const headerBox=await header.boundingBox(),photoAtRest=await gallery.boundingBox();
 expect(photoAtRest!.y).toBeCloseTo(headerBox!.height+12,0);
 const photoCenter=photoAtRest!.x+photoAtRest!.width/2;
 await expect(detail).toHaveAttribute('data-catalog-switching','false');
 await page.mouse.move(photoCenter,photoAtRest!.y+40);
 await page.mouse.wheel(0,80);
 await expect.poll(async()=>(await gallery.boundingBox())!.y).toBeLessThan(40);
 await page.mouse.move(photoCenter,40);
 await page.mouse.wheel(0,80);
 await expect.poll(async()=>(await gallery.boundingBox())!.y).toBeLessThan(0);
 expect(await header.boundingBox()).toEqual(headerBox);
 expect(await page.evaluate(()=>document.scrollingElement!.scrollTop)).toBe(0);
 await detail.evaluate(node=>{node.scrollTop=0;});

 const back=detail.getByRole('button',{name:'Back to girls'});
 const backArrow=back.locator('.detail-return-arrow');
 const backContrast=page.locator('#ambient-backdrop > .detail-return-contrast');
 await expect(back).toHaveCSS('width','48px');
 await expect(backContrast.locator(':scope > [data-icon]')).toHaveCSS('width','26px');
 await expect(backContrast).toBeVisible();
 await expect(backContrast).toHaveCSS('mix-blend-mode','difference');
 await expect(backContrast).toHaveCSS('opacity','1');
 await expect(backArrow).toHaveCSS('opacity','0');
 await expect(backContrast).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await expect(backContrast.locator('.detail-return-outline rect')).toHaveCSS('stroke','rgb(255, 255, 255)');
 await expect(backContrast.locator('.detail-return-outline rect')).toHaveCSS('stroke-width','1.5px');
 const desktopBack=await back.boundingBox(),desktopPhoto=await gallery.boundingBox();
 expect(desktopPhoto!.x-desktopBack!.x-desktopBack!.width).toBeCloseTo(96,0);
 expect(desktopBack!.y+desktopBack!.height/2).toBeCloseTo(desktopPhoto!.y+desktopPhoto!.height*2/3,0);
 await back.hover();
 await expect(backArrow.locator('.detail-return-cutout')).toHaveCSS('translate','-6px');
 await expect(backArrow).toHaveCSS('translate','none');
 await expect(backArrow).toHaveCSS('opacity','1');
 await expect(backArrow.locator('.detail-return-outline rect')).toHaveCSS('stroke','rgb(240, 234, 244)');
 await expect(backArrow.locator('.detail-return-fill > rect')).toHaveCSS('fill','rgb(240, 234, 244)');
 await expect(backContrast).toHaveCSS('opacity','0');
 expect(await back.boundingBox()).toEqual(desktopBack);
 await page.mouse.down();
 await expect(back).toHaveCSS('scale','none');
 expect(await back.boundingBox()).toEqual(desktopBack);
 await page.mouse.move(0,0);
 await page.mouse.up();
 await expect(backContrast).toHaveCSS('opacity','1');
 await expect(backArrow).toHaveCSS('opacity','0');

 const description=detail.getByText(hint);
 for(const [name,asset] of [['Fast','mode-fast.svg'],['Roleplay','mode-roleplay.svg']]){
  const label=detail.getByText(name,{exact:true});
  await expect(label).toBeVisible();
  const row=detail.getByRole('button',{name:new RegExp('^'+name)});
  const icon=row.locator('.detail-mode-icon');
  await expect(icon).toBeVisible();
  await expect(icon).toHaveCSS('mask-image',new RegExp(asset));
  await expect(icon).toHaveCSS('background-color','rgb(169, 155, 255)');
  const arrow=row.locator('.catalog-open-arrow');
  await expect(arrow.locator('.detail-mode-outline rect')).toHaveCSS('stroke-width','1.5px');
  await expect(arrow.locator('.detail-mode-outline rect')).toHaveCSS('stroke',/\/ 0\.3\)$/);
  await expect(arrow).toHaveCSS('width','32px');
  await expect(arrow).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(arrow.locator(':scope > [data-icon]')).toHaveCSS('color','rgb(240, 234, 244)');
  await expect(arrow.locator(':scope > [data-icon]')).toHaveCSS('width','18px');
 }
 const roleplayRow=detail.getByRole('button',{name:/^Roleplay/});
 const roleplayIcon=roleplayRow.locator('[data-mode-icon=roleplay]');
 const roleplayArrow=roleplayRow.locator('.catalog-open-arrow');
 const restingIcon=await roleplayIcon.boundingBox();
 const [secondaryColor,primaryColor]=await detail.evaluate(node=>{
  const sample=document.createElement('span');
  sample.hidden=true;
  node.append(sample);
  const colors=['--type-color-secondary','--type-color-primary'].map(token=>{
   sample.style.color=`var(${token})`;
   return getComputedStyle(sample).color;
  });
  sample.remove();
  return colors;
 });
 await expect(detail.getByText('Straight to the moment')).toHaveCSS('color',secondaryColor);
 await expect(description).toHaveCSS('color',secondaryColor);
 await description.locator('..').hover();
 await expect(roleplayArrow).toHaveCSS('border-color','rgb(169, 155, 255)');
 await expect(roleplayArrow.locator('.detail-mode-outline')).toHaveCSS('opacity','0');
 await expect(roleplayArrow.locator('.detail-arrow-fill')).toHaveCSS('color','rgb(169, 155, 255)');
 await expect(roleplayArrow.locator('.detail-arrow-fill')).toHaveCSS('opacity','1');
 await expect(description).toHaveCSS('color',primaryColor);
 expect(await roleplayIcon.boundingBox()).toEqual(restingIcon);
 await page.mouse.move(0,0);
 await expect(roleplayArrow).toHaveCSS('color','rgb(240, 234, 244)');
 await expect(description).toHaveCSS('color',secondaryColor);
 await gallery.focus();
 await page.keyboard.press('Tab');
 await page.keyboard.press('Tab');
 await expect(roleplayArrow.locator('.detail-arrow-fill')).toHaveCSS('opacity','1');
 await expect(description).toHaveCSS('color',secondaryColor);
 expect(await roleplayIcon.boundingBox()).toEqual(restingIcon);
 await page.setViewportSize({width:390,height:844});
 await gallery.focus();
 await expect(description).toHaveCSS('color',secondaryColor);

 const caption=await detail.locator('.character-gallery-caption').boundingBox();
 const titleBox=await title.boundingBox(),situationBox=await situation.boundingBox();
 expect(situationBox!.x).toBe(titleBox!.x);
 expect(situationBox!.y-titleBox!.y-titleBox!.height).toBeCloseTo(8,0);
 await expect(detail.locator('.character-gallery')).toHaveCSS('--detail-caption-height',`${caption!.height}px`);
 const gradients=await detail.locator('.gallery-layer .portrait').evaluateAll(portraits=>portraits.map(photo=>{
  const gradient=getComputedStyle(photo,'::after');
  return {height:parseFloat(gradient.height),fillsWidth:parseFloat(gradient.width)===photo.clientWidth,paints:gradient.backgroundImage.startsWith('linear-gradient')};
 }));
 expect(gradients.length).toBeGreaterThan(1);
 for(const gradient of gradients){
  expect(gradient.height).toBeCloseTo(caption!.height+16+65,0);
  expect(gradient.fillsWidth&&gradient.paints).toBe(true);
 }
 await swipe(page,'.character-gallery-photo',-180);
 const photo=detail.getByRole('img',{name:'Character 1'});
 await expect(photo).toHaveAttribute('src',/web_character/);
 await expect(detail.locator('.character-gallery-progress span')).toHaveCSS('transform','none');
 expect(await title.boundingBox()).toEqual(titleBox);
 expect(await situation.boundingBox()).toEqual(situationBox);
 await swipe(page,'.character-gallery-photo',180);
 await expect(photo).toHaveAttribute('src',/web_main/);
 await detail.getByRole('heading',{name:'Character 1, 26'}).scrollIntoViewIfNeeded();
 await expect(detail.getByText('The whole biography stays here.')).toBeInViewport();
 await expect(detail.getByText('The whole biography stays here.')).toHaveCSS('color','rgb(240, 234, 244)');
 await detail.getByRole('button',{name:/Roleplay/}).click();
 await expect(page).toHaveURL(/#chats\/chat1$/);
 expect(mode).toBe('roleplay');
});

test('motion: Lightbox opens immediately, navigates only allowed photos and returns focus',async({context,page})=>{
 await visualFixture(context);await page.setViewportSize({width:390,height:844});
 const views:Array<{view_id:string;kind:string;content_id:string}>=[];
 await context.route('**/web/chats/chat1/content-views',r=>{
  views.push(r.request().postDataJSON());
  return views.length===1?r.abort():r.fulfill({json:{recorded:true}});
 });
 const media=[1,2].map(i=>({unlocked:true,media_id:`10000000-0000-4000-8000-00000000000${i}`,media_kind:'photo',photo_url:origin+'/neutral.svg?photo='+i,scene_session_id:'scene1',created_at:`2026-01-01T00:00:0${i}Z`}));
 await context.route('**/web/chats/chat1/media',r=>r.fulfill({json:{media:[...media,{unlocked:false,media_id:'locked',media_kind:'photo',sku:'locked',conditions:{price_required:5,price:{amount:'5',currency:'USD'}}}],video_deliveries:[]}}));
 await context.route('**/web/chats/chat1/media/*/video',r=>r.fulfill({json:{animation_available:false}}));
 await page.goto('/#chats/chat1');const source=page.locator('.chat-photo-button').last();await source.scrollIntoViewIfNeeded();
 await expect(source.locator('img')).toBeVisible();expect(views).toHaveLength(0);await source.click();
 const dialog=page.getByRole('dialog',{name:'Photo viewer'});await expect(dialog).toBeVisible();await expect(dialog).toHaveJSProperty('open',true);
 await expect(dialog.locator('.photo-lightbox-full')).toHaveAttribute('data-ready','true');await expect(dialog.locator('nav')).toContainText('2 / 2');
 await expect.poll(()=>views.length).toBe(2);expect(views[0]).toEqual(views[1]);
 expect(views[0]).toMatchObject({kind:'photo',content_id:media[1].media_id});
 await page.keyboard.press('ArrowLeft');await expect(dialog.locator('nav')).toContainText('1 / 2');
 await expect.poll(()=>views.at(-1)?.content_id).toBe(media[0].media_id);
 expect(views.at(-1)?.view_id).not.toBe(views[0].view_id);await page.keyboard.press('ArrowRight');
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(source).toBeFocused();
 await source.click();await page.goBack();await expect(dialog).toHaveCount(0);await expect(page).toHaveURL(/#chats\/chat1$/);
 expect(await page.locator('img').evaluateAll(images=>images.some(i=>i.src.includes('locked')))).toBe(false);
});

test('profile popups keep the desktop layout and close after successful edits',async({context,page})=>{
 await visualFixture(context);
 let saved={...profile},firstAttempt=true;
 await context.route('**/web/me',route=>{
  if(route.request().method()!=='PATCH')return route.fallback();
  if(firstAttempt){firstAttempt=false;return route.fulfill({status:503,json:{error:'unavailable'}});}
  saved={...saved,...route.request().postDataJSON()};
  return route.fulfill({json:saved});
 });
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/#profile');
 const logo=page.getByRole('button',{name:'Midnight Persona'});
 const heading=page.getByRole('heading',{name:'Profile'});
 const trigger=page.getByRole('button',{name:/Test reader/});
 await expect(trigger).toBeVisible();
 const original=await trigger.boundingBox();
 expect(original!.x).toBeCloseTo((await logo.boundingBox())!.x,0);
 expect(original!.x).toBeCloseTo((await heading.boundingBox())!.x,0);
 const arrow=trigger.locator('.profile-open-arrow');
 await expect(arrow).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 await trigger.hover();
 await expect(arrow).toHaveCSS('background-color','rgb(240, 234, 244)');
 await expect(arrow.locator('[data-icon]')).toHaveCSS('color','rgb(9, 7, 13)');
 await expect(arrow.locator('mask')).toHaveCount(0);
 await page.mouse.move(0,0);
 await page.keyboard.press('Tab');
 await trigger.focus();
 await expect(arrow).toHaveCSS('background-color','rgb(240, 234, 244)');
 await trigger.click();
 const dialog=page.getByRole('dialog',{name:'About you'});
 await expect(dialog).toBeVisible();
 await expect(dialog.locator('.sheet-grip')).toBeHidden();
 const popup=await dialog.boundingBox();
 expect(popup!.x+popup!.width/2).toBeCloseTo(720,0);
 expect(popup!.y+popup!.height/2).toBeCloseTo(450,0);
 expect(await page.locator('.account-row').first().boundingBox()).toEqual(original);
 await dialog.getByRole('textbox',{name:'Your name'}).fill('Updated reader');
 await dialog.getByRole('textbox',{name:'What are you looking for?'}).fill('An intact profile note.');
 await dialog.getByRole('button',{name:'Save'}).click();
 await expect(page.getByText('Could not save',{exact:true})).toBeVisible();
 await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Save'}).click();
 await expect(dialog).toHaveCount(0);
 await expect(page.getByRole('button',{name:/Updated reader/})).toBeFocused();
 expect(saved.profile_text).toBe('An intact profile note.');
 await page.getByRole('button',{name:/^Language/}).click();
 const language=page.getByRole('dialog',{name:'Language'});
 await expect(language.getByRole('button',{name:'English'})).toHaveAttribute('aria-pressed','true');
 await language.getByRole('button',{name:'Русский'}).click();
 await expect(language).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Профиль'})).toBeVisible();
});

test('motion: Drawer swipe, Back, focus and sequential purchase keep one history owner',async({context,page})=>{
 const fixture=await visualFixture(context,{authMethods:['email']});await page.setViewportSize({width:390,height:844});await page.goto('/#profile');
 const trigger=page.getByRole('button',{name:'Support',exact:true});await trigger.click();
 const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
 await expect(dialog).toHaveCSS('width','390px');
 await expect(dialog.locator('.sheet-grip')).toBeVisible();
 await expect(page.locator('.drawer-sheet-backdrop')).toHaveCSS('backdrop-filter','blur(20px)');
 await page.keyboard.press('Tab');
 expect(await dialog.evaluate(node=>node.contains(document.activeElement))).toBe(true);
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(trigger).toBeFocused();
 await trigger.click();await page.goBack();await expect(dialog).toHaveCount(0);await expect(page).toHaveURL(/#profile$/);
 await trigger.click();await swipe(page,'.sheet-grip',0,300);await expect(dialog).toHaveCount(0);
 await page.getByRole('button',{name:/^Access & Credits/}).click();await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();await page.getByRole('button',{name:/Base/}).click();await expect(page.getByRole('button',{name:'Continue to payment'})).toBeVisible();
 await expect(dialog).toHaveCount(1);
 expect(await page.evaluate(()=>history.state.mpOverlayPath.length)).toBe(1);
 await page.getByRole('button',{name:'Continue to payment'}).click();await expect(page.getByText('You’re all set')).toBeVisible();expect(fixture.purchases).toBe(1);
 await page.getByRole('button',{name:'Close',exact:true}).click();await expect(dialog).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

const videoConfig={apiBaseUrl:'https://gateway.test',supabaseUrl:'https://mp-test.supabase.co',supabasePublishableKey:'fixture-public-key',
 introVideo:'/assets/video/intro-desktop.mp4',introVideoMobile:'/assets/video/intro-mobile.mp4',
 ambientVideo:'/assets/video/ambient-desktop.mp4',ambientVideoMobile:'/assets/video/ambient-mobile.mp4'};

// A browser can limit native preload to only part of the intro. Drive the
// buffering condition deterministically while keeping native decode/playback.
async function bufferIntroToEnd(intro:ReturnType<Page['locator']>){
 await intro.evaluate(node=>{
  const video=node as HTMLVideoElement;
  Object.defineProperty(video,'buffered',{configurable:true,get:()=>({
   length:1,start:()=>0,end:()=>video.duration,
  })});
  video.dispatchEvent(new Event('progress'));
 });
}

test('motion: Intro finishes once, Ambient stays mounted and missing media reveals the poster',async({context,page})=>{
 await visualFixture(context);
 await context.route('**/config.json',route=>route.fulfill({json:videoConfig}));
 let release!:()=>void;
 const bootstrap=new Promise<void>(resolve=>release=resolve);
 await context.route('**/web/auth/bootstrap',async route=>{await bootstrap;await route.fulfill({json:profile});});
 const files:string[]=[];
 page.on('request',request=>{if(request.url().endsWith('.mp4'))files.push(new URL(request.url()).pathname);});
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/',{waitUntil:'domcontentloaded'});
 const intro=page.locator('[data-background=intro]'),ambient=page.locator('[data-background=ambient]');
 await expect(page.locator('.ambient img')).toBeVisible();
 await expect(intro).toHaveJSProperty('loop',false);
 await expect.poll(()=>intro.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThan(.1);
 await expect(ambient).toHaveCount(0);
 expect([...new Set(files)]).toEqual([videoConfig.introVideo]);
 await intro.evaluate(node=>node.setAttribute('data-continuity','first'));
 release();
 await expect(page.getByRole('heading',{name:'Who will it be tonight?'})).toBeVisible();
 await expect(intro).toHaveAttribute('data-continuity','first');
 await bufferIntroToEnd(intro);
 await expect(ambient).toHaveAttribute('preload','auto');
 await expect(ambient).toHaveJSProperty('paused',true);
 await expect(ambient).toHaveJSProperty('loop',true);
 expect(await intro.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThanOrEqual(2);
 await ambient.evaluate(node=>node.setAttribute('data-continuity','same'));
 await page.setViewportSize({width:820,height:1180});
 await expect(intro).toHaveAttribute('src',videoConfig.introVideo);
 await intro.evaluate(node=>{const clip=node as HTMLVideoElement;clip.currentTime=clip.duration-.35;});
 await expect(ambient).toHaveJSProperty('paused',false);
 await expect(ambient).toHaveClass('visible');
 await expect(intro).toHaveCount(0);
 await page.getByRole('button',{name:'Profile',exact:true}).click();
 await expect(ambient).toHaveAttribute('data-continuity','same');
 await ambient.dispatchEvent('error');
 await expect(ambient).toHaveCount(0);
 await expect(page.locator('.ambient img')).toBeVisible();
 await expect(page.getByText('Test reader')).toBeVisible();
 expect([...new Set(files)]).toEqual([videoConfig.introVideo,videoConfig.ambientVideo]);
});

for(const viewport of [{width:390,height:844},{width:820,height:1180}]) {
 test('background selects portrait by geometry and changes source only on resume at '+viewport.width,async({context,page})=>{
  await visualFixture(context);
  const config={...publicConfig,
   apiBaseUrl:videoConfig.apiBaseUrl,supabaseUrl:videoConfig.supabaseUrl,supabasePublishableKey:videoConfig.supabasePublishableKey,
  };
  await context.route('**/config.json',route=>route.fulfill({json:config}));
  await page.setViewportSize(viewport);
  const clips=new Set<string>();
  page.on('request',request=>{if(request.url().endsWith('.mp4'))clips.add(new URL(request.url()).pathname);});
  await page.goto('/');
  const intro=page.locator('[data-background=intro]'),ambient=page.locator('[data-background=ambient]');
  await expect(intro).toHaveClass('visible');
  await expect(page.locator('.ambient img')).toHaveAttribute('src',config.backgroundPosterMobile);
  expect([...clips]).toEqual([config.introVideoMobile]);
  await intro.dispatchEvent('error');
  await expect(ambient).toHaveClass('visible');
  await expect(ambient).toHaveAttribute('src',config.ambientVideoMobile);
  await page.setViewportSize({width:1440,height:900});
  await expect(ambient).toHaveAttribute('src',config.ambientVideoMobile);
  expect([...clips]).toEqual([config.introVideoMobile,config.ambientVideoMobile]);

  await page.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(ambient).toHaveJSProperty('paused',true);
  await expect(ambient).toHaveAttribute('preload','none');
  expect(clips.has(config.ambientVideo)).toBe(false);
  await page.evaluate(()=>{
   Reflect.deleteProperty(document,'hidden');
   document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(ambient).toHaveAttribute('src',config.ambientVideo);
  await expect(ambient).toHaveClass('visible');
  await expect(intro).toHaveCount(0);
  expect([...clips]).toEqual([config.introVideoMobile,config.ambientVideoMobile,config.ambientVideo]);
 });
}

test('background retries a failed silent preload once at handoff and resumes the same source after chat',async({context,page})=>{
 await visualFixture(context);
 await context.route('**/config.json',route=>route.fulfill({json:videoConfig}));
 await page.setViewportSize({width:1440,height:900});
 let failedPreload=false;
 await context.route('**/assets/video/ambient-desktop.mp4',route=>{
  if(failedPreload)return route.fallback();
  failedPreload=true;
  return route.abort();
 });
 await page.goto('/');
 const intro=page.locator('[data-background=intro]'),ambient=page.locator('[data-background=ambient]');
 await bufferIntroToEnd(intro);
 await expect.poll(()=>failedPreload).toBe(true);
 await expect(ambient).toHaveCount(0);
 await expect(intro).toHaveClass('visible');
 await intro.evaluate(node=>{const clip=node as HTMLVideoElement;clip.currentTime=clip.duration-.35;});
 await expect(ambient).toHaveClass('visible');
 await expect(intro).toHaveCount(0);
 await ambient.evaluate(node=>{const video=node as HTMLVideoElement;video.currentTime=6;video.dataset.continuity='same';});
 await expect.poll(()=>ambient.evaluate(node=>(node as HTMLVideoElement).seeking)).toBe(false);
 await page.getByRole('button',{name:'Chats',exact:true}).click();
 await page.locator('.chat-list-item').filter({hasText:'Character 1'}).first().click();
 await expect(ambient).toHaveJSProperty('paused',true);
 await expect(ambient).toHaveAttribute('preload','none');
 const pausedAt=await ambient.evaluate(node=>(node as HTMLVideoElement).currentTime);
 await page.getByRole('button',{name:'Close conversation'}).filter({visible:true}).first().click();
 await expect(ambient).toHaveJSProperty('paused',false);
 await expect(ambient).toHaveAttribute('data-continuity','same');
 await expect.poll(()=>ambient.evaluate(node=>(node as HTMLVideoElement).currentTime)).toBeGreaterThan(Math.max(6,pausedAt-.15));
 await expect(page.locator('.app')).not.toHaveAttribute('data-chat-transition','true',{timeout:1600});
 await expect(intro).toHaveCount(0);
});

test('background with Save-Data releases the chat exit on synchronous static readiness',async({context,page})=>{
 await visualFixture(context);
 await context.route('**/config.json',route=>route.fulfill({json:videoConfig}));
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'connection',{value:Object.assign(new EventTarget(),{saveData:true})});
 });
 await page.goto('/#chats/chat1');
 await expect(page.locator('#ambient-backdrop')).toHaveAttribute('data-background-phase','static');
 await page.getByRole('button',{name:'Close conversation'}).filter({visible:true}).first().click();
 await expect(page).toHaveURL(/#chats$/);
 await expect(page.locator('.app')).not.toHaveAttribute('data-chat-transition','true',{timeout:1600});
 await expect(page.locator('#ambient-backdrop')).toHaveCSS('opacity','1');
 await expect(page.locator('.ambient video')).toHaveCount(0);
});

test('background with reduced motion updates the poster on resize without requesting video',async({context,page})=>{
 await visualFixture(context);
 await context.route('**/config.json',route=>route.fulfill({json:{...videoConfig,
  backgroundPoster:'/assets/video/poster-desktop.webp?version=fixture',
  backgroundPosterMobile:'/assets/video/poster-mobile.webp?version=fixture',
 }}));
 const clips:string[]=[];
 page.on('request',request=>{if(request.url().endsWith('.mp4'))clips.push(request.url());});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.setViewportSize({width:820,height:1180});
 await page.goto('/');
 const poster=page.locator('.ambient img');
 await expect(poster).toHaveAttribute('src','/assets/video/poster-mobile.webp?version=fixture');
 await page.setViewportSize({width:1440,height:900});
 await expect(poster).toHaveAttribute('src','/assets/video/poster-desktop.webp?version=fixture');
 await expect(page.locator('.ambient video')).toHaveCount(0);
 expect(clips).toEqual([]);
});

test('motion: reduced motion and three stable visual states',async({context,page})=>{
 await visualFixture(context);await context.route('**/config.json',route=>route.fulfill({json:videoConfig}));
 const clips:string[]=[];page.on('request',request=>{if(request.url().endsWith('.mp4'))clips.push(request.url());});
 await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:390,height:844});
 await page.goto('/');await expect(page.getByRole('heading',{name:'Character 1, 26',exact:true})).toBeVisible();await page.evaluate(()=>document.fonts.ready);
 await expect(page.locator('[data-background]')).toHaveCount(0);await expect(page.locator('.ambient img')).toBeVisible();expect(clips).toEqual([]);await expect.soft(page).toHaveScreenshot('catalog-design-mobile.png',{animations:'disabled'});
 await page.setViewportSize({width:1440,height:900});await expect.soft(page).toHaveScreenshot('catalog-design-desktop.png',{animations:'disabled'});
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Profile',exact:true}).click();await page.getByRole('button',{name:'Support',exact:true}).click();
 await expect(page.getByRole('dialog')).toBeVisible();await expect.soft(page).toHaveScreenshot('drawer-design-mobile.png',{animations:'disabled'});
 await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.setViewportSize({width:320,height:568});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('motion: throttled spatial movement and rapid reversal',async({browser},testInfo)=>{
  const context=await browser.newContext({baseURL:origin,serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true,recordVideo:{dir:testInfo.outputPath('recording'),size:{width:390,height:844}}});
  const page=await context.newPage();
  try{
  await visualFixture(context);
  const cdp=await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:200,downloadThroughput:96000,uploadThroughput:48000});
  await page.goto('/');await expect(page.getByRole('heading',{name:'Character 1, 26',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Next character',exact:true}).click();
  await page.getByRole('button',{name:'Previous character',exact:true}).click({force:true});await settled(page);
  await expect(page.locator('.catalog-motion-root')).toHaveAttribute('data-catalog-active','1');
  const [widths]=await Promise.all([
   page.locator('[data-catalog-source="1"] .portrait').evaluate(async element=>{const widths:number[]=[];const end=performance.now()+700;while(performance.now()<end){widths.push(element.getBoundingClientRect().width);await new Promise(requestAnimationFrame);}return widths;}),
   page.getByRole('button',{name:'Open catalog'}).click()
  ]);
  expect(new Set(widths.map(n=>Math.round(n))).size).toBeGreaterThan(3);
  await page.locator('[data-catalog-source="1"]').click();await expect(page.getByRole('button',{name:'Back to girls'})).toBeVisible();
  await page.getByRole('button',{name:'Back to girls'}).click();await expect(page.locator('[data-catalog-source="1"]')).toBeFocused();
  await page.getByRole('button',{name:'Open carousel'}).click();await settled(page);
  await page.getByRole('button',{name:'Profile',exact:true}).click();await page.getByRole('button',{name:'Support',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});await cdp.detach();
  }finally{await context.close();}
});
