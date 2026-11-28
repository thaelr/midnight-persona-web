import {test,expect} from '@playwright/test';
import {mockApp} from './fixtures';

test('two open scene offers redeem a server-reported VideoPass gift once without checkout',async({context,page})=>{
 await mockApp(context,{chats:1});
 const item={sku:'scene-pass',feature_key:'video_pass',kind:'feature',title:'Scene video access',description:'Fixture',price:{amount:'20',currency:'RUB'},providers:['test'],requires_chat:true,scene_session_id:'scene1'};
 let balance=1;const posts:any[]=[];
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:[{...item,free_available:balance>0}],providers:['test'],pricing_requires_chat:false}}));
 await context.route('**/web/commerce/purchases',r=>{
  const body=r.request().postDataJSON();posts.push(body);
  if(body.provider||!balance)return r.fulfill({status:402,json:{error:'payment_required'}});
  balance--;return r.fulfill({json:{available:true,fulfilled:true,feature_key:'video_pass'}});
 });
 const other=await context.newPage();for(const tab of [page,other]){
  await tab.goto('/#chats/chat1');await tab.getByRole('button',{name:'Open actions menu'}).click(); await tab.getByRole('button',{name:'Subscription and payment',exact:true}).click();
  await tab.getByRole('button',{name:/Scene video access/}).click();await expect(tab.getByRole('button',{name:'Use an available benefit'})).toBeEnabled();
 }
 await Promise.all([page,other].map(p=>p.getByRole('button',{name:'Use an available benefit'}).click()));
 for(const p of [page,other])await expect(p.getByText('You’re all set')).toBeVisible();
 expect(posts).toHaveLength(1);expect(posts[0].provider).toBeUndefined();expect(posts[0].client_message_id).toBeTruthy();expect(balance).toBe(0);
 await other.close();await page.reload();await page.getByRole('button',{name:'Open actions menu'}).click(); await page.getByRole('button',{name:'Subscription and payment',exact:true}).click();await page.getByRole('button',{name:/Scene video access/}).click();
 await page.getByRole('button',{name:'New purchase'}).click();
 await expect(page.getByRole('button',{name:'Use an available benefit'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Confirm purchase'})).toBeEnabled();expect(posts).toHaveLength(1);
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
 await mockApp(context,{chats:1});
 const sku='reader-pass',id='30000000-0000-4000-8000-000000000101',price={amount:'7',currency:'RUB'};
 let clientId='',posts=0,lookups=0;
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:clientId?[]:[{sku,kind:'feature',feature_key:'scene_unlock',title:'Reader pass',description:'Fixture',price,providers:['test'],requires_chat:true,free_available:false}],providers:['test'],pricing_requires_chat:false}}));
 const receipt={purchase_id:id,status:'fulfilled',sku,kind:'feature',provider:'test',price,checkout_url:null};
 await context.route('**/web/commerce/purchases**',r=>{
  if(r.request().method()==='POST'){posts++;clientId=r.request().postDataJSON().client_message_id;return r.abort('connectionreset');}
  const url=new URL(r.request().url());
  if(url.pathname.endsWith('/purchases')){lookups++;expect(url.searchParams.get('client_message_id')).toBe(clientId);}
  else expect(url.pathname).toBe('/web/commerce/purchases/'+id);
  return r.fulfill({json:receipt});
 });
 await page.goto('/#chats/chat1');await page.getByRole('button',{name:'Open actions menu'}).click(); await page.getByRole('button',{name:'Subscription and payment',exact:true}).click();
 await page.getByRole('button',{name:/Reader pass/}).click();await page.getByRole('button',{name:'Confirm purchase'}).click();
 await expect(page.getByRole('alert')).toBeVisible();await page.reload();
 await expect(page.getByText('Purchase completed',{exact:true})).toBeVisible();expect(posts).toBe(1);expect(lookups).toBe(1);
 const stored=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('mp:purchase:')).map(k=>JSON.parse(localStorage.getItem(k)!)));
 expect(stored).toHaveLength(1);expect(stored[0]).toMatchObject({purchaseId:id,clientMessageId:clientId,receiptNotified:true});
});
