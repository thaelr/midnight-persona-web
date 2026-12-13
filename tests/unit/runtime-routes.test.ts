import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validCriticalResponse as valid} from '../../src/lib/runtimeContract';
import {ApiError, createGateway} from '../../src/lib/gateway';

test('routes retain their method, prefix and discriminator boundaries', () => {
  const media = '/web/chats/c/media/p';
  const legacyPanel={media_id:'p',photo_url:null,unlocked:false,scene_session_id:'s',
    position:null,count:0,actions:{previous:false,next:false,more:true}};
  assert.equal(valid(media + '/panel', legacyPanel), true);
  assert.equal(valid(media + '/panel', {...legacyPanel,sku:'payment_media_2'}, 'POST'), true);
  assert.equal(valid(media + '/panel', {...legacyPanel,sku:2}), false);
  const delivered = {delivery_id:'d', video_id:'v', status:'delivered', ready_at:null, access_path:'/v', video_url:'https://example.test/v'};
  assert.equal(valid(media + '/video', delivered, 'POST'), true);
  assert.equal(valid(media + '/video', delivered, 'GET'), false);
  assert.equal(valid('/web/commerce/video-deliveries/d', {...delivered, status:'queued'}), false);
  assert.equal(valid('/web/chats/c/messages', {}), false);
  assert.equal(valid('/web/chats/c/messages', {}, 'POST'), true);
  assert.equal(valid('/web/commerce/purchases/receipt', {purchase_id:'bad', unlocked:true, media_id:'p'}), false);
  assert.equal(valid('/web/commerce/purchases/receipt/by-client', {}), true);
  assert.equal(valid('/web/unknown', null), false);
  const event = {cursor:'1', created_at:'now', type:'operation_status', data:{operation_id:'o',status:'completed'}};
  assert.equal(valid('/web/chats/c/events', {cursor:'1',events:[event]}), true);
  assert.equal(valid('/web/chats/c/events', {cursor:'1',events:[{...event,type:'message'}]}), false);
});

test('history and continuation accept partial panel metadata with URLs only on granted photos',()=>{
  const photo={media_id:'p',media_kind:'photo',scene_session_id:'s',panel_id:'5',panel_media_id:'p',
    anchor_message_id:'t:2',created_at:null};
  const locked={...photo,unlocked:false,sku:'p',conditions:{price:null,price_required:1}};
  const page={messages:[],next_before:null,panel_media:[locked,{...photo,unlocked:true,photo_url:'https://media.test/owned'}]};
  for(const path of ['/web/chats/c/messages','/web/chats/c/continuation']){
    assert.equal(valid(path,page),true);
    assert.equal(valid(path,{...page,panel_media:[{...locked,panel_id:undefined}]}),false);
    assert.equal(valid(path,{...page,panel_media:[{...locked,photo_url:'https://media.test/closed'}]}),false);
  }
});

test('the client accepts the legacy profile and only stores the published quota error fields', async () => {
  const profile = {user_id:'u', language:'en', age_confirmed_at:null, terms_accepted_at:null, needs_language_selection:false, entitlements:{}};
  const quota = {used:10,limit:10,registered_limit:20,registration_available:true};
  assert.equal(valid('/web/auth/bootstrap', profile), true);
  assert.equal(valid('/web/auth/bootstrap', {...profile,registered:false,auth_methods:[],message_quota:quota}), true);
  assert.equal(valid('/web/me', {...profile,message_quota:{...quota,used:-1}}), false);
  assert.equal(valid('/web/me', {...profile,auth_methods:'email'}), false);
  const api = createGateway(async () => 'local-fixture', {baseUrl:'https://gateway.test',fetchImpl:async () =>
    Response.json({error:'turn_limit',details:{...quota,internal:'fixture-only'}},{status:429})});
  await assert.rejects(api.sendMessage('chat1', {client_message_id:'m',text:'day limit'}), error => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status,429);
    assert.equal(error.code,'turn_limit');
    assert.deepEqual(error.details,quota);
    return true;
  });
});
