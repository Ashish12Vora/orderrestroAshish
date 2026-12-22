import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translateText, tr } from './translate.js';

const words = { Charge: 'Cobrar', Total: 'Total a pagar' };

test('translates a known phrase and keeps surrounding space', () => {
  assert.equal(translateText(words, ' Total '), ' Total a pagar ');
});

test('keeps the amount after a translated word', () => {
  assert.equal(translateText(words, 'Charge ₹480.00'), 'Cobrar ₹480.00');
  assert.equal(translateText(words, 'Charge 120,00 INR'), 'Cobrar 120,00 INR');
});

test('leaves unknown text and names alone', () => {
  assert.equal(translateText(words, 'Chicken 65'), 'Chicken 65');
  assert.equal(translateText(words, 'constructor'), 'constructor');
});

test('tr fills placeholders and falls back to the English key', () => {
  // No language has been started in this process, so active is empty.
  assert.equal(tr('Version {version}', { version: '1.2.3' }), 'Version 1.2.3');
  assert.equal(tr('Recent'), 'Recent');
  assert.equal(
    tr('No server found on this WiFi. {hint}', { hint: 'Try again.' }),
    'No server found on this WiFi. Try again.',
  );
});
