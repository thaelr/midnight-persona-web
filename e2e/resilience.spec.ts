import {test,expect} from '@playwright/test';
import {chat,mockApp,userId,webOrigin} from './fixtures';
for(const status of [404,503])test(`A01 dictionary ${status} leaves all configured sign-in choices available`,async({context,page})=>{
 await mockApp(context,{session:false,localizationStatus:status});await page.goto('/');
 for(const name of ['Continue with Telegram','Continue with Google','Continue as a guest'])await expect(page.getByRole('button',{name})).toBeEnabled();
});
test('A02 bootstrap failure preserves session and offers retry/logout, not registration',async({context,page})=>{
 await mockApp(context,{bootstrapStatus:503});await page.goto('/');await expect(page.getByText('Restoring access')).toBeVisible();await expect(page.getByRole('button',{name:'Sign out'})).toBeVisible();await expect(page.getByRole('button',{name:'Continue as a guest'})).toHaveCount(0);
});
test('A06 optional failures do not hide the catalog',async({context,page})=>{
 await mockApp(context,{optionalFailure:true});await page.goto('/#characters');await expect(page.getByRole('button',{name:/Character 1/}).first()).toBeVisible();await expect(page.getByText('That did not work. Please try again.')).toHaveCount(0);
});
test('A12 inactive chats do not load histories/events; active idle chat does not reload snapshots',async({context,page})=>{
 const f=await mockApp(context);await page.goto('/#characters');await page.waitForTimeout(1500);expect(Object.keys(f.counts).filter(p=>/\/(events|messages|media)$/.test(p))).toEqual([]);
 await page.goto('/#chats/chat1');await expect(page.getByRole('log')).toBeVisible();await page.waitForTimeout(3500);expect(f.counts['/web/chats/chat1/messages']).toBe(1);expect(f.counts['/web/chats/chat1/media']).toBe(1);expect(Object.keys(f.counts).some(p=>/chat(?:[2-9]|10)\/(events|messages)/.test(p))).toBe(false);
});
test('A11 imported mode notice is server-driven and appears once',async({context,page})=>{
 await mockApp(context);await page.goto('/#chats/chat1');await expect(page.getByText('The “Hotter” mode is selected')).toBeVisible();await page.reload();await expect(page.getByRole('log')).toBeVisible();await expect(page.getByText('The “Hotter” mode is selected')).toHaveCount(0);
});
test('A16/A17 zero-chat subscription remains available without Web Locks and sends no chat',async({context,page})=>{
 const f=await mockApp(context,{chats:0,locks:false,authMethods:['email']});await page.goto('/#profile');await page.getByRole('button',{name:/^Access & Credits/}).click();await page.getByRole('dialog').getByRole('button',{name:/^Subscription/}).click();await page.getByRole('button',{name:/Base/}).click();await page.getByRole('button',{name:'Continue to payment'}).click();await expect(page.getByText('You’re all set')).toBeVisible();expect(f.purchases).toBe(1);const request=f.writes.find(w=>w.path==='/web/commerce/purchases');expect(request?.body.chat_code).toBeUndefined();expect(request?.body.client_message_id).toBeTruthy();
});
test('A19 legal direct URL, RU/EN query, reload and Back require no Auth/Gateway',async({context,page})=>{
 const f=await mockApp(context,{session:false});await page.goto('/terms?lang=ru');await expect(page.getByRole('heading',{name:'Пользовательское соглашение'})).toBeVisible();await page.getByRole('button',{name:'EN',exact:true}).click();await expect(page).toHaveURL(/\/terms\?lang=en$/);await page.reload();await expect(page.getByRole('heading',{name:'Terms of Service'})).toBeVisible();await page.goBack();await expect(page.getByRole('heading',{name:'Пользовательское соглашение'})).toBeVisible();expect(f.counts).toEqual({});
});
test('A21 failed catalog render leaves profile navigation usable',async({context,page})=>{
 await mockApp(context,{crash:true});await page.goto('/#characters');await expect(page.getByText('This screen is temporarily unavailable')).toBeVisible();await page.getByRole('button',{name:'Profile',exact:true}).click();await expect(page.getByRole('heading',{name:'Profile',exact:true})).toBeVisible();
});
test('A24 narrow viewport and overlay Back retain usable composer',async({context,page})=>{
 await mockApp(context);
 await page.setViewportSize({width:320,height:568});
 await page.goto('/#chats/chat1');
 const field=page.getByRole('textbox');
 const send=page.getByRole('button',{name:'Send message'});
 const back=page.getByRole('button',{name:'Close conversation'});
 await expect(field).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
 for(const button of [send,back]){
  await expect(button).toHaveCSS('width','50px');
  await expect(button).toHaveCSS('height','50px');
  await expect(button.locator('.chat-arrow')).toHaveCSS('width','32px');
 }
 await field.fill('Neutral fixture message');
 // Tap outside the visible arrow, but inside the button.
 await send.click({position:{x:2,y:2}});
 await expect(page.getByText('Neutral fixture message').last()).toBeVisible();
 await back.click({position:{x:48,y:48}});
 await expect(page.getByRole('heading',{name:'Your chats'})).toBeVisible();
});
test('A01 empty dictionaries and a pending namespace never block sign-in',async({context,page})=>{
 await mockApp(context,{session:false});await context.route('**/web/localizations',r=>r.fulfill({json:{languages:[]}}));await context.route('**/web/localizations/en/web',r=>r.abort('timedout'));await page.goto('/');await expect(page.getByRole('button',{name:'Continue with Google'})).toBeEnabled();await expect(page.getByRole('button',{name:'Continue as a guest'})).toBeEnabled();
});
test('A05 logout clears the visible account and leaves no old conversation',async({context,page})=>{
 await mockApp(context);await page.goto('/#profile');await expect(page.getByText('Test reader')).toBeVisible();await page.getByRole('button',{name:'Sign out',exact:true}).click();await expect(page.getByRole('button',{name:'Continue as a guest'})).toBeVisible();await expect(page.getByText('Test reader')).toHaveCount(0);await expect(page.getByRole('log')).toHaveCount(0);
});
test('A07 publications appear only when the server publishes a post, system feed has no composer',async({context,page})=>{
 await mockApp(context);let published=false;await context.route('**/web/publications*',r=>r.fulfill({json:{posts:published?[{id:'post1',title:'Neutral announcement',body:'Fixture publication',published_at:'2026-01-01T00:00:00Z'}]:[],next_before:null}}));await page.clock.install();await page.goto('/#chats');await expect(page.getByRole('heading',{name:'Your chats',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:/Midnight Persona Neutral announcement/})).toHaveCount(0);published=true;await page.clock.runFor(60_100);await page.getByRole('button',{name:/Midnight Persona Neutral announcement/}).click();await expect(page.getByText('Fixture publication')).toBeVisible();await expect(page.getByRole('textbox')).toHaveCount(0);
});
test('A09 uncertain send retries the original ID after reload',async({context,page})=>{
 await mockApp(context);const ids:string[]=[];let fail=true;await context.route('**/web/chats/chat1/messages',async r=>{if(r.request().method()==='POST'){ids.push(r.request().postDataJSON().client_message_id);if(fail){fail=false;return r.abort('failed');}}return r.fallback();});await page.goto('/#chats/chat1');await page.getByRole('textbox').fill('Uncertain fixture');await page.getByRole('button',{name:'Send message'}).click();await expect(page.getByText('Delivery unconfirmed')).toBeVisible();await page.reload();await page.getByRole('button',{name:'Retry',exact:true}).click();await expect(page.getByText('Delivery unconfirmed')).toHaveCount(0);await expect.poll(()=>ids.length).toBe(2);expect(ids[1]).toBe(ids[0]);
});
test('A13 gap rebases snapshot, hidden tab pauses, focus catches up without duplicate messages',async({context,page})=>{
 const f=await mockApp(context);let reads=0;await context.route('**/web/chats/chat1/events*',r=>{reads++;if(reads===1)return r.fulfill({status:409,json:{error:'event_cursor_gap'}});return r.fulfill({json:{cursor:'2',operations:[],events:[{cursor:'2',type:'message',created_at:'2026-01-01T00:00:02Z',data:{id:'stable-reply',role:'assistant',text:'Caught up once',source:'web',scene_session_id:'scene1',turn_no:1,created_at:'2026-01-01T00:00:02Z'}}]}});});await page.clock.install();await page.goto('/#chats/chat1');await page.clock.runFor(2000);await expect(page.getByRole('log').getByText('Caught up once')).toHaveCount(1);expect(f.counts['/web/chats/chat1/messages']).toBe(2);
 await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});const previous=reads;await page.clock.runFor(40_000);expect(reads).toBe(previous);await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});document.dispatchEvent(new Event('visibilitychange'));});await expect.poll(()=>reads).toBeGreaterThan(previous);await expect(page.getByRole('log').getByText('Caught up once')).toHaveCount(1);
});
test('A14 panel uses the owned anchor, server 1/N, and a closed offer without its URL',async({context,page})=>{
 await mockApp(context,{chats:1});const photo='10000000-0000-4000-8000-000000000001',next='10000000-0000-4000-8000-000000000002',locked='10000000-0000-4000-8000-000000000003';let selected=photo;let offer=false;const actions:string[]=[];
 await context.route('**/web/chats/chat1/media',r=>r.fulfill({json:{media:[{unlocked:true,media_id:photo,media_kind:'photo',photo_url:webOrigin+'/neutral.svg',panel_media_id:photo,scene_session_id:'scene1',created_at:'2026-01-01T00:00:00Z'}],video_deliveries:[]}}));
 await context.route('**/web/chats/chat1/media/*/panel*',r=>{if(r.request().method()==='POST'){const input=r.request().postDataJSON();actions.push(input.action);if(input.action==='photo_next')selected=next;if(input.action==='photo_regen')offer=true;}return r.fulfill({json:{media_id:selected,photo_url:webOrigin+'/neutral.svg?selected='+selected,unlocked:true,scene_session_id:'scene1',position:selected===photo?1:2,count:2,actions:{previous:true,next:true,more:true},...(offer?{offer:{media_id:locked,sku:'photo-fixture',conditions:{price:{amount:'5',currency:'USD'},price_required:5}}}:{})}});});
 await context.route('**/web/chats/chat1/media/*/video',r=>r.fulfill({json:{media_id:selected,animation_available:false,direct_available:false,video_id:null,full_active:false,video_pass_active:false,panel_delivered:false,scene_session_id:'scene1'}}));
 await page.goto('/#chats/chat1');await expect(page.getByLabel('Photo position')).toHaveText('1/2');await page.getByRole('button',{name:'Next item',exact:true}).click();await expect(page.getByLabel('Photo position')).toHaveText('2/2');await page.getByRole('button',{name:'Another photo'}).click();await expect(page.getByRole('dialog',{name:'Purchase'})).toBeVisible();expect(actions).toEqual(['photo_next','photo_regen']);expect(await page.locator('img').evaluateAll(images=>images.some(img=>img.src.includes('10000000-0000-4000-8000-000000000003')))).toBe(false);
});

test('A18 Commerce failure leaves profile editing and catalog available',async({context,page})=>{await mockApp(context);await context.route('**/web/commerce/catalog*',r=>r.fulfill({status:503,json:{error:'unavailable'}}));await page.goto('/#profile');await page.getByRole('button',{name:/Test reader/}).click();await expect(page.getByLabel('Your name',{exact:true})).toBeEditable();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);await page.getByRole('button',{name:'Girls',exact:true}).click();await expect(page.getByRole('button',{name:/Character 1/}).first()).toBeVisible();});

test('VideoPass panel keeps the selected photo, its paired video and one card after refresh',async({context,page})=>{
 test.setTimeout(60_000);
 await mockApp(context,{chats:1,photoSize:240});
 const photos=[1,2,3].map(n=>'10000000-0000-4000-8000-00000000000'+n);
 const source='10000000-0000-4000-8000-000000000004',id='20000000-0000-4000-8000-000000000001';
 const picture=(photo:string)=>webOrigin+'/neutral.svg?photo='+photo;
 const panel='8123',scene='scene1';let alternate=false,started=0,requests=0,activeScene=scene;
 await context.route('**/web/chats',r=>r.fulfill({json:{chats:[{...chat(1),scene_session_id:activeScene}]}}));
 function receipt(){
  const same=!alternate,ready=started+(same?5000:7000);
  return {delivery_id:id,video_id:id,status:Date.now()>=ready?'delivered':'queued',panel_id:panel,scene_session_id:scene,
   requested_photo_uuid:photos[1],source_photo_uuid:same?photos[1]:source,same_photo:same,source_photo_url:picture(same?photos[1]:source),
   source_photo_reveal_at:new Date(started+2000).toISOString(),ready_at:new Date(ready).toISOString(),
   access_path:'/web/commerce/video-deliveries/'+id};
 }
 await context.route('**/web/chats/chat1/media',r=>r.fulfill({json:{
  media:photos.map((media_id,i)=>({media_id,media_kind:'photo',unlocked:true,photo_url:picture(media_id),panel_media_id:photos[0],
   panel_id:panel,scene_session_id:scene,created_at:new Date(Date.UTC(2026,0,1,0,0,i)).toISOString()})),
  video_deliveries:started?[receipt()]:[]}}));
 await context.route('**/web/chats/chat1/media/*/panel*',r=>{
  const url=new URL(r.request().url());expect(url.pathname.split('/').at(-2)).toBe(photos[0]);
  const input=r.request().method()==='POST'?r.request().postDataJSON():null;
  let i=photos.indexOf(input?.current_media_id??url.searchParams.get('current_media_id')??photos[0]);expect(i).toBeGreaterThanOrEqual(0);
  if(input)i=(i+(input.action==='photo_next'?1:-1)+photos.length)%photos.length;
  return r.fulfill({json:{media_id:photos[i],photo_url:picture(photos[i]),unlocked:true,scene_session_id:scene,
   position:i+1,count:photos.length,actions:{previous:true,next:true,more:false}}});
 });
 await context.route('**/web/chats/chat1/media/*/video',r=>{
  const selected=new URL(r.request().url()).pathname.split('/').at(-2);
  if(r.request().method()==='POST'){expect(selected).toBe(photos[1]);requests++;started=Date.now();return r.fulfill({json:receipt()});}
  return r.fulfill({json:{media_id:selected,animation_available:selected===photos[1]&&!started,
   video_id:id,direct_available:selected===photos[1]&&!started,full_active:false,video_pass_active:true,panel_delivered:Boolean(started),scene_session_id:scene}});
 });
 await context.route('**/web/commerce/video-deliveries/*',r=>r.fulfill({json:{...receipt(),video_url:'https://gateway.test/fixture.mp4'}}));
 await context.route('**/fixture.mp4',r=>r.fulfill({status:204}));
 const card=page.locator('.chat-photo-panel'),next=card.getByRole('button',{name:'Next item'}),prev=card.getByRole('button',{name:'Previous item'});
 const visiblePhoto=async(photo:string)=>expect(card.locator('[data-photo-id]')).toHaveAttribute('data-photo-id',photo);
 for(const alternative of [false,true]){
  alternate=alternative;started=0;requests=0;activeScene=scene;
  await page.goto('/#chats/chat1');await page.reload();
  await expect(card).toHaveCount(1);await visiblePhoto(photos[0]);await next.click();await visiblePhoto(photos[1]);
  const actions=card.locator('.chat-media-actions');
  const height=(await actions.boundingBox())!.height;
  await card.getByRole('button',{name:/Animate photo/}).click();
  if(alternate){
   await expect(card.locator('[data-photo-id]')).toHaveAttribute('data-photo-id',source,{timeout:5000});
   expect((await actions.boundingBox())!.height).toBe(height);
  }
  await expect(card.locator('video')).toHaveCount(1,{timeout:12_000});
  expect((await actions.boundingBox())!.height).toBe(height);
  await next.click();await visiblePhoto(photos[2]);await prev.click();await expect(card.locator('video')).toHaveCount(1);
  if(alternate){await prev.click();await visiblePhoto(source);}
  await prev.click();await visiblePhoto(photos[1]);await prev.click();await visiblePhoto(photos[0]);
  await next.click();await visiblePhoto(photos[1]);
  if(alternate){await next.click();await visiblePhoto(source);}
  await next.click();await expect(card.locator('video')).toHaveCount(1);
  await expect(card.getByLabel('Photo position')).toHaveText(alternate?'4/5':'3/4');
  await prev.click();await visiblePhoto(alternate?source:photos[1]);
  if(alternate){await prev.click();await visiblePhoto(photos[1]);}
  await prev.click();await visiblePhoto(photos[0]);
  expect(requests).toBe(1);
  activeScene='replacement-scene';await page.reload();
  await expect(page.locator('.chat-media')).toHaveCount(0);
 }
});

for(const feature of ['scene_unlock','video_pass'])test(`an offered ${feature} can renew a saved receipt once; a newly active grant cannot`,async({context,page})=>{
 await mockApp(context);
 const sku='renew-'+feature,old='00000000-0000-4000-8000-000000001201',next='00000000-0000-4000-8000-000000001202';
 const product={sku,kind:'feature',show_in_panel:true,feature_key:feature,title:'Available scene purchase',description:'Fixture',
   requires_chat:true,providers:['test'],price:{amount:'10',currency:'RUB'},scene_session_id:'scene1',
   ...(feature==='video_pass'?{purchase_variant:'standard'}:{})};
 const key=`mp:purchase:${encodeURIComponent('https://gateway.test')}:${userId}:chat1:${sku}::renew`+
   (feature==='video_pass'?':scene1:standard':'');
 await context.addInitScript(({key,old})=>localStorage.setItem(key,JSON.stringify({clientMessageId:'previous-attempt',provider:'test',purchaseId:old})),{key,old});
 let offered=true;const posts:string[]=[];
 await context.route('**/web/commerce/catalog*',r=>r.fulfill({json:{products:offered?[product]:[],providers:['test'],pricing_requires_chat:false}}));
 await context.route('**/web/commerce/purchases**',r=>{
   const req=r.request(),create=req.method()==='POST';
   if(create){posts.push(req.postDataJSON().client_message_id);offered=false;}
   return r.fulfill({json:{purchase_id:create?next:req.url().split('/').at(-1),status:'fulfilled',kind:'feature',sku,provider:'test',price:product.price,
     checkout_url:null,media_id:null,created_at:'2026-11-01T00:00:00Z',updated_at:'2026-11-01T00:00:00Z'}});
 });
 await page.goto('/#chats/chat1');
 await page.getByRole('button',{name:'Open actions menu'}).click(); await page.getByRole('button',{name:'Access & Credits',exact:true}).click();
 await page.getByRole('button',{name:/Available scene purchase/}).click();
 await expect(page.getByRole('button',{name:'New purchase'})).toBeVisible();
 expect(posts).toEqual([]);
 await page.getByRole('button',{name:'New purchase'}).click();
 await page.getByRole('button',{name:'Continue to payment'}).click();
 await expect(page.getByRole('heading',{name:'You’re all set'})).toBeVisible();
 await expect(page.getByRole('button',{name:'New purchase'})).toHaveCount(0);
 expect(posts).toHaveLength(1);expect(posts[0]).not.toBe('previous-attempt');
});
