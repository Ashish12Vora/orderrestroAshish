import assert from 'node:assert/strict';
import test from 'node:test';
import { menuMatchLocale, menuMatchMessages, menuMatchText, menuMismatchReason, menuMatchSummary } from './menu-match-i18n.js';
import { applyServerDishChoice } from './local.js';

test('all five menu-reconciliation catalogs have the same messages and placeholders', () => {
  assert.deepEqual(Object.keys(menuMatchMessages).sort(), ['en', 'es', 'fr', 'it', 'pt']);
  for (const [locale, messages] of Object.entries(menuMatchMessages)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(menuMatchMessages.en).sort());
    for (const [key, english] of Object.entries(menuMatchMessages.en)) {
      assert.ok(messages[key]?.trim(), `${locale}: ${key}`);
      assert.deepEqual(messages[key].match(/\{\w+\}/g) ?? [], english.match(/\{\w+\}/g) ?? [], `${locale}: ${key}`);
      if (locale !== 'en') assert.notEqual(messages[key], english);
    }
  }
});

test('saved language wins, device region tags work, and unsupported languages use English', () => {
  assert.equal(menuMatchLocale('pt', 'it-IT'), 'pt');
  assert.equal(menuMatchLocale('invalid', 'fr-CA'), 'fr');
  assert.equal(menuMatchLocale(undefined, 'es-MX'), 'es');
  assert.equal(menuMatchLocale('', 'IT_it'), 'it');
  assert.equal(menuMatchLocale('constructor', 'de-DE'), 'en');
  assert.equal(menuMatchLocale(), 'en');
});

test('named values are inserted once and stay literal in every language', () => {
  const names = '<b>Chef\'s {names} $&</b>';
  for (const locale of Object.keys(menuMatchMessages)) {
    const message = menuMatchText(locale, 'missingAddOns', { names });
    assert.ok(message.includes(names));
    assert.equal(message.split(names).length, 2);
  }
});

test('legacy persisted mismatch prose is localized without changing the sale', () => {
  const sale = { refusedCode: 'MENU_MISMATCH', refusedReason: 'Old English message', unmatchedDishes: ['Pasta'], items: [], bill: { total: 42 } };
  const before = structuredClone(sale);
  for (const locale of Object.keys(menuMatchMessages)) {
    assert.equal(menuMismatchReason(sale, locale), menuMatchText(locale, 'refusalReason', { names: 'Pasta' }));
    assert.equal(menuMismatchReason({ refusedReason: 'Old English' }, locale), menuMatchText(locale, 'refusalFallback'));
  }
  assert.deepEqual(sale, before);
});

test('connection summaries select whole singular/plural messages and limit dish previews', () => {
  for (const locale of Object.keys(menuMatchMessages)) {
    for (const count of [0, 1, 2]) {
      const summary = menuMatchSummary({ matched: count, unmatched: count, dishes: ['Pasta'] }, locale);
      assert.ok(summary.includes(menuMatchText(locale, count === 1 ? 'readyOne' : 'readyOther', { count })));
      if (count) assert.ok(summary.includes(menuMatchText(locale, count === 1 ? 'unmatchedOne' : 'unmatchedOther', { count })));
    }
    const summary = menuMatchSummary({ matched: 0, unmatched: 7, dishes: ['A', 'B', 'C', 'D', 'E', 'F', 'G'] }, locale);
    assert.ok(summary.includes('A, B, C, D, E, F…'));
  }
});

test('structured selection failures leave paid sale data unchanged', () => {
  const sale = { items: [{ menuItemId: 'loc-dish', name: 'Pasta', portion: 'HALF', price: 12, quantity: 2, mods: [{ name: 'Cheese', price: 2 }] }], bill: { total: 28 }, payments: [{ method: 'CASH', amount: 28 }] };
  const before = structuredClone(sale);
  const cases = [
    [[], 'selectDish'],
    [[{ id: 'server', sellOffline: false }], 'unavailable'],
    [[{ id: 'server', sellOffline: true }], 'halfUnavailable'],
    [[{ id: 'server', halfPrice: 7, options: [] }], 'missingAddOns'],
  ];
  for (const [menu, code] of cases) {
    const result = applyServerDishChoice(sale, 0, 'server', menu);
    assert.equal(result.ok, false);
    assert.equal(result.errorCode, code);
    for (const locale of Object.keys(menuMatchMessages)) assert.ok(menuMatchText(locale, result.errorCode, result.errorValues));
    assert.deepEqual(sale, before);
  }
});

test('a valid choice changes only menu/add-on identifiers, not historical prices or tender', () => {
  const sale = { items: [{ menuItemId: 'loc-dish', name: 'Pasta', price: 12, quantity: 2, mods: [{ name: 'Cheese', price: 2 }] }], bill: { total: 28 }, payments: [{ method: 'CASH', amount: 28 }], currency: 'EUR' };
  const expected = structuredClone(sale);
  expected.items[0].menuItemId = 'server';
  expected.items[0].modifierIds = ['cheese'];
  const result = applyServerDishChoice(sale, 0, 'server', [{ id: 'server', price: 99, options: [{ choices: [{ id: 'cheese', name: 'CHEESE', price: 15 }] }] }]);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(sale, expected);
});
