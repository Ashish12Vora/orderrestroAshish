import test from 'node:test';
import assert from 'node:assert/strict';
import { reorderLines } from './reorder.js';

const dish = (id, extra = {}) => ({ id, name: id, price: 100, taxRate: 5, sellOffline: true, ...extra });
const sold = (id, quantity, extra = {}) => ({ menuItemId: id, name: id, baseName: id, price: 100, quantity, ...extra });

test('lines come back at today\'s price with their notes', () => {
  const r = reorderLines({ items: [sold('Dosa', 2, { note: 'no onion' })] }, [dish('Dosa', { price: 130 })]);
  assert.equal(r.skipped.length, 0);
  assert.equal(r.lines[0].qty, 2);
  assert.equal(r.lines[0].note, 'no onion');
  assert.equal(r.lines[0].line.item.price, 130);
});

test('a removed, sold-out or paused dish is skipped and named, the rest still come back', () => {
  const r = reorderLines(
    { items: [sold('Gone', 1), sold('Out', 1), sold('Paused', 1), sold('Ok', 1)] },
    [dish('Out', { soldOut: true }), dish('Paused'), dish('Ok')],
    { isPaused: (d) => d.id === 'Paused' },
  );
  assert.deepEqual(r.skipped, ['Gone', 'Out', 'Paused']);
  assert.deepEqual(r.lines.map((l) => l.item.id), ['Ok']);
});

test('half portion and add-ons are rebuilt; an add-on that no longer exists is dropped not invented', () => {
  const pizza = dish('Pizza', { halfPrice: 60, options: [{ id: 'g', name: 'Extra', min: 0, max: 2, choices: [{ id: 'c1', name: 'Cheese', price: 20 }] }] });
  const r = reorderLines({ items: [sold('Pizza', 1, { portion: 'HALF', modifierIds: ['c1', 'gone'] })] }, [pizza]);
  assert.equal(r.lines[0].line.portion, 'HALF');
  assert.equal(r.lines[0].line.item.price, 80);
  assert.deepEqual(r.lines[0].line.mods.map((m) => m.id), ['c1']);
});

test('a required choice that is no longer valid skips the line; stock caps the quantity', () => {
  const req = dish('Thali', { options: [{ id: 'g', name: 'Curry', min: 1, max: 1, choices: [{ id: 'new', name: 'Dal', price: 0 }] }] });
  assert.deepEqual(reorderLines({ items: [sold('Thali', 1, { modifierIds: ['old'] })] }, [req]).skipped, ['Thali']);
  const r = reorderLines({ items: [sold('Tea', 5)] }, [dish('Tea', { stock: 3 })]);
  assert.equal(r.lines[0].qty, 3);
  assert.deepEqual(reorderLines({ items: [sold('Tea', 1)] }, [dish('Tea', { stock: 0 })]).skipped, ['Tea']);
});
