import test from 'node:test';
import assert from 'node:assert/strict';
import {activeAuthIntentKey,makeAuthIntent,parseAuthIntent,readEntry,readAuthReturn,validChatCode} from '../../src/lib/authIntent';

const authId='00000000-0000-4000-8000-000000000001',owner='u123abcd',chat='c123abcd';
test('Supabase UUID and internal account code remain distinct across a bounded link intent',()=>{
 const i=makeAuthIntent('link','chat',chat,authId,owner);
 const parse=(patch:object={},now=Date.now())=>parseAuthIntent(JSON.stringify({...i,...patch}),now);
 assert.deepEqual(parse(),i);
 for(const patch of [{owner:authId},{authId:owner},{chat:'https://untrusted.invalid'},{target:'profile'},{expires:i.expires+1000}])assert.equal(parse(patch),null);
 assert.equal(parse({},i.expires),null);
 assert.notEqual(activeAuthIntentKey('api-a','auth-a'),activeAuthIntentKey('api-b','auth-a'));
 assert.notEqual(activeAuthIntentKey('api-a','auth-a'),activeAuthIntentKey('api-a','auth-b'));
});
test('Telegram entry accepts only a local active-chat key shape; callback snapshot retains no OAuth code',()=>{
 assert.equal(readEntry(new URL('https://local.invalid/?entry=telegram&chat='+chat)),chat);
 for(const bad of ['C123abcd','c123ab','c123abcd/evil','https://other.invalid/',null]){
  assert.equal(validChatCode(bad),false);assert.equal(readEntry(new URL('https://local.invalid/?entry=telegram&chat='+encodeURIComponent(String(bad)))),null);
 }
 assert.equal(readEntry(new URL('https://local.invalid/?chat='+chat)),undefined);
 assert.deepEqual(readAuthReturn(new URL('https://local.invalid/?auth_return='+authId+'&code=private')), {id:authId,present:true,code:true,failed:false});
 assert.equal(readAuthReturn(new URL('https://local.invalid/#error_code=access_denied')).failed,true);
});

test('email management is limited to an owned, in-profile email link',()=>{
 const i={...makeAuthIntent('link','profile',null,authId,owner),method:'email',phase:'email',manageEmail:true};
 const parse=(patch={})=>parseAuthIntent(JSON.stringify({...i,...patch}));
 assert.deepEqual(parse(),i);
 for(const patch of [{method:'google'},{target:'chat',chat},{operation:'signin',target:'home'},{authId:null}])assert.equal(parse(patch),null);
});

for(const [target,route] of [['access','profile/access'],['characters','characters']] as const)
test('the exact Telegram '+target+' entry survives a bounded return without carrying a purchase',()=>{
 assert.equal(readEntry(new URL('https://local.invalid/?entry=telegram#'+route)),target);
 assert.equal(readEntry(new URL('https://local.invalid/#'+route)),undefined);
 assert.equal(readEntry(new URL('https://local.invalid/?entry=telegram#'+route+'/other')),null);
 assert.equal(readEntry(new URL('https://local.invalid/?entry=telegram&chat=invalid#'+route)),null);
 assert.equal(readEntry(new URL('https://local.invalid/?entry=telegram&chat='+chat+'#'+route)),chat);
 const intent=makeAuthIntent('handoff',target,null,null,null);
 assert.deepEqual(parseAuthIntent(JSON.stringify(intent)),intent);
 for(const patch of [{method:'google'},{chat},{purchase:{}},{phase:'telegram-proof'}]){
  assert.equal(parseAuthIntent(JSON.stringify({...intent,...patch})),null);
 }
 const proof={...makeAuthIntent('link',target,null,authId,owner),method:'telegram',phase:'telegram-proof'};
 assert.deepEqual(parseAuthIntent(JSON.stringify(proof)),proof);
});
