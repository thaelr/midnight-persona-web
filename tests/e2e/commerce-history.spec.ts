import {test,expect} from '@playwright/test';
import {mockApp,userId} from './fixtures';

test('two open scene offers redeem a server-reported VideoPass gift once without checkout',async({context,page})=>{
 await mockApp(context,{chats:1});
 const item={sku:'scene-pass',feature_key:'video_pass',kind:'feature',show_in_panel:true,title:'Scene video access',description:'Fixture',price:{amount:'20',currency:'RUB'},providers:['test'],requires_chat:true,scene_session_id:'scene1'};
 let balance=1;const posts:any[]=[];
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[{...item,free_available:balance>0}],providers:['test'],pricing_requires_chat:false}}));
 await context.route('**/web/commerce/purchases',r=>{
  const body=r.request().postDataJSON();posts.push(body);
  if(body.provider||!balance)return r.fulfill({status:402,json:{error:'payment_required'}});
  balance--;return r.fulfill({json:{available:true,fulfilled:true,feature_key:'video_pass'}});
 });
 const other=await context.newPage();for(const tab of [page,other]){
  await tab.goto('/#chats/chat1');await tab.getByRole('button',{name:'Open actions menu'}).click(); await tab.getByRole('button',{name:'Access & Credits',exact:true}).click();
  await expect(tab.getByRole('button',{name:/Scene video access.*Free/})).toBeEnabled();
 }
 await Promise.all([page,other].map(p=>p.getByRole('button',{name:/Scene video access.*Free/}).click()));
 await expect.poll(()=>balance).toBe(0);
 expect(posts).toHaveLength(1);expect(posts[0].provider).toBeUndefined();expect(posts[0].client_message_id).toBeTruthy();expect(balance).toBe(0);
 await other.close();await page.reload();await page.getByRole('button',{name:'Open actions menu'}).click(); await page.getByRole('button',{name:'Access & Credits',exact:true}).click();await page.getByRole('button',{name:/Scene video access/}).click();
 await page.getByRole('button',{name:'New purchase'}).click();
 await expect(page.getByRole('button',{name:'Use an available benefit'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Continue to payment'})).toBeEnabled();expect(posts).toHaveLength(1);
});

test('a completed operation keeps its outgoing message until an authoritative cursor-gap snapshot arrives',async({context,page})=>{
 await mockApp(context,{chats:2});
 const operation='30000000-0000-4000-8000-000000000089',text='Neutral history recovery fixture';
 let posted='',count=0,published=false,reads=0,sendGap=false;const now=new Date().toISOString();
 const user=()=>({id:'m:9',client_message_id:posted,text,role:'user',source:'web',scene_session_id:'scene1',turn_no:4,created_at:now});
 const assistant={id:'t:4',text:'A reply committed with the scene.',role:'assistant',source:'telegram',scene_session_id:'scene1',turn_no:4,created_at:now};
 await context.route('**/web/chats/chat1/messages*',r=>{
  if(r.request().method()==='POST'){count++;posted=r.request().postDataJSON().client_message_id;return r.fulfill({status:202,json:{operation_id:operation,event_id:operation,status:'completed',action:'message',chat_code:'chat1'}});}
  reads++;return r.fulfill({json:{messages:published?[user(),assistant]:[],event_cursor:published?'27':'1',next_before:null,quick_replies:null}});
 });
 await context.route('**/web/chats/chat1/events*',r=>{
  const after=new URL(r.request().url()).searchParams.get('after');
  if(sendGap&&after!=='27'){published=true;return r.fulfill({status:409,json:{error:'event_cursor_gap'}});}
  return r.fulfill({json:{cursor:after,events:[],operations:[]}});
 });
 await page.goto('/#chats/chat1');await page.getByRole('textbox').fill(text);await page.getByRole('button',{name:'Send message'}).click();
 await expect.poll(()=>reads).toBeGreaterThanOrEqual(2);
 const log=page.getByRole('log');await expect(log.getByText(text,{exact:true})).toHaveCount(1);
 sendGap=true;await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(log.getByText(assistant.text,{exact:true})).toBeVisible();
 await expect(log.getByText(text,{exact:true})).toHaveCount(1);
 await page.goto('/#chats/chat2');await expect(log.getByText(text,{exact:true})).toHaveCount(0);
 await page.goto('/#chats/chat1');await page.reload();await expect(log.getByText(text,{exact:true})).toHaveCount(1);
 await expect(log.getByText(assistant.text,{exact:true})).toBeVisible();expect(count).toBe(1);
});

test('a lost checkout acknowledgement recovers the original receipt after reload even after the SKU disappears',async({context,page})=>{
 await mockApp(context,{chats:1,authMethods:['email']});
 const sku='reader-pass',id='30000000-0000-4000-8000-000000000101',price={amount:'7',currency:'RUB'};
 let clientId='',posts=0,lookups=0,receiptAvailable=false;
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:clientId?[]:[{sku,kind:'feature',show_in_panel:true,feature_key:'scene_unlock',title:'Reader pass',description:'Fixture',price,providers:['test'],requires_chat:true,free_available:false}],providers:['test'],pricing_requires_chat:false}}));
 const receipt={purchase_id:id,status:'fulfilled',sku,kind:'feature',show_in_panel:true,provider:'test',price,checkout_url:null};
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='POST'){posts++;clientId=r.request().postDataJSON().client_message_id;return r.abort('connectionreset');}
  const url=new URL(r.request().url());
  if(!receiptAvailable)return r.fulfill({status:503,json:{error:'unavailable'}});
  if(url.pathname.endsWith('/purchases')){lookups++;expect(url.searchParams.get('client_message_id')).toBe(clientId);}
  else expect(url.pathname).toBe('/web/commerce/purchases/'+id);
  return r.fulfill({json:receipt});
 });
 await page.goto('/#chats/chat1');await page.getByRole('button',{name:'Open actions menu'}).click(); await page.getByRole('button',{name:'Access & Credits',exact:true}).click();
 await page.getByRole('button',{name:/Reader pass/}).click();await page.getByRole('button',{name:'Continue to payment'}).click();
 await expect(page.getByRole('alert')).toBeVisible();receiptAvailable=true;await page.reload();
 await expect(page.getByText('Purchase completed',{exact:true})).toBeVisible();expect(posts).toBe(1);expect(lookups).toBe(1);
 const stored=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('mp:purchase:')).map(k=>JSON.parse(localStorage.getItem(k)!)));
 expect(stored).toHaveLength(1);expect(stored[0]).toMatchObject({purchaseId:id,clientMessageId:clientId,receiptNotified:true});
});

test('an open checkout follows a lost acknowledgement through background settlement',async({context,page})=>{
 await mockApp(context,{chats:0,authMethods:['email']});
 const receipt={purchase_id:'known-receipt',status:'pending',sku:'fixture-base',provider:'test',kind:'subscription',
  price:{amount:'10',currency:'USD'},checkout_url:'https://provider.example.test/original'};
 let posts=0,clientId='',lookups=0,receiptAvailable=false;
 await context.route('**/web/commerce/purchases**',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(request.method()==='POST'){
   posts++;clientId=request.postDataJSON().client_message_id;
   return route.abort('connectionreset');
  }
  if(!receiptAvailable)return route.fulfill({status:503,json:{error:'unavailable'}});
  if(url.pathname.endsWith('/purchases')){
   expect(url.searchParams.get('client_message_id')).toBe(clientId);lookups++;
  }else expect(url.pathname).toBe('/web/commerce/purchases/'+receipt.purchase_id);
  return route.fulfill({json:receipt});
 });
 await page.goto('/#profile');await page.getByRole('button',{name:/^Access & Credits/}).click();
 await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();
 await page.getByRole('button',{name:/Base/}).click();
 const sheet=page.getByRole('dialog');await sheet.getByRole('button',{name:'Continue to payment'}).click();
 await expect(sheet.getByRole('alert')).toBeVisible();
 receiptAvailable=true;
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(sheet.getByText('Awaiting payment')).toBeVisible();
 await expect(sheet.getByRole('link',{name:/Open checkout/})).toHaveAttribute('href',receipt.checkout_url);
 receipt.status='fulfilled';
 await expect(sheet.getByRole('heading',{name:'You’re all set'})).toBeVisible({timeout:10_000});
 await sheet.getByRole('button',{name:'Continue',exact:true}).click();
 await expect(page.getByText('Purchase completed',{exact:true})).toBeVisible();
 const saved=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('mp:purchase:')).map(k=>JSON.parse(localStorage.getItem(k)!)));
 expect(saved).toHaveLength(1);expect(saved[0]).toMatchObject({purchaseId:receipt.purchase_id,clientMessageId:clientId,receiptNotified:true});
 expect(posts).toBe(1);expect(lookups).toBe(1);
});

test('logout during receipt delivery preserves the unprocessed notification for the next sign-in',async({context,page})=>{
 await mockApp(context,{chats:0,authMethods:['email']});
 const key=`mp:purchase:${encodeURIComponent('https://gateway.test')}:${userId}:account:test::renew`;
 const saved={purchaseId:'original',animationDeliveryId:'30000000-0000-4000-8000-000000000109'};
 await context.addInitScript(({key,saved})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(saved));},{key,saved});
 await context.route('**/web/commerce/purchases/original',r=>r.fulfill({json:{purchase_id:'original',status:'fulfilled',sku:'test',provider:'test',kind:'subscription',price:{amount:'10',currency:'USD'},checkout_url:null}}));
 let release!:()=>void;
 const wait=new Promise<void>(r=>{release=r;});
 let deliveryRequested=false;
 await context.route('**/web/commerce/video-deliveries/30000000-0000-4000-8000-000000000109',async r=>{
  deliveryRequested=true;await wait;
  await r.fulfill({json:{delivery_id:'30000000-0000-4000-8000-000000000109',video_id:'20000000-0000-4000-8000-000000000007',status:'delivered',ready_at:null,access_path:'/web/commerce/video-deliveries/30000000-0000-4000-8000-000000000109'}}).catch(()=>{});
 });
 await page.goto('/#profile');await expect.poll(()=>deliveryRequested).toBe(true);
 await page.getByRole('button',{name:'Sign out',exact:true}).click();await expect(page.getByRole('button',{name:'Continue as a guest'})).toBeVisible();
 release();await expect(page.getByText('Purchase completed',{exact:true})).toHaveCount(0);
 expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),key)).toEqual(saved);
 await page.reload();await expect(page.getByText('Purchase completed',{exact:true})).toBeVisible();
 expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),key)).toMatchObject({receiptNotified:true,deliveryCompleted:true});
});

test('reset confirmation wins over stale page, gallery and event payloads',async({context,page})=>{
 await mockApp(context,{chats:1,photoSize:80});
 const at='2026-12-07T00:00:00.000Z';
 const message=(id:string,scene:string,text:string)=>({id,role:'assistant',source:'web',scene_session_id:scene,turn_no:1,created_at:at,text});
 const old=message('m:11','scene1','The previous scene');
 const latest=message('m:33','scene3','The final scene');
 const abandoned=message('m:22','scene2','An intermediate scene');
 const operationIds=['30000000-0000-4000-8000-000000000131','30000000-0000-4000-8000-000000000132'];
 let attempts=0,stage:'old'|'failed'|'new'='old';
 let oldPageStarted=false,releaseOldPage!:()=>void;
 const waitPage=new Promise<void>(resolve=>{releaseOldPage=resolve;});
 let galleryStarted=false,releaseGallery!:()=>void;
 const waitGallery=new Promise<void>(resolve=>{releaseGallery=resolve;});
 const oldPhoto={unlocked:true,media_kind:'photo',media_id:'old-photo',scene_session_id:'scene1',created_at:at,photo_url:'https://gateway.test/neutral.svg?photo=old'};
 await context.route('**/web/chats/chat1/messages*',async route=>{
  const url=new URL(route.request().url());
  if(url.searchParams.has('before')){
   oldPageStarted=true;await waitPage;
   await route.fulfill({json:{scene_session_id:'scene1',messages:[message('m:10','scene1','Late older page')],next_before:null,event_cursor:'1',quick_replies:null}}).catch(()=>{});
   return;
  }
  await route.fulfill({json:stage==='new'
   ?{scene_session_id:'scene3',messages:[latest],next_before:null,event_cursor:'8',quick_replies:null}
   :{scene_session_id:'scene1',messages:[old],next_before:'old-page',event_cursor:'1',quick_replies:null}});
 });
 await context.route('**/web/chats/chat1/media',async route=>{
  if(!galleryStarted){galleryStarted=true;await waitGallery;}
  await route.fulfill({json:{media:[oldPhoto],video_deliveries:[]}}).catch(()=>{});
 });
 await context.route('**/web/chats/chat1/reset',route=>{
  const id=operationIds[attempts++];
  return route.fulfill({status:202,json:{chat_code:'chat1',operation_id:id,event_id:id,action:'reset',status:'accepted'}});
 });
 await context.route('**/web/chats/chat1/events*',route=>{
  const cursor=new URL(route.request().url()).searchParams.get('after');
  const event=(cursor:string,type:string,data:object)=>({cursor,type,data,created_at:at});
  const events=stage==='failed'&&cursor==='1'?[event('2','operation_status',{operation_id:operationIds[0],event_id:operationIds[0],action:'reset',status:'failed',error_code:'fixture'})]:
   stage==='new'&&cursor==='2'?[
    event('3','scene',{scene_session_id:'scene2',scene_mode:'roleplay',character_i:1,turn_no:1,scene_turn_no:-1}),
    event('4','message',abandoned),
    event('5','scene',{scene_session_id:'scene3',scene_mode:'roleplay',character_i:1,turn_no:1,scene_turn_no:-1}),
    event('6','message',old),
    event('7','message',latest),
    event('8','operation_status',{operation_id:operationIds[1],event_id:operationIds[1],action:'reset',status:'completed',error_code:null}),
   ]:stage==='new'&&cursor==='8'?[event('9','message',old),event('10','media_unlocked',{media_id:'old-photo',media_kind:'photo',scene_session_id:'scene1'})]:[];
  return route.fulfill({json:{events,cursor:events.at(-1)?.cursor??cursor,operations:[]}});
 });
 const openReset=async()=>{
  await page.getByRole('button',{name:'Open actions menu'}).click();
  await page.getByRole('button',{name:'New scene',exact:true}).click();
  await page.getByRole('button',{name:'Let the story unfold'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
 };
 try{
  await page.goto('/#chats/chat1');
  await expect(page.getByRole('log').getByText(old.text)).toBeVisible();
  await expect.poll(()=>galleryStarted).toBe(true);
  await page.getByRole('textbox').fill('Kept while reset is pending');
  const send=page.getByRole('button',{name:'Send message'});
  await openReset();await expect(send).toBeDisabled();
  await expect(page.getByRole('log').getByText(old.text)).toBeVisible();
  stage='failed';await expect(send).toBeEnabled();
  await page.getByRole('button',{name:'Earlier messages ↑'}).click();
  await expect.poll(()=>oldPageStarted).toBe(true);
  await openReset();await expect(send).toBeDisabled();
  stage='new';
  await expect(page.getByRole('log').getByText(latest.text)).toBeVisible();
  releaseOldPage();releaseGallery();
  const cursorKey='mp.chat.'+encodeURIComponent('https://gateway.test:'+userId)+'.cursor.chat1';
  await expect.poll(()=>page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)??'null'),cursorKey)).toBe('10');
  await expect(page.getByRole('log').getByText(old.text)).toHaveCount(0);
  await expect(page.getByRole('log').getByText(abandoned.text)).toHaveCount(0);
  await expect(page.getByRole('log').getByText('Late older page')).toHaveCount(0);
  await expect(page.getByRole('log').locator('img')).toHaveCount(0);
  await expect(send).toBeEnabled();
 }finally{releaseOldPage();releaseGallery();}
});
