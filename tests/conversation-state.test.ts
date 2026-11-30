import test from 'node:test';
import assert from 'node:assert/strict';
import {applyConversationEvent, applyHistory, fresh} from '../src/lib/conversationState';
import type {Message, History} from '../src/lib/types';

const at = '2026-01-01T00:00:00Z';
function row(id: string, client?: string): Message {
  return {id, text:'again', role:'user', source:'web', scene_session_id:null, turn_no:1, created_at:at, client_message_id:client};
}
function page(messages: Message[], cursor: string): History {
  return {messages, next_before:null, event_cursor:cursor, quick_replies:null};
}

test('lost acknowledgement reconciles by original client ID even when text is identical', () => {
  const start = {...fresh(), outgoing: ['a', 'b'].map(id => ({id, text:'again', createdAt:at, status:'failed' as const}))};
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
