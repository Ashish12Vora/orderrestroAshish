// Production Reports UI with synthetic API fixtures; calculation/filtering is
// separately covered against PostgreSQL in reports-production-variance.e2e-spec.ts.
// STAFF_URL=http://127.0.0.1:45111 CHROME=/path/to/chrome NODE_PATH=... node e2e/production-variance.mjs
// REPORT_DATA optionally supplies actual ReportsService output for the fixture.
// BASELINE_CAPTURE=1 records the old UI; SHOTS writes images outside the repo.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const title = 'Production variance (expected vs actual)';
const report = process.env.REPORT_DATA ? JSON.parse(await readFile(process.env.REPORT_DATA, 'utf8')) : {
  key: 'production-variance', title,
  columns: ['Ingredient', 'Unit', 'Expected qty', 'Actual qty', 'Variance', 'Variance %', 'Vouchers', 'Vouchers without expected qty'],
  rows: [
    ['Spice', 'KG', 0.003, 0.004, 0.001, 33.33, 1, 0],
    ['Flour', 'KG', 2001, 2001, 0, 0, 2001, 0],
    ['Milk', 'L', null, 15, null, null, 2, 1],
  ],
};
const languages = { en: 'en-GB', es: 'es-ES', fr: 'fr-FR', it: 'it-IT', pt: 'pt-BR' };
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
const errors = [];
try {
  if (process.env.SHOTS) await mkdir(process.env.SHOTS, { recursive: true });
  for (const [locale, tag] of Object.entries(languages)) {
    const messages = locale === 'en' ? {} : JSON.parse(await readFile(new URL(`../lib/i18n/staff/${locale}.json`, import.meta.url), 'utf8'));
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: tag, colorScheme: 'light' });
    await context.addInitScript(locale => {
      localStorage.setItem('nodedr-locale', locale);
      localStorage.setItem('theme', 'light');
    }, locale);
    await context.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      let json = [];
      if (path.endsWith('/auth/me')) json = { user: { id: 'fixture-user', name: 'Alex', restaurantId: 'fixture-restaurant', roleName: 'OWNER', branchIds: ['fixture-branch'], permissions: ['reports.access', 'production.report', 'data.export', 'settings.manage'] } };
      else if (path.endsWith('/branches')) json = [{ id: 'fixture-branch', name: 'Harbour Kitchen' }];
      else if (path.endsWith('/reports')) json = [{ key: report.key, title, group: 'Inventory' }];
      else if (path.endsWith('/reports/production-variance')) json = report;
      else if (path.includes('/reports/')) json = { key: 'sales-daily', title: 'Daily sales', columns: [], rows: [] };
      else if (path.endsWith('/report-schedules')) json = { emailConfigured: false, schedules: [] };
      else if (path.endsWith('/auth/setup-status')) json = { isSetup: true, signupOpen: false };
      else if (path.includes('/settings')) json = { restaurant: { name: 'Harbour Kitchen', currency: 'GBP', timezone: 'America/Sao_Paulo' }, branch: { id: 'fixture-branch', country: 'GB', taxMode: 'INCLUSIVE' } };
      else if (path.includes('/notifications')) json = { data: [], unreadCount: 0, total: 0, totalPages: 0 };
      else if (path.endsWith('/demo-info')) json = { enabled: false };
      return route.fulfill({ json });
    });
    await context.route('**/socket.io/**', route => route.fulfill({ status: 503, body: 'Offline fixture' }));
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto((process.env.STAFF_URL ?? 'http://127.0.0.1:45111') + '/reports');
    const translatedTitle = process.env.BASELINE_CAPTURE ? title : messages[title] ?? title;
    await page.getByRole('button', { name: translatedTitle, exact: true }).click();
    await page.locator('input[type="date"]').nth(0).fill('2026-12-01');
    await page.locator('input[type="date"]').nth(1).fill('2026-12-01');
    await page.getByRole('cell', { name: 'Milk', exact: true }).waitFor();
    if (!process.env.BASELINE_CAPTURE) {
      for (const label of report.columns) {
        await page.getByRole('columnheader', { name: messages[label] ?? label, exact: true }).waitFor();
      }
      assert.equal(await page.locator('table tfoot').count(), 0, 'No cross-unit grand total');
      const milk = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Milk', exact: true }) });
      assert.equal(await milk.getByRole('cell').nth(2).innerText(), '—');
      assert.equal(await milk.getByRole('cell').nth(4).innerText(), '—');
      assert.equal(await milk.getByRole('cell').nth(7).innerText(), '1');
      const spice = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Spice', exact: true }) });
      assert.equal(await spice.getByRole('cell').nth(4).innerText(), new Intl.NumberFormat(tag).format(0.001));
      const flour = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Flour', exact: true }) });
      assert.equal(await flour.getByRole('cell').nth(6).innerText(), new Intl.NumberFormat(tag).format(2001));
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/production-variance-${locale}.png`, fullPage: true });
    if (!process.env.BASELINE_CAPTURE && locale === 'en') {
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'The table scrolls inside its card on a phone');
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/production-variance-mobile-en.png`, fullPage: true });
    }
    console.log(`${process.env.BASELINE_CAPTURE ? 'Captured baseline' : 'Verified'} ${locale}`);
    await context.close();
  }
  assert.deepEqual(errors, [], 'No runtime errors');
} finally {
  await browser.close();
}
