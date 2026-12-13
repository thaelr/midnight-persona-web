import {resolve} from 'node:path';
import {expect,test,type BrowserContext,type Page} from '@playwright/test';
import type {components} from '../../src/lib/generated-api';
import {chat,mockApp,product,profile} from './fixtures';

const basePlan={...product,credit_price:160,settlement_methods:['credits','external'],providers:['platega'],external_prices:{platega:{amount:'20.00',currency:'RUB'}}};
const topup={...product,sku:'credit_topup',title:'Credit top-up',kind:'credit_topup',price:null,providers:['platega','paymentwings'],settlement_methods:['external']};
const credit_topup={sku:topup.sku,min_base:100,max_base:5000,registration_reward:200,quotes:{
  platega:{currency:'RUB',unit_minor:80,minor_digits:2,custom_rounding:'ceil_major',checkout_modes:['package','custom'],min_payment:{amount:'99',currency:'RUB'},max_payment:{amount:'4000',currency:'RUB'},
    packages:[{base_credits:500,bonus_credits:50,total_credits:550,price:{amount:'399',currency:'RUB'}}]},
  paymentwings:{currency:'USD',unit_minor:1,minor_digits:2,custom_rounding:'none',checkout_modes:['package','custom'],min_payment:{amount:'4.99',currency:'USD'},max_payment:{amount:'50',currency:'USD'},
    packages:[{base_credits:500,bonus_credits:50,total_credits:550,price:{amount:'4.99',currency:'USD'}}]},
}};
async function setup(context:BrowserContext,initial:number,eligible=true,hold=false,language='en'){
  await mockApp(context,{chats:0,authMethods:eligible?['email']:[],language});
  for(const endpoint of ['me','auth/bootstrap'])await context.route('**/web/'+endpoint,r=>{
    const updated=r.request().postDataJSON()?.language;
    if(updated)language=updated;
    return r.fulfill({json:{...profile,language,registered:eligible,auth_methods:eligible?['email']:[]}});
  });
  const state={balance:initial,paidTopups:new Set<string>(),price:160,shortfall:false,reprice:false,
    priceReference:undefined as components['schemas']['Catalog']['credit_price_reference'],
    bonus:50,loseResponse:false,hideClientLookup:false,delayResponse:undefined as Promise<void>|undefined};
  const posts:Record<string,any>[]=[];
  const receipts=new Map<string,Record<string,any>>();
  const ordersByClient=new Map<string,string>();
  await context.route('https://external.example.test/pay',route=>route.fulfill({body:'Provider checkout'}));
  await context.route('**/web/commerce/catalog*',route=>{
    const card=credit_topup.quotes.paymentwings;
    const packages=card.packages.map(pack=>({...pack,bonus_credits:state.bonus,total_credits:pack.base_credits+state.bonus}));
    return route.fulfill({json:{products:[{...basePlan,credit_price:state.price},topup],credit_price_reference:state.priceReference,
      credit_topup:{...credit_topup,quotes:{...credit_topup.quotes,paymentwings:{...card,packages}}},providers:['platega','paymentwings'],pricing_requires_chat:false}});
  });
  await context.route('**/web/commerce/entitlements',route=>route.fulfill({json:{subscription_sku:null,subscription_until:null,balances:{},credit_eligible:eligible,credit_hold:hold,credit_balance:state.balance}}));
  await context.route('**/web/commerce/purchases**',async route=>{
    const req=route.request();
    if(req.method()==='POST'){
      const data=req.postDataJSON();posts.push(data);
      if(state.shortfall){state.shortfall=false;state.balance=10;return route.fulfill({status:402,json:{error:'insufficient_credits',details:{required:160,current:10,shortfall:150}}});}
      if(state.reprice){state.reprice=false;state.price=165;return route.fulfill({status:409,json:{error:'price_changed'}});}
      const existing=ordersByClient.get(data.client_message_id);
      if(existing)return route.fulfill({json:receipts.get(existing),status:202});
      const isTopup=data.sku===topup.sku,id='order-'+(ordersByClient.size+1),paid=data.settlement==='credits';
      const receipt={purchase_id:id,status:paid?'fulfilled':'pending',sku:data.sku,provider:paid?'credits':data.provider,price:data.expected_price,kind:isTopup?'credit_topup':'subscription',settlement:data.settlement,
        checkout_url:paid?null:'https://external.example.test/pay',media_id:null,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
      if(paid)state.balance-=Number(data.expected_price.amount);
      receipts.set(id,receipt);ordersByClient.set(data.client_message_id,id);
      await state.delayResponse;
      if(state.loseResponse){state.loseResponse=false;return route.abort('connectionreset');}
      return route.fulfill({json:receipt,status:202});
    }
    const url=new URL(req.url());
    const client=url.searchParams.get('client_message_id');
    const id=client?(state.hideClientLookup?undefined:ordersByClient.get(client)):url.pathname.split('/').at(-1);
    const receipt=id?receipts.get(id):undefined;
    if(!receipt)return route.fulfill({status:404,json:{error:'not_found'}});
    if(state.paidTopups.has(receipt.purchase_id)&&receipt.status!=='fulfilled'){
      receipt.status='fulfilled';receipt.base_credits=500;receipt.bonus_credits=0;state.balance+=500;
    }
    return route.fulfill({json:receipt});
  });
  return {state,posts,ordersByClient};
}
async function openPlan(page:Page){
  await page.goto('/#profile');await page.getByRole('button',{name:/^Access & Credits/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();
  await page.getByRole('button',{name:/Base/}).click();return page.getByRole('dialog');
}

for(const mobile of [false,true]){
  test.describe(mobile?'mobile RTL':'desktop',()=>{
    test.use(mobile?{viewport:{width:360,height:720},isMobile:true,hasTouch:true,reducedMotion:'reduce'}:{viewport:{width:1200,height:800}});
    test('CRD price reference works within Access & Credits',async({context,page})=>{
      const {state,posts}=await setup(context,123,true,false,mobile?'ar':'en');
      const reference={photo_unlock:40,fast_scene_skip:120,video_unlock:160,scene_unlock:mobile?null:250,video_pass:400};
      if(mobile)state.priceReference=reference;
      await page.goto('/#profile');
      const access=page.getByRole('button',{name:mobile?/^المزايا والرصيد/:/^Access & Credits/});
      await access.click();
      const sheet=page.getByRole('dialog',{name:mobile?'المزايا والرصيد':'Access & Credits',exact:true});
      const title=mobile?'السعر':'Price';
      const trigger=sheet.getByRole('button',{name:title,exact:true});
      const popup=page.getByRole('dialog',{name:title,exact:true});
      const balance=sheet.locator('.modal-amount');
      if(!mobile){
        await expect(balance).toHaveText('123 CRD');
        await expect(trigger).toHaveCount(0);
        await sheet.getByRole('button',{name:'Close',exact:true}).click();
        await expect(sheet).toBeHidden();
        state.priceReference=reference;
        await page.reload();
        await access.click();
      }
      await expect(trigger).toBeVisible();
      const before=await balance.boundingBox();
      const historyLength=await page.evaluate(()=>history.length);
      if(mobile)await trigger.tap();
      else await trigger.hover();
      await expect(popup).toBeVisible();
      const format=new Intl.NumberFormat(mobile?'ar':'en');
      await expect(popup.locator('dd')).toHaveText((mobile?[40,120,160,400]:[40,120,160,250,400]).map(amount=>format.format(amount)+' CRD'));
      await expect(popup.locator('dt')).toHaveText(mobile
        ?['فتح الصورة','تخطي المداعبة','تحريك الصورة','فتح المحادثة مع الفيديوهات']
        :['Unlock photo','Skip foreplay','Animate photo','Unlock chat','Unlock chat with videos']);
      expect(await balance.boundingBox()).toEqual(before);
      expect(await page.evaluate(()=>history.length)).toBe(historyLength);
      const box=(await popup.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x+box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      if(mobile){
        await expect(page.locator('html')).toHaveAttribute('dir','rtl');
        const label=(await popup.locator('dt').first().boundingBox())!;
        const price=(await popup.locator('dd').first().boundingBox())!;
        expect(price.x+price.width).toBeLessThan(label.x);
        await trigger.tap();
        await expect(popup).toBeHidden();
        await trigger.tap();
      }else{
        await popup.hover();
        await expect(popup).toBeVisible();
        await sheet.getByRole('heading',{name:'Access & Credits'}).hover();
        await expect(popup).toBeHidden();
        await trigger.focus();
        await trigger.press('Enter');
        await expect(popup).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(popup).toBeHidden();
        await expect(sheet).toBeVisible();
        await expect(trigger).toBeFocused();
        await trigger.press('Enter');
      }
      await expect(popup).toBeVisible();
      await sheet.getByRole('heading',{name:mobile?'المزايا والرصيد':'Access & Credits'}).click();
      await expect(popup).toBeHidden();
      await expect(sheet).toBeVisible();
      if(mobile)await trigger.tap();
      else await trigger.press('Enter');
      await expect(popup).toBeVisible();
      if(mobile)await page.touchscreen.tap(12,12);
      else await page.mouse.click(12,12);
      await expect(popup).toBeHidden();
      await expect(sheet).toBeVisible();
      if(mobile)await trigger.tap();
      else await trigger.press('Enter');
      await expect(popup).toBeVisible();
      await sheet.getByRole('button',{name:mobile?'إغلاق':'Close',exact:true}).click();
      await expect(popup).toBeHidden();
      await expect(sheet).toBeHidden();
      expect(posts).toHaveLength(0);
    });
  });
}

test('reopened top-ups use fresh tariffs and a fresh order while the old order can still settle',async({context,page})=>{
  const {state,posts,ordersByClient}=await setup(context,10);
  await context.addInitScript(()=>{window.open=()=>null;});
  await page.setViewportSize({width:390,height:720});
  const sheet=await openPlan(page);
  await expect(sheet.getByText('You need 150 more CRD')).toBeVisible();
  await sheet.getByRole('button',{name:'Top up'}).click();
  await expect(sheet.getByRole('button',{name:/550 CRD.*Includes 50 bonus credits/})).toBeVisible();
  await sheet.getByRole('button',{name:'Custom amount'}).click();
  await sheet.getByText('Bank card',{exact:true}).click();
  await expect(sheet.getByRole('radio',{name:/Bank card/})).toBeChecked();
  const amount=sheet.getByLabel(/Payment amount/);
  const confirm=sheet.getByRole('button',{name:'Continue to payment'});
  await amount.fill('4.98');
  await expect(confirm).toBeDisabled();
  await amount.fill('51');
  await expect(confirm).toBeDisabled();
  await amount.fill('5.00');
  await expect(sheet.getByText('500 CRD',{exact:true})).toBeVisible();
  await confirm.click();
  const checkoutLink=sheet.getByRole('link',{name:/Open checkout/});
  await expect(checkoutLink).toHaveAttribute('href','https://external.example.test/pay');
  await expect(checkoutLink).toHaveAttribute('rel',/noopener.*noreferrer/);
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({sku:'credit_topup',settlement:'external',provider:'paymentwings',topup_mode:'custom',topup_payment:{amount:'5.00',currency:'USD'},expected_bonus_credits:0,expected_price:{amount:'5.00',currency:'USD'}});
  await sheet.getByRole('button',{name:'Close',exact:true}).click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button',{name:/^Language/}).click();
  await page.getByRole('button',{name:'Русский',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('lang','ru');
  state.bonus=75;
  await page.reload();
  const access=page.getByRole('button',{name:/^Доступ и баланс/});
  await expect(access).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await access.click();
  await sheet.getByRole('button',{name:'Пополнить баланс'}).click();
  await sheet.getByRole('button',{name:/575 CRD/}).click();
  await sheet.getByText('Банковская карта',{exact:true}).click();
  await expect(sheet.getByText('Включая 75 бонусных',{exact:true})).toBeVisible();
  await sheet.getByRole('button',{name:'Перейти к оплате'}).click();
  await expect(sheet.locator('a[href="https://external.example.test/pay"]')).toBeVisible();
  expect(ordersByClient.size).toBe(2);
  expect(posts[1]).toMatchObject({topup_mode:'package',expected_bonus_credits:75});
  expect(posts[1].client_message_id).not.toEqual(posts[0].client_message_id);
  await sheet.getByRole('button',{name:'Закрыть',exact:true}).click();
  state.paidTopups.add(ordersByClient.get(posts[0].client_message_id)!);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(access).toContainText('510');
  await page.getByRole('button',{name:/^Язык/}).click();
  await page.getByRole('button',{name:'English',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await openPlan(page);
  await expect(sheet.getByText('160 CRD',{exact:true})).toBeVisible();
  expect(posts).toHaveLength(2);
  await sheet.getByRole('button',{name:'Pay 160 CRD'}).click();
  await expect(sheet.getByRole('heading',{name:'You’re all set'})).toBeVisible();
  expect(posts).toHaveLength(3);expect(posts[2]).toMatchObject({sku:product.sku,settlement:'credits',expected_price:{amount:'160',currency:'CRD'}});
  expect(posts[2]).not.toHaveProperty('provider');
});

test('one confirmation opens the provider and closes the purchase sheet',async({context,page})=>{
  const {posts}=await setup(context,200);
  const sheet=await openPlan(page);
  await sheet.getByText('Pay directly',{exact:true}).click();
  const nextPage=context.waitForEvent('page');
  await sheet.getByRole('button',{name:'Continue to payment'}).click();
  const checkout=await nextPage;
  await expect(checkout).toHaveURL('https://external.example.test/pay');
  expect(await checkout.evaluate(()=>window.opener===null)).toBe(true);
  await expect(sheet).toHaveCount(0);
  expect(posts).toHaveLength(1);
});

test('double confirmation and retry after a lost response reuse the same top-up order',async({context,page})=>{
  const {state,posts,ordersByClient}=await setup(context,200);
  await context.addInitScript(()=>{window.open=()=>null;});
  await page.goto('/#profile');
  await page.getByRole('button',{name:/^Access & Credits/}).click();
  const sheet=page.getByRole('dialog');
  await sheet.getByRole('button',{name:'Top up'}).click();
  await sheet.getByRole('button',{name:/550 CRD.*Includes 50 bonus credits/}).click();
  state.loseResponse=true;
  state.hideClientLookup=true;
  await sheet.getByRole('button',{name:'Continue to payment'}).evaluate(button=>{
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  const retry=sheet.getByRole('button',{name:'Check again'});
  await expect(retry).toBeVisible();
  expect(posts).toHaveLength(1);
  await retry.click();
  await expect(sheet.getByRole('link',{name:/Open checkout/})).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1].client_message_id).toBe(posts[0].client_message_id);
  expect(ordersByClient.size).toBe(1);
});

test('closing a checkout while the provider response is pending leaves the checkout unopened',async({context,page})=>{
  const {state,posts}=await setup(context,200);
  let release=()=>{};
  state.delayResponse=new Promise<void>(resolve=>{release=resolve;});
  const sheet=await openPlan(page);
  await sheet.getByText('Pay directly',{exact:true}).click();
  const nextPage=context.waitForEvent('page');
  await sheet.getByRole('button',{name:'Continue to payment'}).click();
  const checkout=await nextPage;
  let providerOpened=false;
  checkout.on('framenavigated',frame=>{if(frame.url().startsWith('https://external.example.test/'))providerOpened=true;});
  await expect.poll(()=>posts.length).toBe(1);
  await expect(sheet.getByRole('button',{name:'Preparing checkout…'})).toBeDisabled();
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/web/commerce/purchases'));
  await sheet.getByRole('button',{name:'Close',exact:true}).click();
  release();
  await response;
  await expect.poll(()=>checkout.isClosed()).toBe(true);
  expect(providerOpened).toBe(false);
  await expect(sheet).toHaveCount(0);
});

test('a server shortfall and a new quote both require new confirmation',async({context,page})=>{
  const {state,posts}=await setup(context,170);const sheet=await openPlan(page);state.reprice=true;
  await sheet.getByRole('button',{name:'Pay 160 CRD'}).click();
  await expect(sheet.getByText('165 CRD',{exact:true})).toBeVisible();expect(posts).toHaveLength(1);
  state.shortfall=true;await sheet.getByRole('button',{name:'Pay 165 CRD'}).click();
  await expect(sheet.getByRole('button',{name:'Top up'})).toBeVisible();expect(posts).toHaveLength(2);
  expect(posts[0].client_message_id).not.toBe(posts[1].client_message_id);
});

for(const locale of ['ar','ru'] as const)test(locale+' top-up uses the current language and layout',async({context,page})=>{
  await setup(context,50,true,false,locale);
  await page.setViewportSize(locale==='ar'?{width:390,height:720}:{width:1280,height:900});
  await page.goto('/#profile');
  await page.getByRole('button',{name:locale==='ar'?/المزايا والرصيد/:/Доступ и баланс/}).click();
  const sheet=page.getByRole('dialog');
  await sheet.getByRole('button',{name:locale==='ar'?/شحن الرصيد/:/Пополнить баланс/}).click();
  await expect(sheet.getByRole('button',{name:/CRD/}).first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir',locale==='ar'?'rtl':'ltr');
  expect(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  const output=process.env.MP_CREDIT_BROWSER_EVIDENCE;
  if(output)await page.screenshot({path:resolve(output,'credits-topup-'+locale+'.png')});
});

for(const gift of [false,true])test(gift?'a concrete feature gift stays free':'a credit-only action keeps its context and never offers fiat checkout',async({context,page})=>{
  await mockApp(context,{chats:1,authMethods:['email']});
  const action={...product,sku:'fixture-skip',title:'Skip scene',kind:'feature',feature_key:'fast_scene_skip',providers:[],
    price:{amount:'999',currency:'RUB'},settlement_methods:['credits'],credit_price:35,requires_chat:true,scene_session_id:'scene1',free_available:gift};
  await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[action,topup],credit_topup,providers:['platega'],pricing_requires_chat:false}}));
  await context.route('**/web/commerce/entitlements',r=>r.fulfill({json:{subscription_sku:null,subscription_until:null,balances:{},credit_eligible:true,credit_hold:false,credit_balance:50}}));
  const bodies:Record<string,unknown>[]=[];
  await context.route('**/web/commerce/purchases**',r=>{
    if(r.request().method()==='POST')bodies.push(r.request().postDataJSON());
    return r.fulfill({json:gift?{available:true,fulfilled:true,feature_key:'fast_scene_skip'}:
      {purchase_id:'skip-id',kind:'feature',sku:action.sku,status:'fulfillment_pending',provider:'credits',settlement:'credits',price:{amount:'35',currency:'CRD'},checkout_url:null}});
  });
  await page.goto('/#chats/chat1');await page.getByRole('button',{name:'Open actions menu'}).click();
  await page.getByRole('button',{name:'Access & Credits'}).click();
  const sheet=page.getByRole('dialog');await sheet.getByRole('button',{name:/Skip scene/}).click();
  await expect.poll(()=>bodies.length).toBe(1);
  await expect(sheet.getByRole('radio')).toHaveCount(0);await expect(sheet.getByText(/RUB/)).toHaveCount(0);
  if(gift){expect(bodies[0]).not.toHaveProperty('settlement');}
  else{
    expect(bodies[0]).toMatchObject({settlement:'credits',expected_scene_session_id:'scene1',expected_price:{amount:'35',currency:'CRD'}});
  }
  expect(bodies).toHaveLength(1);expect(bodies[0]).not.toHaveProperty('provider');
});

test('the opening Fast panel confirms a scene skip and retains the appropriate action after reload and a scene change',async({context,page})=>{
  await mockApp(context,{chats:1,authMethods:['email']});
  let scene='scene1',mode:'fast'|'roleplay'='fast';
  const at='2026-02-01T00:00:00Z';
  await page.setViewportSize({width:1280,height:1450});
  const openingId='10000000-0000-4000-8000-000000000101';
  const laterId='10000000-0000-4000-8000-000000000102';
  const messages=()=>[openingId,laterId].map((media_id,index)=>({
    id:index?'later-photo':'opening-photo',role:'assistant',source:'web',text:'',
    scene_session_id:scene,turn_no:index,created_at:at,media_kind:'photo',media_id,
    ...(index?{}:{opening_part:'photo'}),photo_url:'https://gateway.test/neutral.svg?photo='+media_id,
  }));
  await context.route('**/web/chats',r=>r.fulfill({json:{chats:[{...chat(1),scene_session_id:scene,scene_mode:mode}]}}));
  await context.route('**/web/chats/chat1/messages?*',r=>r.fulfill({json:{
    scene_session_id:scene,messages:messages(),event_cursor:scene.slice(-1),next_before:null,quick_replies:null,
  }}));
  await context.route('**/web/chats/chat1/media',r=>r.fulfill({json:{
    media:messages().map(row=>({media_id:row.media_id,media_kind:'photo',scene_session_id:scene,
      unlocked:true,photo_url:row.photo_url,created_at:at})),video_deliveries:[],
  }}));
  await context.route('**/web/chats/chat1/events?*',r=>{
    const after=new URL(r.request().url()).searchParams.get('after');
    const cursor=scene.slice(-1);
    return r.fulfill({json:{cursor,operations:[],events:scene!=='scene1'&&after!==cursor?
      [{type:'scene',cursor,created_at:at,data:{scene_session_id:scene,scene_mode:mode,character_i:1,turn_no:0,scene_turn_no:0}}]:[]}});
  });
  await context.route('**/web/chats/chat1/reset',r=>{
    expect(r.request().postDataJSON().scene_mode).toBe('fast');
    scene='scene2';
    return r.fulfill({json:{operation_id:'reset-test',event_id:'reset-test',action:'reset',chat_code:'chat1',status:'completed'}});
  });
  const sku='fixture-opening-skip';
  const offer=(feature_key:string,sku:string,scene_session_id:string)=>({
    ...product,sku,feature_key,kind:'feature',requires_chat:true,scene_session_id,
    settlement_methods:['credits'],providers:[],credit_price:35,free_available:false,
  });
  await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{
    products:[offer('scene_unlock','fixture-unlock',scene),
      { ...offer('fast_scene_skip',sku,mode==='fast'?scene:'scene2'),show_in_panel:false },topup],
    credit_topup,providers:['platega'],pricing_requires_chat:false,
  }}));
  await context.route('**/web/commerce/entitlements',r=>r.fulfill({json:{
    subscription_sku:null,subscription_until:null,balances:{},credit_eligible:true,credit_hold:false,credit_balance:50,
  }}));
  const bodies:Record<string,unknown>[]=[];
  await context.route('**/web/commerce/purchases**',r=>{
    if(r.request().method()==='POST')bodies.push(r.request().postDataJSON());
    return r.fulfill({json:{purchase_id:'skip-id',kind:'feature',sku,status:'fulfillment_pending',provider:'credits',
      settlement:'credits',price:{amount:'35',currency:'CRD'},checkout_url:null}});
  });
  await page.goto('/#chats/chat1');
  const opening=page.locator('[data-chat-photo-message="opening-photo"]');
  const later=page.locator('[data-chat-photo-message="later-photo"]');
  const skip=opening.getByRole('button',{name:'Skip foreplay',exact:true});
  const unlock='Chat access';
  await opening.scrollIntoViewIfNeeded();
  await expect(skip).toBeVisible();
  await expect(opening.locator('.chat-media-actions > .panel-action-hidden')).toHaveCount(0);
  await expect(opening.getByText('35 CRD',{exact:false})).toHaveCount(0);
  await expect(opening.getByRole('button',{name:unlock})).toHaveCount(0);
  await later.scrollIntoViewIfNeeded();
  await expect(later.getByRole('button',{name:unlock})).toBeVisible();
  await expect(later.getByRole('button',{name:'Skip foreplay'})).toHaveCount(0);
  await skip.hover();
  await expect(skip.locator('.panel-flame')).toHaveCSS('opacity','1');
  await skip.click();
  const confirm=opening.getByRole('button',{name:'Pay 35 CRD'});
  await expect(confirm).toBeVisible();
  expect(bodies).toHaveLength(0);
  await opening.getByRole('button',{name:'Cancel'}).click();
  await expect(skip).toBeFocused();

  await page.reload();
  await opening.scrollIntoViewIfNeeded();
  await expect(skip).toBeVisible();
  await expect(confirm).toHaveCount(0);

  await page.getByRole('button',{name:'Open actions menu'}).click();
  await page.getByRole('button',{name:'New scene',exact:true}).click();
  await page.getByRole('dialog',{name:'A new scene'}).getByRole('button',{name:'Turn up the heat'}).click();
  await expect(page.locator('[data-chat-turn="opening-scene2"]')).toBeAttached();
  await opening.scrollIntoViewIfNeeded();
  await expect(skip).toBeVisible();
  await skip.click();
  await confirm.click();
  await expect.poll(()=>bodies.length).toBe(1);
  expect(bodies[0]).toMatchObject({sku,chat_code:'chat1',settlement:'credits',expected_scene_session_id:'scene2',
    expected_price:{amount:'35',currency:'CRD'}});

  scene='scene3';mode='roleplay';
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.locator('[data-chat-turn="opening-scene3"]')).toBeAttached();
  await opening.scrollIntoViewIfNeeded();
  await expect(opening.getByRole('button',{name:unlock})).toBeVisible();
  await later.scrollIntoViewIfNeeded();
  await expect(later.getByRole('button',{name:unlock})).toBeVisible();
  await expect(page.getByRole('button',{name:'Skip foreplay'})).toHaveCount(0);
});

for(const mode of ['guest','hold','external','held external','guest external'] as const)test(mode+' checkout shows only permitted actions',async({context,page})=>{
  await context.addInitScript(()=>{window.open=()=>null;});
  const {posts}=await setup(context,200,!mode.startsWith('guest'),mode.startsWith('hold')||mode.startsWith('held'));const sheet=await openPlan(page);
  if(mode==='guest'){
    await sheet.getByRole('button',{name:'Pay 160 CRD'}).click();
    await expect(sheet.getByRole('heading',{name:'Create your account'})).toBeVisible();
    await expect(sheet.getByRole('button',{name:/Email/}).last()).toBeVisible();
    await sheet.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(sheet.getByRole('button',{name:'Pay 160 CRD'})).toBeEnabled();
  }else if(mode==='hold'){
    await expect(sheet.getByRole('alert')).toContainText('on hold');await expect(sheet.getByRole('button',{name:'Continue to payment'})).toHaveCount(0);
  }else{
    await sheet.getByText('Pay directly',{exact:true}).click();
    await expect(sheet.getByRole('radio',{name:/SBP/})).toBeVisible();
    await expect(sheet.getByRole('radio',{name:/20 ₽/})).toBeVisible();
    await sheet.getByRole('button',{name:'Continue to payment'}).click();
    if(mode.startsWith('guest'))await expect(sheet.getByRole('heading',{name:'Create your account'})).toBeVisible();
    else {
      await expect(sheet.getByText('Awaiting payment')).toBeVisible();
      expect(posts[0]).toMatchObject({settlement:'external',provider:'platega',expected_price:{amount:'20.00',currency:'RUB'}});
    }
  }
  expect(posts).toHaveLength(mode.includes('external')&&!mode.startsWith('guest')?1:0);
});

