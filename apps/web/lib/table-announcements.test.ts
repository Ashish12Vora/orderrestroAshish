import test from 'node:test';
import assert from 'node:assert/strict';
import { attentionChanges, formatAttentionAnnouncement, type AttentionRow } from './table-announcements.ts';

const row = (id: string, state: string, extra: Partial<AttentionRow> = {}): AttentionRow => ({
  id, number: id.toUpperCase(), name: null, state, ...extra,
});
const t = (key: string, vars: Record<string, string | number> = {}) =>
  key.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));

test('initial load is silent and remembered', () => {
  const { changes, next } = attentionChanges(new Map(), [row('a', 'ATTENTION_REQUIRED'), row('b', 'PAYMENT_PENDING')]);
  assert.deepEqual(changes, []);
  assert.equal(next.get('a'), 'ATTENTION_REQUIRED');
  assert.equal(next.get('b'), 'PAYMENT_PENDING');
});

test('a table entering an attention state is announced once', () => {
  const seen = new Map([['a', 'OPEN']]);
  const first = attentionChanges(seen, [row('a', 'ATTENTION_REQUIRED')]);
  assert.equal(first.changes.length, 1);
  assert.equal(first.changes[0].from, 'OPEN');
  assert.equal(first.changes[0].to, 'ATTENTION_REQUIRED');
  // The next poll with the same state (new array identity) does not repeat it.
  const second = attentionChanges(first.next, [row('a', 'ATTENTION_REQUIRED')]);
  assert.deepEqual(second.changes, []);
});

test('leaving an attention state is announced as cleared', () => {
  const { changes } = attentionChanges(new Map([['a', 'PAYMENT_PENDING']]), [row('a', 'SETTLED')]);
  assert.equal(changes.length, 1);
  assert.equal(formatAttentionAnnouncement(changes[0], t), 'Table A: attention cleared');
});

test('routine transitions between non-attention states are not announced', () => {
  const { changes } = attentionChanges(new Map([['a', 'OPEN']]), [row('a', 'ORDER_PROCESSING')]);
  assert.deepEqual(changes, []);
});

test('attention to attention (pending -> needs attention) is announced', () => {
  const { changes } = attentionChanges(new Map([['a', 'PAYMENT_PENDING']]), [row('a', 'ATTENTION_REQUIRED')]);
  assert.equal(changes.length, 1);
  assert.equal(formatAttentionAnnouncement(changes[0], t), 'Table A: needs attention');
});

test('messages use the table name when set, else the translated number', () => {
  const named = attentionChanges(new Map([['a', 'OPEN']]), [row('a', 'PAYMENT_PENDING', { name: 'Patio 3' })]);
  assert.equal(formatAttentionAnnouncement(named.changes[0], t), 'Table Patio 3: payment pending');
  const unnamed = attentionChanges(new Map([['a', 'OPEN']]), [row('a', 'PAYMENT_PENDING')]);
  assert.equal(formatAttentionAnnouncement(unnamed.changes[0], t), 'Table A: payment pending');
});
