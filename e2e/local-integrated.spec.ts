import {createHmac} from 'node:crypto';
import {test,expect,type BrowserContext} from '@playwright/test';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

// Separate opt-in suite. No /web route is mocked: browser -> HTTP Gateway -> Postgres.
test.skip(!process.env.MP_LOCAL_INTEGRATED,'Requires isolated Gateway/Postgres fixture');
test.use({baseURL:process.env.MP_LOCAL_CREDITS?'http://127.0.0.1:18240':process.env.MP_LOCAL_G4==='1'?'http://127.0.0.1:5176':'http://127.0.0.1:5177'});
test.describe.configure({mode:'serial'});
const evidenceRoot=resolve(process.env.MP_TEST_EVIDENCE_DIR??(existsSync('../DELIVERY_MANIFEST.json')?'../verification':'../../verification'));
const fixturePath=resolve(evidenceRoot,'browser-fixture.json');
function fixture(){return JSON.parse(readFileSync(fixturePath,'utf8')) as {authId:string;userId:string;accessToken:string;expires:number;gateway:string;worker:boolean;emailToken?:string;fixtureEmail?:string};}
async function realApp(context:BrowserContext,verified=false){
 const f=fixture();
 if(verified){expect(f.emailToken).toBeTruthy();f.accessToken=f.emailToken!;}
 const counts:Record<string,number>={};
 await context.addInitScript(f=>{
  localStorage.setItem('mp.language','en');
  if (localStorage.getItem('sb-mp-test-auth-token')) return;
  localStorage.setItem('sb-mp-test-auth-token',JSON.stringify({access_token:f.accessToken,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:36000,expires_at:f.expires,user:{id:f.authId,aud:'authenticated',role:'authenticated',is_anonymous:true,app_metadata:{provider:'anonymous'},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}}));
 },f);
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/config.json')return route.fulfill({json:{apiBaseUrl:f.gateway,supabaseUrl:'https://mp-test.supabase.co',supabasePublishableKey:'fixture-public-key',termsUrl:'https://midnightpersona.app/terms',privacyUrl:'https://midnightpersona.app/privacy',telegramAuthProvider:'custom:telegram'}});
  if(u.origin===f.gateway){counts[u.pathname]=(counts[u.pathname]??0)+1;return route.continue();}
  if(u.hostname==='127.0.0.1'||u.hostname==='localhost')return route.continue();
  // Prevent actual auth, billing, remote images or telemetry in the local suite.
  return route.abort();
 });
 return {f,counts,headers:{Authorization:'Bearer '+f.accessToken}};
}
test('local-integrated: zero-chat account catalog, durable two-client checkout, no duplicate provider call',async({context,page,request})=>{
 const {f,headers}=await realApp(context);
 await page.goto('/#profile');await expect(page.getByRole('heading',{name:'Profile',exact:true})).toBeVisible();
 const chats=await request.get(f.gateway+'/web/chats',{headers});expect(chats.ok()).toBe(true);expect((await chats.json()).chats).toHaveLength(0);
 await page.getByRole('button',{name:/Subscription/}).click();await expect(page.getByRole('button',{name:/Base/}).first()).toBeEnabled();
 const catalog=await (await request.get(f.gateway+'/web/commerce/catalog',{headers})).json();
 const plan=catalog.products.find((p:any)=>p.kind==='subscription'&&p.providers.includes('sbp'));expect(plan).toBeTruthy();
 const before=await (await request.get(f.gateway+'/fixture/metrics')).json();
 const ids=[crypto.randomUUID(),crypto.randomUUID()];
 const purchases=await Promise.all(ids.map(client_message_id=>request.post(f.gateway+'/web/commerce/purchases',{headers,data:{client_message_id,sku:plan.sku,provider:'sbp'}})));
 const bodies=await Promise.all(purchases.map(async r=>{expect(r.ok()).toBe(true);return r.json();}));
 expect(bodies[0].purchase_id).toBe(bodies[1].purchase_id);expect(bodies[0].price).toEqual(plan.price);expect(bodies[0].status).not.toBe('fulfilled');
 const after=await (await request.get(f.gateway+'/fixture/metrics')).json();expect(after.providerCreates-before.providerCreates).toBe(1);
 for(const client_message_id of ids){const retry=await request.post(f.gateway+'/web/commerce/purchases',{headers,data:{client_message_id,sku:plan.sku,provider:'sbp'}});expect((await retry.json()).purchase_id).toBe(bodies[0].purchase_id);}
 expect((await (await request.get(f.gateway+'/web/chats',{headers})).json()).chats).toHaveLength(0);
});
test('local-integrated: catalog, actual chat queue, active-only polling and reload preserve operation',async({context,page,request})=>{
 const {f,headers,counts}=await realApp(context);
 await page.goto('/#characters');await expect(page.getByRole('button',{name:/Neutral character 1/}).first()).toBeVisible();
 await page.waitForTimeout(1500);expect(Object.keys(counts).some(p=>/\/(events|messages|media)$/.test(p))).toBe(false);
 await page.getByRole('button',{name:/Neutral character 1/}).first().click();
 const start=page.waitForResponse(r=>r.url()===f.gateway+'/web/chats'&&r.request().method()==='POST');
 await page.locator('button.detail-mode').filter({has:page.locator('[data-mode-icon=roleplay]')}).click();
 const response=await start;expect(response.status()).toBe(202);
 expect(response.request().postDataJSON().scene_mode).toBe('roleplay');
 const created=await response.json();expect(created.operation.status).toBe('accepted');
 const code=created.chat.chat_code;
 await expect(page).toHaveURL(new RegExp('#chats/'+code+'$'));await expect(page.getByRole('log')).toBeVisible();
 await expect(page.locator('.app')).not.toHaveAttribute('data-chat-transition','true');
 await page.getByRole('textbox').fill('Neutral local delivery test');
 await expect(page.getByRole('textbox')).toHaveValue('Neutral local delivery test');
 // Drop the transport response only after the real Gateway has admitted the turn.
 let savedResolve!:(value:{operation:{operation_id:string;status:string};intent:Record<string,unknown>})=>void;
 const saved=new Promise<{operation:{operation_id:string;status:string};intent:Record<string,unknown>}>(r=>{savedResolve=r;});
 let lost=false;
 await page.route(f.gateway+'/web/chats/'+code+'/messages',async route=>{
   if(route.request().method()!=='POST'||lost)return route.fallback();
   lost=true;
   const real=await route.fetch();
   expect(real.status()).toBe(202);
   const operation=await real.json(),intent=route.request().postDataJSON();
   await route.abort('failed');
   savedResolve({operation,intent});
 });
 await page.getByRole('button',{name:'Send message'}).click();
 const {operation,intent}=await saved;expect(operation.status).toBe('accepted');
 const replay=await request.post(f.gateway+'/web/chats/'+code+'/messages',{headers,data:intent});
 expect((await replay.json()).operation_id).toBe(operation.operation_id);
 await page.reload();await expect(page.getByRole('log')).toBeVisible();
 await page.waitForTimeout(2500);
 const operations=await request.get(f.gateway+'/web/chats/'+code+'/events?after=0&operation_ids='+operation.operation_id,{headers});
 const journal=await operations.json();expect(journal.operations[0].operation_id).toBe(operation.operation_id);expect(journal.operations[0].status).toBe('accepted');
 expect(Object.keys(counts).filter(p=>/\/(events|messages|media)$/.test(p)).every(p=>p.includes('/'+code+'/'))).toBe(true);
 writeFileSync(resolve(evidenceRoot,'browser-local-http.json'),JSON.stringify({classification:'local-integrated HTTP/Postgres; synthetic Auth/payment; delivery worker disabled',counts,chat_code:code,operation_id:operation.operation_id,
   admission_response_dropped:true,duplicate_returned_same_operation:true,intent,scene_mode:'roleplay'},null,2));
});
test('local-integrated: profile persists through HTTP/SQL; mobile layout remains usable',async({context,page,request})=>{
 const {f,headers}=await realApp(context);
 const saved=await request.patch(f.gateway+'/web/me',{headers,data:{display_name:'Persisted local reader'}});expect(saved.ok()).toBe(true);
 await page.setViewportSize({width:320,height:568});await page.goto('/#profile');await expect(page.getByText('Persisted local reader',{exact:true})).toBeVisible();
 await page.reload();await expect(page.getByText('Persisted local reader',{exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
 await page.screenshot({path:resolve(evidenceRoot,'local-profile-mobile.png'),fullPage:true});
});

async function mockEmailConfirmation(context:BrowserContext,f:ReturnType<typeof fixture>){
  if (!f.emailToken || !f.fixtureEmail) throw Error('Start Gateway with LOCAL_FIXTURE_AUTH_QUOTA=1');
  const user = {id:f.authId,aud:'authenticated',role:'authenticated',is_anonymous:false,email:f.fixtureEmail,
    email_confirmed_at:'2026-01-01T00:00:00Z',created_at:'2026-01-01T00:00:00Z',app_metadata:{provider:'email',providers:['email']},
    user_metadata:{},identities:[{id:f.authId,user_id:f.authId,provider:'email',identity_data:{email:f.fixtureEmail}}]};
  const session = {access_token:f.emailToken,refresh_token:'fixture-after-confirmation',token_type:'bearer',expires_in:36000,expires_at:f.expires,user};
  const authSteps: string[] = [];
  await context.route('https://mp-test.supabase.co/auth/v1/**', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.endsWith('/settings')) return route.fulfill({json:{external:{email:true,anonymous_users:true}}});
    if (url.pathname.endsWith('/user') && req.method() === 'PUT') {
      expect(req.postDataJSON().email).toBe(f.fixtureEmail);
      authSteps.push('updateUser');
      return route.fulfill({json:{...user,email:'',email_confirmed_at:null,new_email:f.fixtureEmail,is_anonymous:true,identities:[]}});
    }
    if (url.pathname.endsWith('/verify')) {
      expect(req.postDataJSON().type).toBe('email_change');
      expect(req.postDataJSON().email).toBe(f.fixtureEmail);
      authSteps.push('verifyOtp');
      return route.fulfill({json:session});
    }
    if (url.pathname.endsWith('/token') && authSteps.includes('verifyOtp')) return route.fulfill({json:session});
    if (url.pathname.endsWith('/user') && req.method() === 'GET' && authSteps.includes('verifyOtp')) return route.fulfill({json:user});
    return route.abort();
  });
  return authSteps;
}

async function openSubscription(page:import('@playwright/test').Page){
 await page.getByRole('button',{name:/^Access & Credits/}).click();
 const sheet=page.getByRole('dialog');
 await sheet.getByRole('button',{name:/^Subscription/}).click();
 await sheet.getByRole('button',{name:/Base/i}).first().click();
 return sheet;
}

test('credit commerce: guest registration restores the selected offer without debiting the welcome grant',async({context,page,request})=>{
 test.skip(process.env.MP_LOCAL_CREDITS!=='on');
 const {f,headers}=await realApp(context);const flow=await mockEmailConfirmation(context,f);
 const before=await request.get(f.gateway+'/web/commerce/entitlements',{headers});
 expect((await before.json()).credit_balance).toBe(0);
 let posts=0;page.on('request',r=>{if(r.method()==='POST'&&r.url()===f.gateway+'/web/commerce/purchases')posts++;});
 await page.goto('/#profile');
 const sheet=await openSubscription(page);await sheet.getByRole('button',{name:'Pay 500 CRD'}).click();
 await sheet.getByRole('button',{name:'Email',exact:true}).click();await sheet.getByRole('textbox',{name:'Email'}).fill(f.fixtureEmail!);
 await sheet.getByRole('button',{name:'Send code'}).click();await sheet.getByRole('textbox',{name:'One-time code'}).fill('123456');
 await sheet.getByRole('button',{name:'Confirm code'}).click();
 await expect(sheet.getByText('You need 300 more CRD')).toBeVisible();expect(flow).toEqual(['updateUser','verifyOtp']);expect(posts).toBe(0);
 const verifiedHeaders={Authorization:'Bearer '+f.emailToken};
 await request.post(f.gateway+'/web/auth/bootstrap',{headers:verifiedHeaders,data:{}});
 const after=await (await request.get(f.gateway+'/web/commerce/entitlements',{headers:verifiedHeaders})).json();
 const movements=await (await request.get(f.gateway+'/fixture/credit-movements')).json();
 expect(after.credit_balance).toBe(200);expect(movements).toEqual([{reason:'registration',amount:200,events:1}]);
 writeFileSync(resolve(evidenceRoot,'credit-guest-origin.json'),JSON.stringify({before:0,after:200,required:500,shortfall:300,posts,steps:flow,movements},null,2));
});

test('local-integrated: verified email retains the account and ten shared admissions after an in-chat refusal', async ({context,page,request}) => {
  test.skip(process.env.LOCAL_FIXTURE_AUTH_QUOTA !== '1','Requires the quota and Auth transport fixture');
  test.setTimeout(60000);
  const {f,headers} = await realApp(context);
  const authSteps=await mockEmailConfirmation(context,f);
  const start = await request.post(f.gateway+'/web/chats',{headers,data:{character_i:1,scene_mode:'roleplay',client_message_id:crypto.randomUUID()}});
  expect(start.status()).toBe(202);
  const {chat} = await start.json();
  const end = f.gateway+'/web/chats/'+chat.chat_code+'/messages';
  const initial = await (await request.get(f.gateway+'/web/me',{headers})).json();
  expect(initial.user_id).toBe(f.userId);
  expect(initial.message_quota.limit).toBe(10);
  expect(initial.message_quota.used).toBeLessThanOrEqual(10);
  for (let i=initial.message_quota.used;i<10;i++) {
    expect((await request.post(end,{headers,data:{text:'Neutral quota setup '+i,client_message_id:crypto.randomUUID()}})).status()).toBe(202);
  }
  await page.goto('/#chats/'+chat.chat_code);
  const message = 'Please keep this draft';
  const composer = page.getByRole('textbox').first();
  await composer.fill(message);
  const refusal = page.waitForResponse(r => r.url() === end && r.request().method() === 'POST');
  await page.getByRole('button',{name:'Send message'}).click();
  const decision = await refusal;
  expect(decision.status()).toBe(429);
  expect((await decision.json()).details).toEqual({used:10,limit:10,registered_limit:20,registration_available:true});
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Email',exact:true}).click();
  await dialog.getByRole('textbox',{name:'Email'}).fill(f.fixtureEmail);
  await dialog.getByRole('button',{name:'Send code'}).click();
  await dialog.getByRole('textbox',{name:'One-time code'}).fill('123456');
  await dialog.getByRole('button',{name:'Confirm code'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(composer).toHaveValue(message);
  expect(authSteps).toEqual(['updateUser','verifyOtp']);
  const after = {Authorization:'Bearer '+f.emailToken};
  const linked = await (await request.get(f.gateway+'/web/me',{headers:after})).json();
  expect(linked.user_id).toBe(f.userId);
  expect(linked.auth_methods).toContain('email');
  expect(linked.message_quota).toEqual({used:10,limit:20,registered_limit:20,registration_available:false});
  await page.reload();
  await expect(composer).toHaveValue(message);
  const accepted = page.waitForResponse(r => r.url() === end && r.request().method() === 'POST');
  await page.getByRole('button',{name:'Send message'}).click();
  expect((await accepted).status()).toBe(202);
  const final = await (await request.get(f.gateway+'/web/me',{headers:after})).json();
  expect(final.message_quota.used).toBe(11);
  const creditBalance=process.env.MP_LOCAL_CREDITS==='on'?(await (await request.get(f.gateway+'/web/commerce/entitlements',{headers:after})).json()).credit_balance:undefined;
  if(process.env.MP_LOCAL_CREDITS==='on')expect(creditBalance).toBe(200);
  const owned = await (await request.get(f.gateway+'/web/chats/'+chat.chat_code,{headers:after})).json();
  expect(owned.chat_code).toBe(chat.chat_code);
  writeFileSync(resolve(evidenceRoot,'integrated-registration.json'),JSON.stringify({
    decision:429,authTransport:'local fixture; installed Supabase SDK and Gateway verifier',authSteps,
    sameInternalUser:linked.user_id===initial.user_id,sameChat:owned.chat_code===chat.chat_code,
    guestUsage:10,afterLink:linked.message_quota,afterManualSend:final.message_quota,creditBalance,
  },null,2));
});

test('credit commerce: local signed top-up, explicit payment, browser reload and ledger',async({context,page,request})=>{
 test.skip(process.env.MP_LOCAL_CREDITS!=='on');
 const {f}=await realApp(context);
 const authSteps=await mockEmailConfirmation(context,f);
 const headers={Authorization:'Bearer '+f.emailToken};
 const funds=async()=>{
   const response=await request.get(f.gateway+'/web/commerce/entitlements',{headers});
   expect(response.ok()).toBe(true);return (await response.json()).credit_balance;
 };
 const movements=async()=>(await request.get(f.gateway+'/fixture/credit-movements')).json();
 const submits:Record<string,unknown>[]=[];
 page.on('request',r=>{if(r.method()==='POST'&&r.url()===f.gateway+'/web/commerce/purchases')submits.push(r.postDataJSON());});
 await page.setViewportSize({width:390,height:720});await page.goto('/#profile');
 const balance=page.getByRole('button',{name:/^Access & Credits/});
 const sheet=await openSubscription(page);
 await sheet.getByRole('button',{name:'Pay 500 CRD'}).click();
 await expect(sheet.getByRole('heading',{name:'Create your account'})).toBeVisible();
 await sheet.getByRole('button',{name:'Email',exact:true}).click();
 await sheet.getByRole('textbox',{name:'Email'}).fill(f.fixtureEmail!);
 await sheet.getByRole('button',{name:'Send code'}).click();
 await sheet.getByRole('textbox',{name:'One-time code'}).fill('123456');
 await sheet.getByRole('button',{name:'Confirm code'}).click();
 await expect(sheet.getByText('You need 300 more CRD')).toBeVisible();
 expect(authSteps).toEqual(['updateUser','verifyOtp']);
 expect(await funds()).toBe(200);
 expect(submits).toHaveLength(0);
 await sheet.getByRole('button',{name:'Top up'}).click();
 await sheet.getByRole('button',{name:/550 CRD.*Bonus/}).click();
 await expect(sheet.getByText('4.99 USDT',{exact:true}).last()).toBeVisible();
 await page.screenshot({path:resolve(evidenceRoot,'credits-before-topup.png')});
 const next=()=>page.waitForResponse(r=>r.url()===f.gateway+'/web/commerce/purchases'&&r.request().method()==='POST');
 const checkout=next();await sheet.getByRole('button',{name:'Continue to payment'}).click();
 const checkoutResponse=await checkout,topup=await checkoutResponse.json();expect(checkoutResponse.ok(),JSON.stringify(topup)).toBe(true);
 expect(topup.kind).toBe('credit_topup');expect(topup.provider).toBe('nowpayments');expect(await funds()).toBe(200);
 await expect(sheet.getByRole('link',{name:/Open checkout/})).toBeVisible();
 const stored=await (await request.get(f.gateway+'/fixture/commerce/'+topup.purchase_id)).json();
 const proof={payment_id:'9'+stored.external_invoice_id,invoice_id:stored.external_invoice_id,order_id:topup.purchase_id,payment_status:'finished',price_amount:topup.price.amount,price_currency:topup.price.currency.toLowerCase(),pay_amount:'0.001',actually_paid:'0.001',pay_currency:'btc'};
 const confirm=(signature:string)=>request.post(f.gateway+'/web/commerce/nowpayments/ipn',{headers:{'x-nowpayments-sig':signature},data:proof});
 expect((await confirm('0'.repeat(128))).status()).toBe(401);expect(await funds()).toBe(200);
 const signed=createHmac('sha512','offline-g4-notification').update(JSON.stringify(proof,Object.keys(proof).sort())).digest('hex');
 for(const result of await Promise.all([confirm(signed),confirm(signed)]))expect(result.ok(),await result.text()).toBe(true);
 await expect.poll(funds).toBe(750);
 await page.reload();await expect(sheet.getByRole('heading',{name:'Balance topped up'})).toBeVisible();
 await sheet.getByRole('button',{name:'Continue'}).click();
 await expect(sheet.getByText('500 CRD',{exact:true})).toBeVisible();expect(submits).toHaveLength(1);expect(await funds()).toBe(750);
 await page.screenshot({path:resolve(evidenceRoot,'credits-reconfirmation.png')});
 const purchase=next();await sheet.getByRole('button',{name:'Pay 500 CRD'}).click();
 const paid=await purchase,receipt=await paid.json();expect(paid.ok(),JSON.stringify(receipt)).toBe(true);
 await expect(sheet.getByRole('heading',{name:'You’re all set'})).toBeVisible();
 expect(receipt.provider).toBe('credits');expect(receipt.checkout_url).toBeNull();expect(submits).toHaveLength(2);
 const replay=await request.post(f.gateway+'/web/commerce/purchases',{headers,data:submits[1]});
 expect((await replay.json()).purchase_id).toBe(receipt.purchase_id);
 await page.reload();await expect(balance).toContainText('250');expect(await funds()).toBe(250);
 const rows=await movements();expect(rows).toEqual([{reason:'bonus',amount:50,events:1},{reason:'registration',amount:200,events:1},{reason:'spend',amount:-500,events:1},{reason:'topup',amount:500,events:1}]);
 const reads=await (await request.get(f.gateway+'/fixture/metrics')).json();expect(reads.providerCreates).toBe(1);
 await page.screenshot({path:resolve(evidenceRoot,'credits-settled.png')});
 writeFileSync(resolve(evidenceRoot,'credit-browser-integrated.json'),JSON.stringify({boundary:'Browser, Gateway and PostgreSQL. Auth lookup and external NOWPayments transport are synthetic.',topupId:topup.purchase_id,purchaseId:receipt.purchase_id,duplicateSettlementId:receipt.purchase_id,providerCreates:reads.providerCreates,checkoutPrice:topup.price,invalidSignatureStatus:401,signedCallbacks:2,creditBalance:[200,750,250],rows},null,2));
});

test('credit commerce: disabled mode keeps legacy external subscription checkout',async({context,page,request})=>{
 test.skip(process.env.MP_LOCAL_CREDITS!=='off');
 const {f,headers}=await realApp(context,true);await page.goto('/#profile');
 await page.getByRole('button',{name:/^Subscription/}).click();await page.getByRole('button',{name:/Base/i}).first().click();
 const sheet=page.getByRole('dialog');await expect(sheet.getByRole('button',{name:'Top up balance'})).toHaveCount(0);
 await expect(sheet.getByRole('radio',{name:'NOWPayments'})).toBeVisible();
 const before=page.waitForResponse(r=>r.url()===f.gateway+'/web/commerce/purchases'&&r.request().method()==='POST');
 await sheet.getByRole('button',{name:'Confirm purchase'}).click();const response=await before,receipt=await response.json();
 expect(response.ok(),JSON.stringify(receipt)).toBe(true);expect(receipt.provider).toBe('nowpayments');expect(receipt.checkout_url).toBeTruthy();expect(receipt.status).not.toBe('fulfilled');
 const catalog=await (await request.get(f.gateway+'/web/commerce/catalog',{headers})).json();
 expect(catalog.credit_topup).toBeUndefined();
 await page.screenshot({path:resolve(evidenceRoot,'credits-disabled.png')});
 writeFileSync(resolve(evidenceRoot,'credit-browser-disabled.json'),JSON.stringify({mode:'disabled',sku:receipt.sku,provider:receipt.provider,status:receipt.status,hasCheckout:true},null,2));
});

test('G4 visible Web checkout accepts a signed local notification once and restores the granted subscription',async({context,page,request})=>{
 test.skip(process.env.MP_LOCAL_G4!=='1');
 const {f,headers}=await realApp(context);
 const ledger=async(id:string)=>(await request.get(f.gateway+'/fixture/commerce/'+id)).json();
 const me=async()=>(await request.get(f.gateway+'/web/me',{headers})).json();
 await context.route('https://checkout.invalid/invoices/*',r=>r.fulfill({contentType:'text/html',body:'<main>Local hosted checkout</main>'}));
 await page.goto('/#profile');await page.getByRole('button',{name:/Subscription/}).click();
 await page.getByRole('button',{name:/Base/}).first().click();
 const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Confirm purchase'})).toBeEnabled();
 const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/web/commerce/purchases');
 await dialog.getByRole('button',{name:'Confirm purchase'}).click();
 const receipt=await response,submitted=receipt.request().postDataJSON(),created=await receipt.json();expect(receipt.ok()).toBe(true);
 const id=created.purchase_id,open=dialog.getByRole('link',{name:/Open checkout/});await expect(open).toBeVisible();
 const popupEvent=context.waitForEvent('page');await open.click();const popup=await popupEvent;await expect(popup.getByText('Local hosted checkout')).toBeVisible();await popup.close();
 let row=await ledger(id);expect(row.subscription_sku).toBe(null);expect(row.token_status).toBe('active');expect(row.currency).toBe(created.price.currency);
 const money={payment_id:'9'+row.external_invoice_id,invoice_id:row.external_invoice_id,order_id:id,payment_status:'finished',price_amount:row.amount,price_currency:row.currency.toLowerCase(),pay_amount:'0.001',actually_paid:'0.001',pay_currency:'btc'};
 const sign=(body:Record<string,unknown>)=>createHmac('sha512','offline-g4-notification').update(JSON.stringify(body,Object.keys(body).sort())).digest('hex');
 const notify=(signature:string)=>request.post(f.gateway+'/web/commerce/nowpayments/ipn',{headers:{'x-nowpayments-sig':signature},data:money});
 expect((await notify('0'.repeat(128))).status()).toBe(401);expect((await me()).subscription_sku).toBe(null);
 const retry=await request.post(f.gateway+'/web/commerce/purchases',{headers,data:submitted});expect((await retry.json()).purchase_id).toBe(id);
 const signature=sign(money);expect((await notify(signature)).ok()).toBe(true);
 const granted=await ledger(id);expect(granted.status).toBe('fulfilled');expect(granted.token_status).toBe('fulfilled');expect(granted.subscription_sku).toBe(created.sku);
 for(const r of await Promise.all([notify(signature),notify(signature)]))expect(r.ok()).toBe(true);
 await page.reload();await expect(page.getByRole('button',{name:/Subscription.*Base/i})).toBeVisible();
 expect((await me()).subscription_sku).toBe(created.sku);row=await ledger(id);expect(row.subscription_until).toBe(granted.subscription_until);
 const creates=(await (await request.get(f.gateway+'/fixture/metrics')).json()).providerCreates;expect(creates).toBe(1);
 const bundle=await page.locator('script[type=module][src]').first().getAttribute('src');
 writeFileSync(resolve(evidenceRoot,'g4-browser.json'),JSON.stringify({boundary:'Browser / HTTP Gateway / PostgreSQL. Hosted checkout and NOWPayments transport are local fixtures.',bundle,purchase_id:id,provider:created.provider,sku:created.sku,price:created.price,token_before:'active',early_grant:false,bad_signature_status:401,checkout_creates:creates,valid_notifications:3,status_after_reload:row.status,token_after:row.token_status,subscription_until:row.subscription_until},null,2));
});

test('native Web opening and reset show only the active scene and retain acquired photos',async({context,page,request})=>{
 test.skip(process.env.LOCAL_FIXTURE_WEB_OPENING!=='1');
 test.setTimeout(45_000);
 const {f,headers}=await realApp(context);
 const storage='https://scene-assets.example.test/storage/v1/object/public';
 await context.route(storage+'/**',route=>route.fulfill({contentType:'image/svg+xml',
  body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#7050a0"/></svg>'}));
 const oldPath=storage+'/scenestarts/vivian_roleplay_scenestart.webp';
 const newPath=storage+'/scenestarts/Vivian_fast_scenestart.webp';
 const opening=async(exposition:string,greeting:string,path:string)=>{
  const log=page.getByRole('log');
  await expect(log.getByText(exposition,{exact:true})).toBeVisible();
  const image=log.locator('img').filter({visible:true}).first();
  await expect(image).toHaveAttribute('src',path);
  await expect.poll(()=>image.evaluate((element:HTMLImageElement)=>element.complete&&element.naturalWidth>0)).toBe(true);
  await expect(log.getByText(greeting,{exact:true})).toBeVisible();
  await expect(page.getByLabel('Quick replies').getByRole('button')).toHaveCount(3);
  const order=await log.locator('article').evaluateAll(items=>items.slice(0,3).map(item=>item.querySelector('img')?.getAttribute('src')??item.querySelector('p')?.textContent));
  expect(order).toEqual([exposition,path,greeting]);
  await expect(log.locator('.chat-turn').filter({hasText:exposition}).locator('time')).toHaveCount(1);
 };
 await page.setViewportSize({width:390,height:720});
 await page.goto('/#characters');
 await page.getByRole('button',{name:/Vivian/}).first().click();
 await page.locator('button.detail-mode').filter({has:page.locator('[data-mode-icon=roleplay]')}).click();
 await opening('The path passes a quiet garden.','Shall we walk through the garden?',oldPath);
 const code=new URL(page.url()).hash.split('/').at(-1);
 const base=f.gateway+'/web/chats/'+code;
 const readHistory=async()=>(await request.get(base+'/messages',{headers})).json();
 const original=await readHistory();
 const text='The trees look quiet today.';
 await page.getByRole('textbox').fill(text);
 await page.getByRole('button',{name:'Send message'}).click();
 await expect.poll(async()=>(await readHistory()).messages.some((message:{role:string;opening_part?:string})=>message.role==='assistant'&&!message.opening_part),{timeout:15_000}).toBe(true);
 await page.getByRole('button',{name:'Open actions menu'}).click();
 await page.getByRole('button',{name:'New scene',exact:true}).click();
 await expect(page.getByRole('dialog')).toContainText('Your current chat history will be deleted');
 await page.getByRole('button',{name:'Turn up the heat'}).click();
 await opening('The fountain is just ahead.','Shall we stop by the fountain?',newPath);
 const current=await readHistory();
 expect(current.scene_session_id).not.toBe(original.scene_session_id);
 const gallery=await (await request.get(base+'/media',{headers})).json();
 expect(gallery.media).toEqual(expect.arrayContaining([
  expect.objectContaining({unlocked:true,scene_session_id:original.scene_session_id,photo_url:oldPath}),
  expect.objectContaining({unlocked:true,scene_session_id:current.scene_session_id,photo_url:newPath}),
 ]));
 await expect(page.getByRole('log').getByText(text)).toHaveCount(0);
 await expect(page.getByRole('log').getByText('The path passes a quiet garden.')).toHaveCount(0);
 await expect(page.getByRole('log').locator('img[src="'+oldPath+'"]')).toHaveCount(0);
 await page.getByRole('button',{name:'Open photo'}).click();
 const viewer=page.getByRole('dialog');
 await expect(viewer.locator('img')).toHaveAttribute('src',newPath);
 await viewer.getByRole('button',{name:'Previous photo'}).click();
 await expect(viewer.locator('img')).toHaveAttribute('src',oldPath);
 await page.reload();
 await opening('The fountain is just ahead.','Shall we stop by the fountain?',newPath);
 await expect(page.getByRole('log').getByText(text)).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
