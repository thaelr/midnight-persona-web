import test from 'node:test';
import assert from 'node:assert/strict';
import {addressedPhoto, applyConversationEvent, applyHistory, applyPhotoAccess, denyConversationRead, reconcileGallery, fresh} from '../../src/lib/conversationState';
import type {Message, History, WebEvent, MediaAccess} from '../../src/lib/types';

const at = '2026-01-01T00:00:00Z';
function row(id: string, client?: string): Message {
  return {id, text:'again', role:'user', source:'web', scene_session_id:'a', turn_no:1, created_at:at, client_message_id:client};
}
function page(messages: Message[], cursor: string): History {
  return {messages, next_before:null, event_cursor:cursor, quick_replies:null};
}

test('lost acknowledgement reconciles by original client ID even when text is identical', () => {
  const start = {...fresh(), outgoing: ['a', 'b'].map(id => ({id, text:'again', scene_session_id:'a', createdAt:at, status:'failed' as const}))};
  const message = row('42', 'b');
  const first = applyHistory(start, page([message], '7'));
  const replay = applyConversationEvent(first, {type:'message', data:message, cursor:'7', created_at:at}, true);
  assert.deepEqual(replay.outgoing.map(item => item.id), ['a']);
  assert.deepEqual(replay.messages, [message]);
  assert.equal(replay.cursor, '7');
});

test('pagination and an overlapping snapshot retain current cursor, explicit rebase replaces it', () => {
  let state = applyHistory(fresh(), page([row('b')], '8'));
  state = applyHistory(state, page([row('a'), row('b')], '2'), 'before-b');
  state = applyHistory(state, page([row('c')], '5'));
  assert.deepEqual(state.messages.map(m => m.id), ['a','b','c']);
  assert.equal(state.cursor, '8');
  const rebased = applyHistory(state, page([row('c')], '11'), undefined, true);
  assert.deepEqual(rebased.messages.map(m => m.id), ['c']);
  assert.equal(rebased.cursor, '11');
});

test('addressed offers and grants merge by scene and media, preserving the original panel and reply',()=>{
 const offer={type:'media_offer',cursor:'6',created_at:at,data:{media_kind:'photo',media_id:'photo',sku:'std',price:null,price_required:0,
  panel_id:'14',panel_media_id:'root',anchor_message_id:'t:8',scene_session_id:'a',turn_no:8}} satisfies WebEvent;
 const foreign={...offer,data:{...offer.data,panel_id:'15',scene_session_id:'b'}};
 const opened:MediaAccess={unlocked:true,media_kind:'photo',media_id:'photo',photo_url:'https://media.test/photo',
  scene_session_id:'a',panel_id:'14'};
 const active={...fresh(),sceneSessionId:'a',loaded:true};
 assert.strictEqual(applyConversationEvent(active,foreign,true),active);
 const pending=applyConversationEvent(active,offer,true);
 assert.deepEqual(pending.gallery.map(x=>x.unlocked),[false]);
 assert.equal(pending.media.length,0);
 const state=applyPhotoAccess(pending,opened);
 const replay=applyConversationEvent(state,offer,true);
 const row=replay.gallery.find(item=>item.scene_session_id==='a');
 assert.ok(row?.unlocked);assert.equal(row.photo_url,opened.photo_url);
 assert.equal(row.anchor_message_id,'t:8');assert.equal(row.panel_media_id,'root');assert.equal(row.created_at,at);
 assert.ok(!replay.gallery.some(item=>item.scene_session_id==='b'));
 const fromEvent=applyConversationEvent(pending,{...offer,type:'media_unlocked',data:{...offer.data,photo_url:opened.photo_url}},true);
 assert.deepEqual(fromEvent.gallery,replay.gallery);
 const legacy={...offer,data:{...offer.data,anchor_message_id:undefined}};
 assert.equal(addressedPhoto(legacy),undefined);assert.equal(applyConversationEvent(active,legacy,true).media.length,1);
});

test('an in-flight gallery read preserves newer confirmations; an authoritative later read can revoke them',()=>{
 const locked={unlocked:false as const,media_id:'first',media_kind:'photo' as const,scene_session_id:'a',panel_id:'2',panel_media_id:'first',
  anchor_message_id:'t:5',sku:'std',conditions:{price:null,price_required:0}};
 const initial={...fresh(),gallery:[locked]};
 const granted=applyPhotoAccess(initial,{unlocked:true,media_id:'first',media_kind:'photo',scene_session_id:'a',photo_url:'https://media.test/first'});
 assert.deepEqual(reconcileGallery(granted.gallery,initial.gallery,[locked]),granted.gallery);
 assert.deepEqual(reconcileGallery(granted.gallery,initial.gallery,[]),granted.gallery);
 const duplicate=applyPhotoAccess(granted,{unlocked:true,media_id:'first',media_kind:'photo',scene_session_id:'a',photo_url:'https://media.test/first',created_at:'2026-02-02T00:00:00Z'});
 assert.strictEqual(duplicate.gallery,granted.gallery);
 assert.deepEqual(reconcileGallery(duplicate.gallery,granted.gallery,[locked]),[locked]);
 assert.deepEqual(reconcileGallery(granted.gallery,granted.gallery,[]),[]);
});

test('a photo offer received during a read preserves the grant from history or gallery',()=>{
 const event={type:'media_offer',cursor:'6',created_at:at,data:{
  media_kind:'photo',media_id:'photo',scene_session_id:'a',panel_id:'2',panel_media_id:'photo',
  anchor_message_id:'t:5',turn_no:5,sku:'std',price:null,price_required:0,
 }} satisfies WebEvent;
 const empty={...fresh(),sceneSessionId:'a',loaded:true};
 const offered=applyConversationEvent(empty,event,true);
 const grant={unlocked:true as const,media_kind:'photo' as const,media_id:'photo',scene_session_id:'a',
  photo_url:'https://media.test/photo'};
 const expected={...grant,panel_id:'2',panel_media_id:'photo',anchor_message_id:'t:5'};
 for(const initial of [empty,offered]){
  const pending=applyConversationEvent(initial,event,true);
  assert.equal(pending.gallery[0]?.unlocked,false);
  assert.deepEqual(reconcileGallery(pending.gallery,initial.gallery,[grant]),[expected]);
  const history={...page([row('b')],'9'),panel_media:[grant]};
  assert.deepEqual(applyHistory(pending,history,undefined,false,'a',initial.gallery).gallery,[expected]);
 }
});

test('history pages merge panel membership by scene and preserve newer grants and revocations',()=>{
 const lock={unlocked:false as const,media_id:'photo',media_kind:'photo' as const,scene_session_id:'a',
  panel_id:'2',panel_media_id:'photo',anchor_message_id:'t:5',created_at:at,sku:'std',conditions:{price:null,price_required:0}};
 const grant={unlocked:true as const,media_id:lock.media_id,media_kind:lock.media_kind,scene_session_id:lock.scene_session_id,
  panel_id:lock.panel_id,panel_media_id:lock.panel_media_id,anchor_message_id:lock.anchor_message_id,created_at:at,
  photo_url:'https://media.test/photo'};
 const other={...grant,scene_session_id:'b'};
 const start={...fresh(),gallery:[other,lock]};
 const snapshot={...page([row('b')],'9'),scene_session_id:'a',panel_media:[grant,grant]};
 const hydrated=applyHistory(start,snapshot);
 assert.deepEqual(hydrated.messages,[row('b')]);
 assert.deepEqual(hydrated.gallery,[other,grant]);
 const again=applyHistory(hydrated,{...snapshot,messages:[row('a')]},'previous');
 assert.deepEqual(again.gallery,[other,grant]);
 assert.deepEqual(again.messages,[row('a'),row('b')]);
 const lockedAfterRequest={...hydrated,gallery:reconcileGallery(hydrated.gallery,hydrated.gallery,[other,lock])};
 assert.deepEqual(applyHistory(lockedAfterRequest,snapshot,undefined,true,'a',hydrated.gallery).gallery,[other,lock]);
 const removedAfterRequest={...hydrated,gallery:[other]};
 assert.deepEqual(applyHistory(removedAfterRequest,snapshot,undefined,true,'a',hydrated.gallery).gallery,[other]);
 const staleLock={...snapshot,panel_media:[lock]};
 assert.deepEqual(applyHistory(hydrated,staleLock,undefined,true,'a',start.gallery).gallery,[other,grant]);
 assert.deepEqual(reconcileGallery(lockedAfterRequest.gallery,hydrated.gallery,[other,grant]),[other,lock]);
});

test('denied reads remove local media URLs while retaining this owner’s unconfirmed writes and cursor',()=>{
 const state={...fresh(),cursor:'9',messages:[row('private')],operations:{pending:{status:'processing',action:'message'}},
  outgoing:[{id:'pending-client',text:'Private draft',createdAt:at,status:'accepted' as const,operationId:'pending'}],
  gallery:[{unlocked:true as const,media_id:'private-photo',media_kind:'photo' as const,photo_url:'https://media.test/private'}]};
 const denied=denyConversationRead(state,'Unavailable');
 assert.equal(denied.accessDenied,true);assert.deepEqual(denied.messages,[]);assert.deepEqual(denied.gallery,[]);
 assert.equal(denied.cursor,'9');assert.strictEqual(denied.outgoing,state.outgoing);assert.strictEqual(denied.operations,state.operations);
});

test('panel metadata arriving after a gallery read starts cannot reauthorize a revoked grant',()=>{
 const grant={unlocked:true as const,media_kind:'photo' as const,media_id:'p',scene_session_id:'scene',panel_id:'1',photo_url:'https://media.test/p'};
 const started=applyPhotoAccess(fresh(),grant);
 const enriched=applyPhotoAccess(started,{...grant,panel_media_id:'root',anchor_message_id:'t:1'});
 const locked={unlocked:false as const,media_kind:'photo' as const,media_id:'p',scene_session_id:'scene',sku:'p',conditions:{price:null,price_required:1}};
 const [revoked]=reconcileGallery(enriched.gallery,started.gallery,[locked]);
 assert.equal(revoked.unlocked,false);assert.ok(!('photo_url' in revoked));assert.equal(revoked.anchor_message_id,'t:1');assert.equal(revoked.panel_media_id,'root');
 assert.deepEqual(reconcileGallery(enriched.gallery,started.gallery,[]),[]);
 const changed=applyPhotoAccess(started,{...grant,photo_url:'https://media.test/new'});
 assert.deepEqual(reconcileGallery(changed.gallery,started.gallery,[locked]),changed.gallery);
});


test('a scene confirmation rebases display without losing owned gallery or operation recovery',()=>{
 const owned={unlocked:true as const,media_id:'old-photo',media_kind:'photo' as const,scene_session_id:'a',photo_url:'https://media.test/old'};
 const previous={...applyHistory(fresh(),{...page([row('old')],'4'),next_before:'older'}),
   gallery:[owned],operations:{skip:{status:'accepted',action:'reset'}}};
 const status=(status:'completed'|'failed')=>({type:'operation_status' as const,data:{
   operation_id:'skip',event_id:'skip',action:'reset' as const,status,error_code:null},cursor:'5',created_at:at});
 assert.deepEqual(applyConversationEvent(previous,status('failed'),true).messages,previous.messages);
 const changed=applyConversationEvent(previous,{type:'scene',data:{scene_session_id:'b',scene_mode:'fast',character_i:1,turn_no:1,scene_turn_no:-1},cursor:'6',created_at:at},true);
 assert.equal(changed.sceneSessionId,'b');assert.equal(changed.nextBefore,null);assert.deepEqual(changed.messages,[]);
 assert.deepEqual(changed.gallery,[owned]);assert.strictEqual(changed.operations,previous.operations);
 const snapshot=applyHistory(changed,{...page([{...row('new'),scene_session_id:'b'}],'8'),scene_session_id:'b'},undefined,true);
 assert.deepEqual(applyHistory(snapshot,{...page([row('late')],'9'),scene_session_id:'a'},'old-cursor').messages,snapshot.messages);
 assert.strictEqual(applyConversationEvent(snapshot,{type:'message',data:row('late'),cursor:'9',created_at:at},true),snapshot);
 const recovered=applyConversationEvent(snapshot,status('completed'),true);
 assert.equal(recovered.operations.skip?.status,'completed');assert.equal(recovered.cursor,'8');
});
