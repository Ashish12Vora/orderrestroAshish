// Run with STAFF_URL, CHROME and NODE_PATH as for guest-locale.mjs.
// The guest menu is synthetic. No orders are submitted and no database is edited.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');

const information = (milk) => ({ enabled: true, complete: true, capturedAt: new Date().toISOString(), includesAlternatives: false, legacyWarnings: [], results: [
  { code: 'milk', name: 'Milk', state: milk },
  { code: 'wheat', name: 'Wheat', state: 'PRESENT' },
] });

const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
const page = await browser.newPage({ locale: 'en-GB', viewport: { width: 430, height: 932 } });
page.setDefaultTimeout(20000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
let enabled = true;
await page.addInitScript(() => localStorage.setItem('nodedr-locale', 'en'));
await page.route('**/api/v1/public/menu/allergen-browser**', route => {
  if (new URL(route.request().url()).pathname.endsWith('/status')) return route.fulfill({ json: { order: null, openRequests: [] } });
  return route.fulfill({ json: {
    branchName: 'Test kitchen', tableName: 'Table 1', currency: 'GBP', timezone: 'Europe/London', taxMode: 'INCLUSIVE', session: { required: false }, payments: { cash: true, online: false },
    categories: [{ id: 'category', name: 'Menu', items: [{ id: 'dish', name: 'Tomato pasta', price: '14', taxRatePercent: '0', pausedUntil: null, isVeg: true, description: 'Synthetic menu for browser regression checks',
      ...(enabled ? { allergenInformation: information('DECLARED_ABSENT') } : {}),
      modifierGroups: [{ modifierGroup: { id: 'extras', name: 'Extras', minSelect: 0, maxSelect: 1, isRequired: false, modifiers: [{ id: 'cream', name: 'Add cream', priceAdjustment: '2', isDefault: false, ...(enabled ? { allergenInformation: information('PRESENT') } : {}) }] } }],
    }] }],
  } });
});
try {
  await page.goto((process.env.STAFF_URL || 'http://localhost:1995') + '/order/allergen-browser');
  await page.getByLabel("What's your name?").fill('Guest');
  await page.getByRole('button', { name: 'Continue to menu' }).click();
  await page.getByText('Allergen declarations reviewed', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const dialog = page.getByRole('dialog');
  assert.match(await dialog.locator('li').filter({ hasText: 'Milk:' }).innerText(), /Declared absent/);
  await dialog.getByRole('button', { name: /Add cream/ }).click();
  assert.match(await dialog.locator('li').filter({ hasText: 'Milk:' }).innerText(), /Contains/);
  await page.keyboard.press('Escape');
  enabled = false;
  await page.reload();
  await page.getByText('Tomato pasta', { exact: true }).waitFor();
  assert.equal(await page.getByText('Allergen declarations reviewed', { exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log('Allergen guest UI: selected modifiers, mobile layout and feature-off checks passed.');
} finally {
  await browser.close();
}
