import { buildReceiptHtml } from './receipt.html';

const base = {
  restaurantName: 'Bar',
  currency: 'EUR',
  branch: {
    name: 'Centro',
    address: null,
    phone: null,
    gstNumber: null,
    taxRegime: 'ES_IVA' as const,
    taxMode: 'INCLUSIVE' as const,
    taxLabel: null,
    taxId: 'B12345678',
  },
  order: {
    orderNumber: '1',
    type: 'TAKEAWAY',
    createdAt: new Date('2026-10-18T10:00:00Z'),
    table: null,
    customer: null,
    subtotal: 11,
    discountAmount: 0,
    taxAmount: 1,
    tipAmount: 0,
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountAmount: 0,
    totalAmount: 11,
    items: [
      {
        nameSnapshot: 'Paella',
        quantity: 1,
        unitPriceSnapshot: 11,
        lineTotal: 11,
        taxRateSnapshot: 10,
        modifiers: [],
        comboComponents: [{ nameSnapshot: 'Onion Pizza', quantity: 2 }],
      },
    ],
    payments: [{ method: 'CARD', amount: 11 }],
  },
};
const verifactu = {
  url: 'https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B12345678&numserie=T1-000001&fecha=18-10-2026&importe=11.00',
  heading: 'QR tributario:',
  legend: 'Factura verificable en la sede electrónica de la AEAT',
  short: 'VERI*FACTU',
  invoiceNumber: 'T1-000001',
};

describe('receipt HTML with VERI*FACTU', () => {
  it('prints the delivery address and pincode on a delivery bill', () => {
    const html = buildReceiptHtml({
      ...base,
      order: {
        ...base.order,
        type: 'DELIVERY',
        deliveryAddress: '12 MG Road, Flat 4B',
        deliveryPincode: '700001',
      },
    });
    expect(html).toContain('Deliver to: 12 MG Road, Flat 4B');
    expect(html).toContain('700001');
  });

  it('prints reais and the restaurant local time on an HTML bill', () => {
    const restaurant = {
      ...base,
      currency: 'BRL',
      locale: 'pt-BR',
      timeZone: 'America/Sao_Paulo',
    };
    const html = buildReceiptHtml(restaurant);
    expect(html).toContain('2x Onion Pizza');
    expect(html).toMatch(/R\$\s11,00/);
    expect(html).toContain(
      base.order.createdAt.toLocaleString(restaurant.locale, {
        timeZone: restaurant.timeZone,
      }),
    );
  });

  it('draws an inline 35 mm QR with the legends on a paid receipt', () => {
    const html = buildReceiptHtml({
      ...base,
      order: { ...base.order, verifactu },
    });
    expect(html).toContain('Factura simplificada T1-000001');
    expect(html).toContain('QR tributario:');
    expect(html).toContain('<svg');
    expect(html).toContain('width="35mm"');
    expect(html).toContain('VERI*FACTU');
  });
  it('omits it without an invoice and on a provisional bill', () => {
    expect(buildReceiptHtml(base)).not.toContain('QR tributario');
    expect(
      buildReceiptHtml({
        ...base,
        order: { ...base.order, verifactu, isProvisional: true },
      }),
    ).not.toContain('QR tributario');
  });
});

describe('receipt HTML paper width', () => {
  it('lays the bill out for 58 mm paper when the branch uses it', () => {
    const html = buildReceiptHtml({ ...base, paperWidthMm: 58 });
    expect(html).toContain('size: 58mm auto');
    expect(html).toContain('width: 58mm');
    expect(html).not.toContain('80mm');
  });

  it('keeps 80 mm as the default and for any other value', () => {
    expect(buildReceiptHtml(base)).toContain('size: 80mm auto');
    expect(buildReceiptHtml({ ...base, paperWidthMm: 76 })).toContain(
      'size: 80mm auto',
    );
  });
});
