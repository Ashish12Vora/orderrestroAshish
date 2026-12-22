import { buildKotHtml } from './kot.html';

const order = {
  orderNumber: '41',
  type: 'DINE_IN',
  createdAt: new Date('2026-12-01T10:00:00Z'),
  table: { label: 'T4' },
  customer: null,
  items: [
    {
      nameSnapshot: 'Pad Thai',
      quantity: 2,
      kitchenNote: 'no peanuts',
      modifiers: [{ nameSnapshot: 'Extra lime' }],
      comboComponents: [{ nameSnapshot: 'Onion Pizza', quantity: 3 }],
    },
  ],
};

describe('buildKotHtml', () => {
  it('prints the order-level note above the items so an allergy warning reaches the kitchen', () => {
    const html = buildKotHtml({
      branchName: 'Main',
      order: { ...order, notes: 'Allergy: tree nuts (table 4)' },
    });
    expect(html).toContain('ORDER NOTE: Allergy: tree nuts (table 4)');
    expect(html.indexOf('ORDER NOTE')).toBeLessThan(html.indexOf('Pad Thai'));
    expect(html).toContain('3x Onion Pizza');
    expect(html).toContain('Note: no peanuts');
  });

  it('escapes the note and prints no note block when there is none', () => {
    const noisy = buildKotHtml({
      branchName: 'Main',
      order: { ...order, notes: '<script>x</script>' },
    });
    expect(noisy).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(noisy).not.toContain('<script>x</script>');

    const quiet = buildKotHtml({ branchName: 'Main', order });
    expect(quiet).not.toContain('ORDER NOTE');
  });

  it('lays the ticket out for 58 mm paper when the branch uses it', () => {
    const html = buildKotHtml({ branchName: 'Main', order, paperWidthMm: 58 });
    expect(html).toContain('size: 58mm auto');
    expect(html).toContain('width: 58mm');
    expect(html).not.toContain('80mm');
  });

  it('keeps 80 mm as the default', () => {
    expect(buildKotHtml({ branchName: 'Main', order })).toContain(
      'size: 80mm auto',
    );
  });
});
