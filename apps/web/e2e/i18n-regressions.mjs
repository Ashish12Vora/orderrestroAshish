// Production UI checks with synthetic API/IndexedDB fixtures only.
// STAFF_URL=http://127.0.0.1:3055 CHROME=/path/to/chrome NODE_PATH=/path/to/node_modules node apps/web/e2e/i18n-regressions.mjs
// SHOTS stores screenshots outside the repository. MOBILE_ROOT can point at a baseline copy.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const web = process.env.STAFF_URL ?? 'http://localhost:3055';
const root = resolve(process.env.MOBILE_ROOT ?? fileURLToPath(new URL('../../../mobile/www/', import.meta.url)));
const server = createServer(async (req, res) => {
  const path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!path.startsWith(root + sep)) { res.writeHead(404); res.end(); return; }
  if (req.url === '/fixture.html') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Local fixture</title>'); return; }
  try {
    const file = path.endsWith('/pos') ? path + '/index.html' : path;
    res.setHeader('content-type', ({ '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.svg': 'image/svg+xml' })[extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const mobile = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
const failures = [];
const browserErrors = [];
const languages = { en: 'en-GB', es: 'es-ES', fr: 'fr-FR', it: 'it-IT', pt: 'pt-BR' };
const expected = {
  en: ['Enter a valid setup token.', 'Use a lowercase code', 'Choose the matching server dish'],
  es: ['Introduce un token de configuración válido.', 'Usa un código en minúsculas', 'Elige el plato correspondiente del servidor'],
  fr: ['Saisissez un jeton de configuration valide.', 'Utilisez un code en minuscules', 'Choisissez le plat correspondant sur le serveur'],
  it: ['Inserisci un token di configurazione valido.', 'Usa un codice in minuscolo', 'Scegli il piatto corrispondente sul server'],
  pt: ['Informe um token de configuração válido.', 'Use um código em letras minúsculas', 'Escolha o prato correspondente no servidor'],
};
const selectionErrors = {
  en: 'Choose a dish for every line listed above.',
  es: 'Elige un plato para cada una de las líneas anteriores.',
  fr: 'Choisissez un plat pour chacune des lignes ci-dessus.',
  it: 'Scegli un piatto per ogni riga qui sopra.',
  pt: 'Escolha um prato para cada linha acima.',
};
try {
  if (process.env.SHOTS) await mkdir(process.env.SHOTS, { recursive: true });
  for (const [locale, tag] of Object.entries(languages)) {
    const context = await browser.newContext({ locale: tag, viewport: { width: 1440, height: 1100 }, colorScheme: 'light' });
    await context.addInitScript(locale => { localStorage.setItem('nodedr-locale', locale); localStorage.setItem('theme', 'light'); }, locale);
    let registrationError = { message: 'A valid setup token is required to set up this server. The server operator can find it in the server console or setup-token file.' };
    let savedSettings;
    await context.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/register')) return route.fulfill({ status: 403, json: registrationError });
      if (path.endsWith('/allergens/settings') && route.request().method() === 'PUT') {
        savedSettings = route.request().postDataJSON();
        return route.fulfill({ json: { ok: true } });
      }
      let data = [];
      if (path.endsWith('/auth/setup-status')) data = { isSetup: false, signupOpen: true, setupTokenRequired: true };
      else if (path.endsWith('/auth/me')) data = { user: { id: 'fixture-user', name: 'Alex', email: 'alex@example.test', restaurantId: 'fixture-restaurant', roleName: 'OWNER', branchIds: ['fixture-branch'], permissions: ['allergens.view', 'allergens.manage', 'settings.manage', 'menu.view'] } };
      else if (path.endsWith('/branches')) data = [{ id: 'fixture-branch', name: 'Harbour Kitchen' }];
      else if (path.endsWith('/allergens')) data = { settings: { enabled: false, version: 'fixture-version', reference: 'Fixture supplier list', catalog: [{ code: 'milk', name: 'Milk' }] }, suppliers: [], subjects: [] };
      else if (path.includes('/settings')) data = { restaurant: { name: 'Harbour Kitchen', currency: 'EUR', timezone: 'Europe/Rome' }, branch: { id: 'fixture-branch', country: 'IT', taxMode: 'INCLUSIVE' } };
      else if (path.includes('/notifications')) data = { data: [], unreadCount: 0, total: 0, totalPages: 0 };
      else if (path.endsWith('/demo-info')) data = { enabled: false };
      return route.fulfill({ json: data });
    });
    await context.route('**/socket.io/**', route => route.fulfill({ status: 503, body: 'Offline fixture' }));
    const page = await context.newPage();
    page.on('pageerror', error => { browserErrors.push(error.message); console.error('Browser error:', error.message); });
    page.setDefaultTimeout(15000);
    const check = async (name, text, want, target = page) => {
      if (!text.includes(want)) failures.push(`${locale}/${name}: ${JSON.stringify(text)}`);
      if (process.env.SHOTS) await target.screenshot({ path: `${process.env.SHOTS}/${name}-${locale}.png` });
      console.log(`${locale}/${name}: ${text.includes(want) ? 'localized' : 'UNTRANSLATED'}`);
    };
    await page.goto(web + '/signup');
    await page.locator('#restaurantName').fill('Harbour Kitchen');
    await page.locator('#branchName').fill('Main Branch');
    await page.locator('#ownerName').fill('Alex');
    await page.locator('#email').fill('alex@example.test');
    await page.locator('#password').fill('Test-password-123');
    await page.locator('#setupToken').fill('invalid-test-token');
    await page.locator('button[type="submit"]').click();
    await page.locator('form [role="alert"]').waitFor();
    await check('signup', await page.locator('form [role="alert"]').innerText(), expected[locale][0]);
    if (!process.env.BASELINE_CAPTURE) {
      registrationError = { code: 'SETUP_TOKEN_REQUIRED', message: 'Changed backend wording' };
      await page.locator('form [role="alert"] button').click();
      await page.locator('form [role="alert"]').waitFor({ state: 'hidden' });
      const response = page.waitForResponse(r => r.url().endsWith('/auth/register'));
      await page.locator('button[type="submit"]').click();
      await response;
      await page.locator('form [role="alert"]').filter({ hasText: expected[locale][0] }).waitFor();
      registrationError = { message: 'Untranslated internal server detail' };
      const dictionary = JSON.parse(await readFile(new URL(`../lib/i18n/dictionaries/${locale}.json`, import.meta.url), 'utf8'));
      await page.locator('button[type="submit"]').click();
      await page.locator('form [role="alert"]').filter({ hasText: dictionary['signup.failed'] }).waitFor();
    }

    await page.goto(web + '/allergens');
    await page.locator('input[placeholder="milk"]').fill('Milk');
    const settings = page.locator('details').filter({ has: page.locator('input[placeholder="milk"]') });
    if (process.env.BASELINE_CAPTURE) {
      console.log('Baseline allergen save button type:', await settings.locator('button').last().getAttribute('type'));
      await settings.locator('form').evaluate(form => form.requestSubmit());
    } else {
      assert.equal(await settings.locator('button').last().getAttribute('type'), 'submit');
      await settings.locator('button').last().click();
    }
    await settings.locator('[role="alert"]').waitFor();
    await check('allergens', await settings.locator('[role="alert"]').innerText(), expected[locale][1]);
    if (!process.env.BASELINE_CAPTURE) {
      assert.equal(savedSettings, undefined, 'invalid settings never reach the server');
      // Change language with the error already visible: keep a key in state, not translated prose.
      const currentDictionary = JSON.parse(await readFile(new URL(`../lib/i18n/dictionaries/${locale}.json`, import.meta.url), 'utf8'));
      const nextLocale = locale === 'en' ? 'pt' : 'en';
      await page.getByRole('combobox', { name: currentDictionary['common.language'] }).click();
      await page.getByRole('option', { name: nextLocale === 'en' ? 'English' : 'Português (Brasil)', exact: true }).click();
      await settings.locator('[role="alert"]').filter({ hasText: expected[nextLocale][1] }).waitFor();
      assert.equal(await settings.locator('form').evaluate(form => form.noValidate), true);
      await settings.locator('input[placeholder="milk"]').fill('milk');
      const nameInput = settings.locator('input').filter({ visible: true }).nth(2);
      await nameInput.fill('');
      await settings.locator('button[type="submit"]').click();
      const nameError = nextLocale === 'en' ? 'Enter an allergen name between 1 and 120 characters.' : 'Informe um nome de alérgeno entre 1 e 120 caracteres.';
      await settings.locator('[role="alert"]').filter({ hasText: nameError }).waitFor();
      assert.equal(savedSettings, undefined);
      await nameInput.fill('Milk');
      await settings.locator('input[placeholder="milk"]').fill('');
      await settings.locator('button[type="submit"]').click();
      await settings.locator('[role="alert"]').filter({ hasText: expected[nextLocale][1] }).waitFor();
      assert.equal(savedSettings, undefined);
      await settings.locator('input[placeholder="milk"]').fill('milk');
      const response = page.waitForResponse(r => r.url().includes('/allergens/settings') && r.request().method() === 'PUT');
      await settings.locator('button[type="submit"]').click();
      await response;
      assert.deepEqual(savedSettings.catalog, [{ code: 'milk', name: 'Milk' }]);
    }

    await page.setViewportSize({ width: 600, height: 1100 });
    await page.goto(mobile + '/fixture.html');
    await page.evaluate(async () => {
      const { kv, sales } = await import('/pos/lib/store.js');
      await kv.set('setupDismissed', true);
      await kv.set('snapshot', { restaurant: { id: 'restaurant', name: 'Harbour Kitchen', currency: 'EUR', timezone: 'Europe/Rome' }, branch: { id: 'branch', name: 'Main Branch', taxMode: 'INCLUSIVE', taxLabel: 'VAT' }, user: { id: 'user', name: 'Alex' }, categories: [{ id: 'cat', name: 'Pasta' }], sections: [], tables: [], items: [{ id: 'server-dish', categoryId: 'cat', name: 'Tomato pasta', price: 14, taxRate: 0, sellOffline: true, options: [] }] });
      await sales.put({ id: 'fixture-sale', localNumber: 'P-0001', status: 'refused', refusedCode: 'MENU_MISMATCH', refusedReason: 'The server menu has no matching dish or add-on for Pasta.', unmatchedDishes: ['Pasta'], unmatchedLines: [0], soldAt: new Date().toISOString(), items: [{ menuItemId: 'loc-pasta', name: 'Pasta', price: 14, quantity: 1, mods: [] }], bill: { total: 14, subtotal: 14, tax: 0, discount: 0 }, payments: [{ method: 'CASH', amount: 14 }], currency: 'EUR' });
    });
    await page.goto(mobile + '/pos/index.html');
    await page.locator('[data-tab="sales"]').click();
    await page.locator('[data-sale="fixture-sale"]').click();
    await page.locator('#use-dishes').waitFor();
    const picker = page.locator('.note.warn').filter({ has: page.locator('#use-dishes') });
    await page.locator('#use-dishes').click();
    await page.locator('#match-error').filter({ hasText: /.+/ }).waitFor();
    await check('offline', await picker.innerText(), expected[locale][2], picker);
    if (!process.env.BASELINE_CAPTURE) {
      assert.equal(await page.locator('#match-error').innerText(), selectionErrors[locale]);
      const option = await page.locator('[data-dish-line] option[value="server-dish"]').innerText();
      assert.match(option, /14/);
      assert.doesNotMatch(option, /NaN/);
      assert.equal(await picker.getAttribute('lang'), locale);
      if (locale !== 'en') assert.doesNotMatch(await page.locator('.sheet .note.bad').innerText(), /The server menu has no matching/);
      page.once('dialog', dialog => dialog.accept());
      await page.locator('#aside').click();
      await page.locator('#aside').waitFor({ state: 'hidden' });
      await page.locator('[data-sale="fixture-sale"]').click();
      const dismissed = await page.evaluate(async () => (await import('/pos/lib/store.js')).sales.get('fixture-sale'));
      assert.equal(dismissed.status, 'dismissed');
      assert.equal(dismissed.bill.total, 14);
      if (locale !== 'en') assert.doesNotMatch(await page.locator('#sheet .note').innerText(), /Set aside on/);
      // Retry retains the unmatched dish and reopens the localized picker.
      await page.locator('#retry').click();
      await page.locator('#retry').waitFor({ state: 'hidden' });
      await page.locator('[data-sale="fixture-sale"]').click();
      await page.locator('#use-dishes').waitFor();
      await page.locator('[data-dish-line]').selectOption('server-dish');
      await page.locator('#use-dishes').click();
      await page.locator('#use-dishes').waitFor({ state: 'hidden' });
      const saved = await page.evaluate(async () => (await import('/pos/lib/store.js')).sales.get('fixture-sale'));
      assert.equal(saved.status, 'pending');
      assert.equal(saved.items[0].menuItemId, 'server-dish');
      assert.equal(saved.items[0].price, 14);
      assert.equal(saved.bill.total, 14);
      assert.deepEqual(saved.payments, [{ method: 'CASH', amount: 14 }]);
      assert.equal(saved.refusedCode, undefined);
    }
    await context.close();
  }
  assert.deepEqual(failures, [], 'All three flows must use the selected language');
  assert.deepEqual(browserErrors, [], 'No browser runtime errors');
  console.log('Three localization flows passed in all five supported languages.');
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
