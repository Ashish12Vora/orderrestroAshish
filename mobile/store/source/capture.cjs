// Takes the phone screenshots used by build.cjs from the REAL app screens in www/, with invented demo data.
//   node capture.cjs [path-to-playwright-core]   -> ./captures/{choose,sell,menu,tables,pay-upi,sales}.png
// No server is involved. The restaurant, dishes and UPI id below are made up.
const path = require('path');
const { readFile } = require('fs/promises');
const { chromium } = require(process.argv[2] || 'playwright-core');

const HERE = __dirname;
const WWW = path.join(HERE, '..', '..', 'www');
const OUT = path.join(HERE, 'captures');
const origin = 'http://127.0.0.1:1995';
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.json': 'application/json' };

const DISHES = [
  ['Masala Chai', 20, 'Drinks'], ['Filter Coffee', 30, 'Drinks'], ['Fresh Lime Soda', 50, 'Drinks'],
  ['Masala Dosa', 90, 'Tiffin'], ['Idli Sambar', 60, 'Tiffin'], ['Poha', 45, 'Tiffin'],
  ['Paneer Butter Masala', 220, 'Meals'], ['Veg Biryani', 180, 'Meals'], ['Butter Naan', 40, 'Meals'],
  ['Chicken Biryani', 240, 'Meals', false],
];

async function serve(route) {
  const p = new URL(route.request().url()).pathname;
  try {
    await route.fulfill({ contentType: TYPES[path.extname(p)] || 'application/octet-stream', body: await readFile(path.join(WWW, p)) });
  } catch {
    await route.fulfill({ status: 404 });
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1080 / 390, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  page.setDefaultTimeout(8000);
  await page.route(origin + '/**', serve);
  const shot = async (name) => {
    await page.waitForTimeout(2800); // let toasts go
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  };

  await page.goto(`${origin}/index.html`);
  await shot('choose');

  await page.goto(`${origin}/pos/index.html`);
  for (const [id, value] of [['n', 'Demo Owner'], ['r', 'Demo Tiffin House'], ['region-country', 'IN'], ['region-currency', 'INR'], ['region-timezone', 'Asia/Kolkata'], ['p', 'demo-only']]) {
    await page.locator(`#${id}`).fill(value);
  }
  await page.locator('#go').click();
  await page.locator('[data-tab="sell"]').waitFor();
  await page.evaluate(async (dishes) => {
    const { upsertDish, addSection, addTables, saveSnap } = await import('/pos/lib/local.js');
    const { kv } = await import('/pos/lib/store.js');
    let snap = await kv.get('snapshot');
    for (const [name, price, categoryName, veg] of dishes) snap = await upsertDish(snap, { name, price, taxRate: 5, isVeg: veg !== false, categoryName });
    snap = await addSection(snap, 'Main hall');
    snap = await addTables(snap, snap.floors[0].id, { prefix: 'T', from: 1, count: 8, capacity: 4 });
    snap.restaurant.upiVpa = 'demo@upi';
    await saveSnap(snap);
    localStorage.setItem('orderrestro.billed', '1');
    await kv.set('setupDismissed', 1);
  }, DISHES);

  const reopen = async () => {
    await page.reload();
    await page.locator('#p').fill('demo-only');
    await page.locator('#uf button[type=submit]').click();
    await page.locator('[data-tab="sell"]').waitFor();
  };
  await reopen();

  const add = (name) => page.locator('[data-add]').filter({ hasText: name }).click();
  const pay = async (method) => {
    await page.locator('#cartbtn').click();
    await page.locator('#charge').click();
    await page.getByRole('button', { name: method, exact: true }).click();
    await page.locator('#done').click();
    await page.locator('#newsale').click();
  };

  // A few finished bills for the Sales screen.
  for (const [dishes, method] of [[['Masala Dosa', 'Filter Coffee'], 'UPI'], [['Veg Biryani', 'Fresh Lime Soda'], 'Cash'], [['Idli Sambar', 'Masala Chai'], 'Cash'], [['Paneer Butter Masala', 'Butter Naan'], 'Card']]) {
    for (const d of dishes) await add(d);
    await pay(method);
  }
  // Two tables with open orders.
  for (const [table, dishes] of [['T2', ['Masala Dosa', 'Poha']], ['T5', ['Chicken Biryani', 'Butter Naan']]]) {
    await page.locator('[data-tab="tables"]').click();
    await page.locator(`[data-tbl="${table}"]`).click();
    for (const d of dishes) await add(d);
    await page.waitForTimeout(600);
  }
  await page.locator('[data-tab="tables"]').click();
  await shot('tables');

  await reopen();
  await page.locator('[data-tab="sell"]').click();
  for (const d of ['Masala Dosa', 'Masala Dosa', 'Filter Coffee', 'Idli Sambar']) await add(d);
  await shot('sell');
  await page.locator('#cartbtn').click();
  await page.locator('#charge').click();
  await page.getByRole('button', { name: 'UPI', exact: true }).click();
  await shot('pay-upi');
  await reopen();

  await page.locator('[data-tab="menu"]').click();
  await shot('menu');
  await page.locator('[data-tab="sales"]').click();
  await shot('sales');
  await browser.close();
  console.log('captured to', OUT);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
