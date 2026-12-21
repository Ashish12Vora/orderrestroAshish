// Synthetic data for CSP compatibility checks. No backend or real orders are used.
const user = { id: 'csp-user', name: 'Alex', email: 'alex@example.test', restaurantId: 'csp-restaurant', roleName: 'OWNER', branchIds: ['csp-branch'],
  permissions: ['orders.create', 'orders.view', 'menu.view', 'customers.view', 'customers.manage', 'settings.manage', 'staff.manage', 'payroll.manage', 'kds.manage', 'tables.view'] };
const item = { id: 'dish', name: 'Tomato pasta', description: 'Fresh tomato sauce', price: '14', taxRatePercent: '0', pausedUntil: null, isVeg: true, imageUrl: null, modifierGroups: [] };
const menu = { restaurantName: 'Harbour Kitchen', branchName: 'Main Branch', tableName: 'Table 1', currency: 'EUR', country: 'IT', timezone: 'Europe/Rome', taxMode: 'INCLUSIVE', taxLabel: 'VAT', logoUrl: null,
  session: { required: false }, payments: { cash: true, online: false }, services: { dineIn: true, takeaway: true }, categories: [{ id: 'category', name: 'Pasta', items: [item] }] };
const run = { id: 'run', periodStart: '2026-11-01', periodEnd: '2026-11-30', status: 'FINALIZED', tipPool: '0', totalNet: '2000',
  lines: [{ id: 'line', user, hoursWorked: '160', basePay: '2000', tipShare: '0', unpaidLeaveDeduction: '0', allowances: '0', bonus: '0', advanceRecovery: '0', otherDeductions: '0', netPay: '2000' }] };

export async function installFixtures(context) {
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = [];
    if (path.endsWith('/auth/me')) data = { user };
    else if (path.endsWith('/auth/setup-status')) data = { isSetup: true, signupOpen: false, setupTokenRequired: false };
    else if (path.endsWith('/auth/signup-status')) data = { enabled: false };
    else if (path.endsWith('/branches')) data = [{ id: 'csp-branch', name: 'Main Branch' }];
    else if (path.includes('/settings')) data = { restaurant: { id: 'csp-restaurant', name: 'Harbour Kitchen', currency: 'EUR', timezone: 'Europe/Rome', taxMode: 'INCLUSIVE' }, branch: { id: 'csp-branch', name: 'Main Branch', country: 'IT' } };
    else if (path.includes('/notifications')) data = { data: [], unreadCount: 0, total: 0, totalPages: 0 };
    else if (path.endsWith('/demo-info')) data = { enabled: false };
    else if (path.includes('/public/menu/')) data = path.endsWith('/status') ? { order: null, openRequests: [] } : menu;
    else if (path.includes('/public/kiosk/')) data = menu;
    else if (path.includes('/public/display/')) data = { terminal: { id: 'display', name: 'Display', idleSeconds: 600, thankYouSeconds: 10, adSlideSeconds: 10, adFit: 'contain' }, state: { kind: 'cart', lines: [{ name: 'Tomato pasta', quantity: 1, total: 14 }], subtotal: 14 }, stateAt: Date.now(), serverTime: Date.now(), currency: 'EUR', ads: [] };
    else if (path.endsWith('/hr/payroll')) data = [run];
    else if (path.endsWith('/hr/payroll/run')) data = run;
    else if (path.endsWith('/slip')) data = { employer: 'Harbour Kitchen', branch: 'Main Branch', address: null, periodStart: run.periodStart, periodEnd: run.periodEnd, status: 'FINALIZED', paidAt: null, paymentMethod: null, employee: 'Alex', hoursWorked: 160, earnings: { basePay: 2000, tipShare: 0, allowances: 0, bonus: 0 }, deductions: { unpaidLeave: 0, advanceRecovery: 0, other: 0 }, netPay: 2000, note: null };
    else if (path.endsWith('/menu/categories')) data = menu.categories;
    await route.fulfill({ json: data });
  });
  // Realtime policy is exercised with a real local websocket, separately from
  // these fixtures, which do not implement the Socket.IO server protocol.
  await context.route('**/socket.io/**', route => route.fulfill({ status: 503, body: 'Fixture has no Socket.IO gateway' }));
  await context.route('https://www.youtube.com/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Video fixture</title><p>Walkthrough frame</p>' }));
}
