import {resolve} from 'node:path';
import {expect,test,type BrowserContext,type Page} from '@playwright/test';
import {mockApp,product,profile} from './fixtures';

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
  if(language!=='en')for(const endpoint of ['me','auth/bootstrap'])await context.route('**/web/'+endpoint,r=>r.fulfill({json:{...profile,language,registered:true,auth_methods:['email']}}));
  const state={balance:initial,fulfilled:false,price:160,shortfall:false,reprice:false};
  const posts:Record<string,any>[]=[];
  const receipts=new Map<string,Record<string,any>>();
  await context.route('**/web/commerce/catalog*',route=>route.fulfill({json:{products:[{...basePlan,credit_price:state.price},topup],credit_topup,providers:['platega','paymentwings'],pricing_requires_chat:false}}));
  await context.route('**/web/commerce/entitlements',route=>route.fulfill({json:{subscription_sku:null,subscription_until:null,balances:{},credit_eligible:eligible,credit_hold:hold,credit_balance:state.balance}}));
  await context.route('**/web/commerce/purchases**',route=>{
    const req=route.request();
    if(req.method()==='POST'){
      const data=req.postDataJSON();posts.push(data);
      if(state.shortfall){state.shortfall=false;state.balance=10;return route.fulfill({status:402,json:{error:'insufficient_credits',details:{required:160,current:10,shortfall:150}}});}
      if(state.reprice){state.reprice=false;state.price=165;return route.fulfill({status:409,json:{error:'price_changed'}});}
      const isTopup=data.sku===topup.sku,id=isTopup?'topup-id':'action-id',paid=data.settlement==='credits';
      const receipt={purchase_id:id,status:paid?'fulfilled':'pending',sku:data.sku,provider:paid?'credits':data.provider,price:data.expected_price,kind:isTopup?'credit_topup':'subscription',settlement:data.settlement,
        checkout_url:paid?null:'https://external.example.test/pay',media_id:null,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
      if(paid)state.balance-=Number(data.expected_price.amount);
      receipts.set(id,receipt);return route.fulfill({json:receipt,status:202});
    }
    const receipt=receipts.get(new URL(req.url()).pathname.split('/').at(-1)!);
    if(!receipt)return route.fulfill({status:404,json:{error:'not_found'}});
    if(receipt.kind==='credit_topup'&&state.fulfilled&&receipt.status!=='fulfilled'){
      receipt.status='fulfilled';receipt.base_credits=500;receipt.bonus_credits=0;state.balance+=500;
    }
    return route.fulfill({json:receipt});
  });
  return {state,posts};
}
async function openPlan(page:Page){
  await page.goto('/#profile');await page.getByRole('button',{name:/^Access & Credits/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();
  await page.getByRole('button',{name:/Base/}).click();return page.getByRole('dialog');
}

test('top-up keeps the origin separate, recovers after reload, and requires a second confirmation',async({context,page})=>{
  const {state,posts}=await setup(context,10);
  await page.setViewportSize({width:390,height:720});
  const sheet=await openPlan(page);
  await expect(sheet.getByText('Additional credits needed: 150.')).toBeVisible();
  await sheet.getByRole('button',{name:'Top up credits'}).click();
  await expect(sheet.getByRole('button',{name:/550 CRD.*bonus credits/})).toBeVisible();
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
  await expect(sheet.getByRole('link',{name:/Open checkout/})).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({sku:'credit_topup',settlement:'external',provider:'paymentwings',topup_mode:'custom',topup_payment:{amount:'5.00',currency:'USD'},expected_bonus_credits:0,expected_price:{amount:'5.00',currency:'USD'}});
  state.fulfilled=true;
  await page.reload();
  await expect(sheet.getByRole('heading',{name:'Balance topped up'})).toBeVisible();
  await sheet.getByRole('button',{name:'Continue'}).click();
  await expect(sheet.getByRole('heading',{name:'Base',exact:true})).toBeVisible();
  await expect(sheet.getByText('160 CRD',{exact:true})).toBeVisible();
  expect(posts).toHaveLength(1);
  await sheet.getByRole('button',{name:'Pay 160 CRD'}).click();
  await expect(sheet.getByRole('heading',{name:'You’re all set'})).toBeVisible();
  expect(posts).toHaveLength(2);expect(posts[1]).toMatchObject({sku:product.sku,settlement:'credits',expected_price:{amount:'160',currency:'CRD'}});
  expect(posts[1]).not.toHaveProperty('provider');expect(posts[1].client_message_id).not.toEqual(posts[0].client_message_id);
});

test('a server shortfall and a new quote both require new confirmation',async({context,page})=>{
  const {state,posts}=await setup(context,170);const sheet=await openPlan(page);state.reprice=true;
  await sheet.getByRole('button',{name:'Pay 160 CRD'}).click();
  await expect(sheet.getByText('165 CRD',{exact:true})).toBeVisible();expect(posts).toHaveLength(1);
  state.shortfall=true;await sheet.getByRole('button',{name:'Pay 165 CRD'}).click();
  await expect(sheet.getByRole('button',{name:'Top up credits'})).toBeVisible();expect(posts).toHaveLength(2);
  expect(posts[0].client_message_id).not.toBe(posts[1].client_message_id);
});

for(const locale of ['ar','ru'] as const)test(locale+' top-up uses the current language and layout',async({context,page})=>{
  await setup(context,50,true,false,locale);
  await page.setViewportSize(locale==='ar'?{width:390,height:720}:{width:1280,height:900});
  await page.goto('/#profile');
  await page.getByRole('button',{name:locale==='ar'?/الوصول والنقاط/:/Доступ и кредиты/}).click();
  const sheet=page.getByRole('dialog');
  await sheet.getByRole('button',{name:locale==='ar'?/شحن النقاط/:/Пополнить кредиты/}).click();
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

for(const mode of ['guest','hold','external','held external','guest external'] as const)test(mode+' checkout shows only permitted actions',async({context,page})=>{
  const {posts}=await setup(context,200,!mode.startsWith('guest'),mode.startsWith('hold')||mode.startsWith('held'));const sheet=await openPlan(page);
  if(mode==='guest'){
    await sheet.getByRole('button',{name:'Pay 160 CRD'}).click();
    await expect(sheet.getByRole('heading',{name:'Create your account'})).toBeVisible();
    await expect(sheet.getByRole('button',{name:/Email/}).last()).toBeVisible();
    await sheet.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(sheet.getByRole('button',{name:'Pay 160 CRD'})).toBeEnabled();
  }else if(mode==='hold'){
    await expect(sheet.getByRole('alert')).toContainText('on hold');await expect(sheet.getByRole('button',{name:'Confirm purchase'})).toHaveCount(0);
  }else{
    await sheet.getByText('Pay directly',{exact:true}).click();
    await expect(sheet.getByRole('radio',{name:/SBP/})).toBeVisible();
    await expect(sheet.getByRole('radio',{name:/20 ₽/})).toBeVisible();
    await sheet.getByRole('button',{name:'Confirm purchase'}).click();
    if(mode.startsWith('guest'))await expect(sheet.getByRole('heading',{name:'Create your account'})).toBeVisible();
    else {
      await expect(sheet.getByText('Awaiting payment')).toBeVisible();
      expect(posts[0]).toMatchObject({settlement:'external',provider:'platega',expected_price:{amount:'20.00',currency:'RUB'}});
    }
  }
  expect(posts).toHaveLength(mode.includes('external')&&!mode.startsWith('guest')?1:0);
});

