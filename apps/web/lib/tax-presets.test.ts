import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TAX_REGIMES,
  TAX_REGIME_PRESETS,
  branchTaxSettingsSchema,
  resolveTaxIdLabel,
  resolveTaxLabel,
} from '@nodedr-restaurant/types';

// The preset table drives receipt/POS tax-line labels and the branch tax
// registration field, so a drifted label shows up on every printed bill.

test('every regime has a preset with a non-empty label pair', () => {
  for (const regime of TAX_REGIMES) {
    const preset = TAX_REGIME_PRESETS[regime];
    assert.equal(preset.regime, regime);
    assert.ok(preset.displayName.length > 0);
    assert.ok(preset.taxLabel.length > 0);
    assert.ok(preset.taxIdLabel.length > 0);
    assert.match(preset.defaultCountry, /^[A-Z]{2}$/);
  }
});

test('known tax labels per regime', () => {
  assert.equal(TAX_REGIME_PRESETS.INDIA_GST.taxLabel, 'GST');
  assert.equal(TAX_REGIME_PRESETS.INDIA_GST.taxIdLabel, 'GSTIN');
  assert.equal(TAX_REGIME_PRESETS.US_SALES_TAX.taxLabel, 'Sales Tax');
  assert.equal(TAX_REGIME_PRESETS.EU_VAT.taxLabel, 'VAT');
  assert.equal(TAX_REGIME_PRESETS.ES_IVA.taxLabel, 'IVA');
  assert.equal(TAX_REGIME_PRESETS.ES_IVA.taxIdLabel, 'NIF/CIF');
  assert.equal(TAX_REGIME_PRESETS.CUSTOM.taxLabel, 'Tax');
});

test('splitCgstSgst is India-only; US is the only exclusive default', () => {
  for (const regime of TAX_REGIMES) {
    const preset = TAX_REGIME_PRESETS[regime];
    assert.equal(preset.splitCgstSgst, regime === 'INDIA_GST');
    assert.equal(preset.defaultMode, regime === 'US_SALES_TAX' ? 'EXCLUSIVE' : 'INCLUSIVE');
  }
});

test('an explicit label override wins, trimmed', () => {
  assert.equal(resolveTaxLabel('INDIA_GST', '  CGST + SGST  '), 'CGST + SGST');
  assert.equal(resolveTaxLabel('EU_VAT', 'MwSt'), 'MwSt');
});

test('a blank, whitespace-only or null override falls back to the preset', () => {
  for (const override of [undefined, null, '', '   ']) {
    assert.equal(resolveTaxLabel('ES_IVA', override), 'IVA');
    assert.equal(resolveTaxLabel('US_SALES_TAX', override), 'Sales Tax');
  }
});

test('tax-id label always comes from the regime preset', () => {
  assert.equal(resolveTaxIdLabel('INDIA_GST'), 'GSTIN');
  assert.equal(resolveTaxIdLabel('EU_VAT'), 'VAT No.');
  assert.equal(resolveTaxIdLabel('CUSTOM'), 'Tax ID');
});

test('branch tax settings accept a partial update', () => {
  assert.deepEqual(branchTaxSettingsSchema.parse({ taxRegime: 'ES_IVA' }), { taxRegime: 'ES_IVA' });
  assert.deepEqual(branchTaxSettingsSchema.parse({}), {});
  assert.equal(branchTaxSettingsSchema.parse({ taxLabel: null }).taxLabel, null);
});

test('branch tax settings reject bad values at the boundary', () => {
  assert.equal(branchTaxSettingsSchema.safeParse({ taxRegime: 'NOPE' }).success, false);
  assert.equal(branchTaxSettingsSchema.safeParse({ taxMode: 'MAYBE' }).success, false);
  assert.equal(branchTaxSettingsSchema.safeParse({ taxLabel: 'x'.repeat(31) }).success, false);
  assert.equal(branchTaxSettingsSchema.safeParse({ taxId: 'x'.repeat(51) }).success, false);
  assert.equal(branchTaxSettingsSchema.safeParse({ country: 'IND' }).success, false);
});
