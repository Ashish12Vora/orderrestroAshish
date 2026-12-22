import test from 'node:test';
import assert from 'node:assert/strict';
import { offlineAllergens } from './allergens.js';

const info = (state) => ({ enabled: true, complete: true, capturedAt: '2026-12-01T12:00:00Z', results: [{ code: 'milk', name: 'Milk', state }], legacyWarnings: [] });
test('offline declarations never retain a reviewed-absent assurance', () => {
  const result = offlineAllergens({ allergenInformation: info('DECLARED_ABSENT') });
  assert.equal(result.complete, false);
  assert.equal(result.offline, true);
  assert.equal(result.results[0].state, 'UNKNOWN');
});
test('selected modifiers add warnings and unselected ones do not', () => {
  const item = { allergenInformation: info('UNKNOWN'), options: [{ choices: [{ id: 'extra', allergenInformation: info('PRESENT') }] }] };
  assert.equal(offlineAllergens(item).results[0].state, 'UNKNOWN');
  assert.equal(offlineAllergens(item, ['extra']).results[0].state, 'PRESENT');
});
test('older snapshots have no invented allergen assurance', () => {
  assert.equal(offlineAllergens({ options: [] }), null);
});
