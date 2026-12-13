import {expect,test} from '@playwright/test';
import {mockApp,product,userId} from './fixtures';

test('checkout shows server methods and receipts without duplicate payment actions',async({context,page})=>{
 await context.addInitScript(()=>{window.open=()=>null;});
 await mockApp(context,{chats:0,authMethods:['email']});
 let methods=['test-a'],nextStatus='pending',review=false,attempts=0,selected='';
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[{...product,providers:methods}],providers:methods,pricing_requires_chat:true}}));
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='POST'){attempts++;selected=r.request().postDataJSON().provider;}
  return r.fulfill({json:{purchase_id:'10000000-0000-4000-8000-000000000003',status:nextStatus,sku:product.sku,kind:'subscription',provider:selected,price:{amount:'10',currency:'USD'},
   checkout_url:'https://provider.example.test/pay',media_id:null,review_required:review,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'}});
 });
 const open=async()=>{await page.goto('/#profile');await page.getByRole('button',{name:/^Access & Credits/}).click();await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();await page.getByRole('button',{name:/Base/}).click();};
 await open();const sheet=page.getByRole('dialog');
 await expect(sheet.getByRole('radio',{name:/^test-a/})).toBeChecked();await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);
 methods=[];await page.reload();await open();await expect(sheet.getByText(/no available payment method/)).toBeVisible();await expect(sheet.getByRole('button',{name:'Continue to payment'})).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);methods=['test-a','test-b'];await page.reload();await open();
 await page.setViewportSize({width:390,height:640});
 await sheet.getByRole('radio',{name:/^test-a/}).focus();
 await page.keyboard.press('ArrowRight');
 await expect(sheet.getByRole('radio',{name:/^test-b/})).toBeChecked();
 if(process.env.MP_DESIGN_EVIDENCE)await page.screenshot({path:process.env.MP_DESIGN_EVIDENCE+'/purchase-mobile.png'});
 await sheet.getByRole('button',{name:'Continue to payment'}).click();
 await expect(sheet.getByText('Awaiting payment')).toBeVisible();expect(selected).toBe('test-b');expect(attempts).toBe(1);
 await expect(sheet.getByRole('link',{name:/Open checkout/})).toHaveAttribute('href','https://provider.example.test/pay');
 await sheet.getByRole('button',{name:'Back',exact:true}).click();
 const offer=sheet.getByRole('button',{name:/Base/});
 await expect(offer).toBeFocused();
 await offer.press('Enter');
 await expect(sheet.getByText('Awaiting payment')).toBeVisible();
 expect(attempts).toBe(1);
 for(const [status,label,needsReview] of [['paid','Payment received',false],['fulfillment_pending','Completing your purchase…',false],['expired','Checkout expired',false],['failed','Purchase did not complete',false],['fulfilled','This payment needs support review.',true],['fulfilled','You’re all set',false]] as const){
  if(needsReview)await page.setViewportSize({width:690,height:430});
  nextStatus=status;review=needsReview;await page.reload();await open();
  if(status==='fulfilled'&&!needsReview)await expect(sheet.getByRole('heading',{name:label})).toBeVisible();else await expect(sheet.getByRole('status')).toContainText(label);
  if(needsReview){await expect(sheet.getByText('Completed',{exact:true})).toHaveCount(0);await expect(sheet.getByRole('link',{name:/Open checkout/})).toHaveCount(0);}
  await expect(sheet.getByRole('button',{name:'Continue to payment'})).toHaveCount(0);expect(attempts).toBe(1);
 }
});

test('profile displays the authorized Full renewal and keeps a lower tier hidden',async({context,page})=>{
 await mockApp(context,{chats:0,authMethods:['email']});
 const full={...product,sku:'full',subscription_tier:'full',subscription_action:'renew',title:'Full plan',show_in_panel:false};
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[{...product,subscription_action:undefined},full],providers:['test'],pricing_requires_chat:false}}));
 const posts:object[]=[];
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='POST')posts.push(r.request().postDataJSON());
  return r.fulfill({json:{purchase_id:'renewal',status:'pending',sku:'full',provider:'test',kind:'subscription',price:product.price,checkout_url:null}});
 });
 await page.goto('/#profile');await page.getByRole('button',{name:/^Access & Credits/}).click();await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();
 await expect(page.getByRole('button',{name:/Base/})).toHaveCount(0);
 await page.getByRole('dialog').getByRole('button',{name:/^Renew Full plan/}).click();
 await page.getByRole('button',{name:'Continue to payment'}).click();
 await expect(page.getByText('Awaiting payment')).toBeVisible();
 expect(posts).toHaveLength(1);expect(posts[0]).toMatchObject({sku:'full',subscription_change:'renew'});
});

test('a saved payment method survives a change to visible methods and reuses the confirmed id',async({context,page})=>{
 await mockApp(context,{chats:0,authMethods:['email']});
 const clientMessageId='12000000-0000-4000-8000-000000000001';
 const key=`mp:purchase:${encodeURIComponent('https://gateway.test')}:${userId}:account:${product.sku}::renew`;
 await context.addInitScript(({key,clientMessageId,sku})=>localStorage.setItem(key,JSON.stringify({clientMessageId,submittedSku:sku,provider:'sbp'})),{key,clientMessageId,sku:product.sku});
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[{...product,providers:['nowpayments']}],providers:['nowpayments'],pricing_requires_chat:false}}));
 const posts:object[]=[];
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='GET')return r.fulfill({status:404,json:{error:'purchase_not_found'}});
  posts.push(r.request().postDataJSON());
  return r.fulfill({json:{purchase_id:'previous',status:'pending',sku:product.sku,provider:'sbp',kind:'subscription',price:product.price,checkout_url:null}});
 });
 await page.goto('/#profile');await page.getByRole('button',{name:/^Access & Credits/}).click();await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();await page.getByRole('button',{name:/Base/}).click();
 const sheet=page.getByRole('dialog');
 const savedMethod=sheet.getByRole('radio',{name:/^SBP/});
 await expect(savedMethod).toBeChecked();await expect(savedMethod).toBeDisabled();
 await expect(sheet.getByRole('radio',{name:/^Crypto/})).toHaveCount(0);
 expect(posts).toHaveLength(0);
 await sheet.getByRole('button',{name:'Check again'}).click();await expect(sheet.getByText('Awaiting payment')).toBeVisible();
 expect(posts).toHaveLength(1);expect(posts[0]).toMatchObject({client_message_id:clientMessageId,provider:'sbp'});
});

for(const surface of ['profile','chat'] as const){
 test(surface+' changes checkout screens in the same modal and history entry',async({context,page})=>{
  const desktop=surface==='profile';
  await page.setViewportSize(desktop?{width:1440,height:900}:{width:390,height:720});
  await mockApp(context,{chats:1,authMethods:['email']});
  await page.goto(desktop?'/#profile':'/#chats/chat1');
  const openOffers=async()=>{
   if(desktop)await page.getByRole('button',{name:/^Access & Credits/}).click();
   else{
    await page.getByRole('button',{name:'Open actions menu'}).click();
    await page.getByRole('button',{name:'Access & Credits'}).click();
   }
   await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();
  };
  const sheet=page.getByRole('dialog');
  const offer=sheet.getByRole('button',{name:/Base/});
  const confirm=sheet.getByRole('button',{name:'Continue to payment'});
  const historyEntry=()=>page.evaluate(()=>({path:history.state?.mpOverlayPath,length:history.length}));
  await openOffers();
  await expect(offer).toBeVisible();
  await expect.poll(async()=>(await historyEntry()).path?.length).toBe(1);
  const entry=await historyEntry();
  await sheet.evaluate(el=>{(el as HTMLElement).dataset.originalPopup='true';});
  if(process.env.MP_DESIGN_EVIDENCE)await page.screenshot({path:process.env.MP_DESIGN_EVIDENCE+'/offers-'+surface+'.png'});

  await offer.evaluate(el=>{
   const container=el.closest('.sheet-content')!.firstElementChild as HTMLElement;
   el.addEventListener('click',()=>{
    const start=performance.now(),samples:number[]=[];
    const sample=()=>{
     samples.push(container.getBoundingClientRect().height);
     if(performance.now()-start<400)requestAnimationFrame(sample);
     else container.dataset.heightSamples=JSON.stringify(samples);
    };
    sample();
   },{once:true});
  });
  await offer.click();
  await expect(confirm).toBeEnabled();
  const animatedContent=sheet.locator('.sheet-content > div');
  await expect(animatedContent).toHaveAttribute('data-height-samples',/^\[/);
  const samples:number[]=JSON.parse((await animatedContent.getAttribute('data-height-samples'))!);
  const first=samples[0],last=samples.at(-1)!;
  expect(last-first).toBeGreaterThan(10);
  expect(samples.some(height=>height>first+2&&height<last-2)).toBe(true);
  await expect(sheet).toHaveAccessibleName('Purchase');
  await expect(sheet.getByRole('heading',{name:'Base'})).toBeVisible();
  await expect(sheet).toHaveAttribute('data-original-popup','true');
  expect(await historyEntry()).toEqual(entry);
  const back=sheet.getByRole('button',{name:'Back',exact:true});
  await expect(back).toBeFocused();
  if(process.env.MP_DESIGN_EVIDENCE)await page.screenshot({path:process.env.MP_DESIGN_EVIDENCE+'/checkout-'+surface+'.png'});
  await back.press('Enter');
  await expect(offer).toBeFocused();
  await expect(sheet).toHaveAttribute('data-original-popup','true');
  expect(await historyEntry()).toEqual(entry);

  await offer.press('Enter');
  await expect(confirm).toBeEnabled();
  await page.evaluate(()=>history.back());
  await expect(sheet).toHaveCount(0);
  await expect.poll(async()=>(await historyEntry()).path?.length??0).toBe(0);
  expect(new URL(page.url()).hash).toBe(desktop?'#profile':'#chats/chat1');

  await openOffers();
  await offer.click();
  await expect(sheet.getByRole('button',{name:'Back',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
 });
}

for(const surface of ['profile','chat'] as const)test(surface+' focuses the offers heading when the SKU disappears',async({context,page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await mockApp(context,{chats:1,authMethods:['email']});
 let offered=true;
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:offered?[product]:[],providers:['test'],pricing_requires_chat:false}}));
 await page.goto(surface==='profile'?'/#profile':'/#chats/chat1');
 if(surface==='profile')await page.getByRole('button',{name:/^Access & Credits/}).click();
 else{
  await page.getByRole('button',{name:'Open actions menu'}).click();
  await page.getByRole('button',{name:'Access & Credits'}).click();
 }
 const sheet=page.getByRole('dialog');
 await sheet.getByRole('button',{name:/^Subscription/}).click();
 const offer=sheet.getByRole('button',{name:/Base/});
 await expect(offer).toBeVisible();
 offered=false;
 await offer.click();
 await expect(sheet.getByRole('alert')).toContainText('Could not load this offer');
 await sheet.getByRole('button',{name:'Back',exact:true}).click();
 await expect(sheet.getByRole('heading',{name:'Subscription'})).toBeFocused();
 await expect(offer).toHaveCount(0);
});
