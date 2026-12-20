import assert from 'node:assert/strict';
import test from 'node:test';
import { addOnsText, parseAddOns, applyServerDishChoice, remapSalesToServer } from './local.js';

test('a decimal-comma add-on keeps its price when the menu is edited again', () => {
  const choices = parseAddOns('Cheese = 2,50\nIce', [], 'pt-BR');
  assert.deepEqual(choices.map(({ name, price }) => [name, price]), [['Cheese', 2.5], ['Ice', 0]]);
  const text = addOnsText({ options: [{ choices }] }, 'pt-BR');
  assert.equal(text, 'Cheese = 2,50\nIce');
  assert.deepEqual(parseAddOns(text, choices, 'pt-BR'), choices);
});

const serverMenu = [
  { id: 'dish-tea', name: 'Tea', price: 10, halfPrice: 6, options: [{ choices: [{ id: 'mod-sugar', name: 'Sugar', price: 0 }] }] },
  { id: 'dish-cake', name: 'Cake', price: 20, sellOffline: true, options: [] },
  { id: 'dish-combo', name: 'Combo', price: 30, sellOffline: false, options: [] },
];

function mockStore(sales) {
  const saved = [];
  return { saved, store: { pending: async () => sales, put: async (s) => saved.push(s) } };
}

test('a phone-only dish and its add-ons are matched to the server menu case-insensitively', async () => {
  const sale = {
    id: 's1', status: 'pending', items: [
      { menuItemId: 'loc-a', name: 'Tea (Half) + Sugar', baseName: 'tea', portion: 'HALF', mods: [{ id: 'loc-m', name: 'SUGAR', price: 0 }] },
    ],
  };
  const { saved, store } = mockStore([sale]);
  const r = await remapSalesToServer(serverMenu, { salesStore: store });
  assert.deepEqual(r, { matched: 1, unmatched: 0, dishes: [] });
  assert.equal(sale.items[0].menuItemId, 'dish-tea');
  assert.deepEqual(sale.items[0].modifierIds, ['mod-sugar']);
  assert.equal(sale.status, 'pending');
  assert.equal(saved.length, 1);
});

test('a renamed dish is refused with its name and a specific reason', async () => {
  const sale = {
    id: 's2', status: 'pending', items: [
      { menuItemId: 'loc-a', name: 'Chai', baseName: 'Chai', mods: [] },
    ],
  };
  const { store } = mockStore([sale]);
  const r = await remapSalesToServer(serverMenu, { salesStore: store });
  assert.deepEqual(r, { matched: 0, unmatched: 1, dishes: ['Chai'] });
  assert.equal(sale.status, 'refused');
  assert.equal(sale.refusedCode, 'MENU_MISMATCH');
  assert.deepEqual(sale.unmatchedDishes, ['Chai']);
  assert.deepEqual(sale.unmatchedLines, [0]);
  assert.match(sale.refusedReason, /Chai/);
});

test('a missing add-on or a half portion the server does not sell is refused with the dish name', async () => {
  const sale = {
    id: 's3', status: 'pending', items: [
      { menuItemId: 'loc-a', name: 'Tea + Lemon', baseName: 'Tea', mods: [{ id: 'loc-m', name: 'Lemon', price: 0 }] },
      { menuItemId: 'loc-b', name: 'Cake (Half)', baseName: 'Cake', portion: 'HALF', mods: [] },
    ],
  };
  const { store } = mockStore([sale]);
  const r = await remapSalesToServer(serverMenu, { salesStore: store });
  assert.deepEqual(r, { matched: 0, unmatched: 1, dishes: ['Tea + Lemon', 'Cake (Half)'] });
  assert.deepEqual(sale.unmatchedLines, [0, 1]);
  assert.deepEqual(sale.unmatchedDishes, ['Tea + Lemon', 'Cake (Half)']);
});

test('lines already pointing at a server dish are left untouched', async () => {
  const sale = {
    id: 's4', status: 'pending', items: [
      { menuItemId: 'dish-tea', name: 'Tea', baseName: 'Tea', mods: [] },
      { menuItemId: 'loc-a', name: 'Tea', baseName: 'Tea', mods: [] },
    ],
  };
  const { store } = mockStore([sale]);
  const r = await remapSalesToServer(serverMenu, { salesStore: store });
  assert.equal(r.matched, 1);
  assert.equal(sale.items[0].menuItemId, 'dish-tea');
  assert.equal(sale.items[1].menuItemId, 'dish-tea');
});

test('a successful retry clears stale refusal markers', async () => {
  const sale = {
    id: 's5', status: 'pending', refusedCode: 'MENU_MISMATCH', refusedReason: 'old', unmatchedDishes: ['Chai'], unmatchedLines: [0],
    items: [{ menuItemId: 'loc-a', name: 'Tea', baseName: 'Tea', mods: [] }],
  };
  const { store } = mockStore([sale]);
  await remapSalesToServer(serverMenu, { salesStore: store });
  assert.equal(sale.refusedCode, undefined);
  assert.equal(sale.refusedReason, undefined);
  assert.equal(sale.unmatchedDishes, undefined);
  assert.equal(sale.unmatchedLines, undefined);
});

test('choosing a server dish maps add-ons by name and refuses to drop unknown ones', () => {
  const sale = { items: [{ menuItemId: 'loc-a', name: 'Chai', mods: [{ id: 'loc-m', name: 'sugar' }] }] };
  assert.deepEqual(applyServerDishChoice(sale, 0, 'dish-tea', serverMenu), { ok: true });
  assert.equal(sale.items[0].menuItemId, 'dish-tea');
  assert.deepEqual(sale.items[0].modifierIds, ['mod-sugar']);

  const other = { items: [{ menuItemId: 'loc-b', name: 'Chai', mods: [{ id: 'loc-m', name: 'Lemon' }] }] };
  const r = applyServerDishChoice(other, 0, 'dish-tea', serverMenu);
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, 'missingAddOns');
  assert.deepEqual(r.errorValues, { names: 'Lemon' });
  assert.match(r.error, /Lemon/);
  assert.equal(other.items[0].menuItemId, 'loc-b', 'the line is unchanged on failure');
});

test('a dish that cannot be sold from the phone cannot be chosen', () => {
  const sale = { items: [{ menuItemId: 'loc-a', name: 'Something', mods: [] }] };
  const r = applyServerDishChoice(sale, 0, 'dish-combo', serverMenu);
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, 'unavailable');
  assert.match(r.error, /cannot be sold/);
});

test('a price with a thousands separator parses by locale and survives the edit round-trip', () => {
  const pt = parseAddOns('Cheese = 1.234,56\nIce = 2', [], 'pt-BR');
  assert.deepEqual(pt.map(({ name, price }) => [name, price]), [['Cheese', 1234.56], ['Ice', 2]]);
  const en = parseAddOns('Cheese = 1,234.56', [], 'en-US');
  assert.equal(en[0].price, 1234.56);
  const item = { options: [{ choices: [{ name: 'Cheese', price: 1234.56 }] }] };
  assert.equal(parseAddOns(addOnsText(item, 'pt-BR'), [], 'pt-BR')[0].price, 1234.56);
});
