import test from 'node:test';
import assert from 'node:assert/strict';
import { popularDishes } from './photos.js';

test('most sold dishes come first', () => {
  const sale = (...items) => ({ items: items.map(([menuItemId, quantity]) => ({ menuItemId, quantity })) });
  assert.deepEqual(popularDishes([sale(['a', 1], ['b', 5]), sale(['c', 3], ['a', 1])], 2), ['b', 'c']);
});
