import {expect,test} from '@playwright/test';
import {mockApp,product,userId} from './fixtures';

test('checkout shows server methods and receipts without duplicate payment actions',async({context,page})=>{
 await mockApp(context,{chats:0});
 let methods=['test-a'],nextStatus='pending',review=false,attempts=0,selected='';
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[{...product,providers:methods}],providers:methods,pricing_requires_chat:true}}));
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='POST'){attempts++;selected=r.request().postDataJSON().provider;}
  return r.fulfill({json:{purchase_id:'10000000-0000-4000-8000-000000000003',status:nextStatus,sku:product.sku,kind:'subscription',provider:selected,price:{amount:'10',currency:'USD'},
   checkout_url:'https://provider.example.test/pay',media_id:null,review_required:review,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'}});
 });
 const open=async()=>{await page.goto('/#profile');await page.getByRole('button',{name:/^Subscription/}).click();await page.getByRole('button',{name:/Base/}).click();};
 await open();let sheet=page.getByRole('dialog');await expect(sheet.getByRole('combobox')).toHaveCount(0);
 await expect(sheet.getByText('test-a',{exact:true})).toBeVisible();await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);
 methods=[];await page.reload();await open();await expect(sheet.getByText(/no available payment method/)).toBeVisible();await expect(sheet.getByRole('button',{name:'Confirm purchase'})).toHaveCount(0);
 await page.keyboard.press('Escape');await expect(sheet).toHaveCount(0);methods=['test-a','test-b'];await page.reload();await open();
 await page.setViewportSize({width:390,height:640});
 await sheet.getByRole('combobox').selectOption('test-b');
 if(process.env.MP_DESIGN_EVIDENCE)await page.screenshot({path:process.env.MP_DESIGN_EVIDENCE+'/purchase-mobile.png'});
 await sheet.getByRole('button',{name:'Confirm purchase'}).click();
 await expect(sheet.getByText('Awaiting payment')).toBeVisible();expect(selected).toBe('test-b');expect(attempts).toBe(1);
 await expect(sheet.getByRole('link',{name:/Open checkout/})).toHaveAttribute('href','https://provider.example.test/pay');
 for(const [status,label,needsReview] of [['paid','Payment received',false],['fulfillment_pending','Completing your purchase…',false],['expired','Checkout expired',false],['failed','Purchase did not complete',false],['fulfilled','This payment needs support review.',true],['fulfilled','You’re all set',false]] as const){
  if(needsReview)await page.setViewportSize({width:690,height:430});
  nextStatus=status;review=needsReview;await page.reload();await open();
  if(status==='fulfilled'&&!needsReview)await expect(sheet.getByRole('heading',{name:label})).toBeVisible();else await expect(sheet.getByRole('status')).toContainText(label);
  if(needsReview){await expect(sheet.getByText('Completed',{exact:true})).toHaveCount(0);await expect(sheet.getByRole('link',{name:/Open checkout/})).toHaveCount(0);}
  await expect(sheet.getByRole('button',{name:'Confirm purchase'})).toHaveCount(0);expect(attempts).toBe(1);
 }
});

test('profile displays the authorized Full renewal and keeps a lower tier hidden',async({context,page})=>{
 await mockApp(context,{chats:0});
 const full={...product,sku:'full',subscription_tier:'full',subscription_action:'renew',title:'Full plan',show_in_panel:false};
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[{...product,subscription_action:undefined},full],providers:['test'],pricing_requires_chat:false}}));
 const posts:object[]=[];
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='POST')posts.push(r.request().postDataJSON());
  return r.fulfill({json:{purchase_id:'renewal',status:'pending',sku:'full',provider:'test',kind:'subscription',price:product.price,checkout_url:null}});
 });
 await page.goto('/#profile');await page.getByRole('button',{name:/^Subscription/}).click();
 await expect(page.getByRole('button',{name:/Base/})).toHaveCount(0);
 await page.getByRole('button',{name:/Renew subscription.*Full plan/}).click();
 await page.getByRole('button',{name:'Confirm purchase'}).click();
 await expect(page.getByText('Awaiting payment')).toBeVisible();
 expect(posts).toHaveLength(1);expect(posts[0]).toMatchObject({sku:'full',subscription_change:'renew'});
});

test('a saved payment method survives a change to visible methods and reuses the confirmed id',async({context,page})=>{
 await mockApp(context,{chats:0});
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
 await page.goto('/#profile');await page.getByRole('button',{name:/^Subscription/}).click();await page.getByRole('button',{name:/Base/}).click();
 const sheet=page.getByRole('dialog');
 await expect(sheet.getByText('sbp',{exact:true})).toBeVisible();await expect(sheet.getByText('NOWPayments',{exact:true})).toHaveCount(0);
 expect(posts).toHaveLength(0);
 await sheet.getByRole('button',{name:'Check again'}).click();await expect(sheet.getByText('Awaiting payment')).toBeVisible();
 expect(posts).toHaveLength(1);expect(posts[0]).toMatchObject({client_message_id:clientMessageId,provider:'sbp'});
});
