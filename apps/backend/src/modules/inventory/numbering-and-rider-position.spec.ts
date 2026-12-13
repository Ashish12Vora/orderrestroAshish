/* eslint-disable @typescript-eslint/require-await -- hand-built Prisma fakes */

// Document numbering and rider-position leaks.
//
// Numbering used count()+1 with no lock, so two concurrent creates picked the
// same PR-/QT- number and one failed with P2002 (a 500 to the user); a
// deletion also made the next number collide with a live one. Both now take a
// per-branch advisory lock and allocate from the highest existing number.
//
// listDrivers used to hand every dispatcher an offline rider's last known
// coordinates — i.e. their home or last drop-off.

import { DeliveryService } from '../delivery/delivery.service';
import { PurchaseRequestsService } from './purchase-requests.service';
import { SupplierQuotationsService } from './supplier-quotations.service';

function delegate(last: unknown) {
  return {
    findFirst: jest.fn(async () => last),
    create: jest.fn(
      async (args: {
        data: { requestNumber?: string; quotationNumber?: string };
      }) => args.data,
    ),
  };
}

// Both delegates are always present (unused ones simply never get called), so
// the mock has a concrete type instead of an `any` dynamic key.
function txWithLast(
  _delegate: 'purchaseRequest' | 'supplierQuotation',
  last: unknown,
) {
  return {
    $queryRaw: jest.fn(async () => []),
    purchaseRequest: delegate(last),
    supplierQuotation: delegate(last),
  };
}

function prismaForTx(tx: unknown) {
  return {
    ingredient: { count: jest.fn(async () => 1) },
    supplier: { findFirst: jest.fn(async () => ({ id: 's1' })) },
    $transaction: (work: (client: unknown) => unknown) => work(tx),
  } as never;
}

const oneItem = [
  { ingredientId: 'i1', quantityRequested: 1, quantityQuoted: 1, unitPrice: 1 },
];

describe('purchase request numbering', () => {
  it('locks the branch and continues from the highest existing number', async () => {
    const tx = txWithLast('purchaseRequest', { requestNumber: 'PR-0007' });
    const svc = new PurchaseRequestsService(prismaForTx(tx));
    const out = await svc.createPurchaseRequest('b1', 'u1', {
      items: oneItem,
    });
    expect(out.requestNumber).toBe('PR-0008');
    expect(tx.$queryRaw).toHaveBeenCalled();
  });

  it('starts at 0001 when the branch has none', async () => {
    const tx = txWithLast('purchaseRequest', null);
    const svc = new PurchaseRequestsService(prismaForTx(tx));
    const out = await svc.createPurchaseRequest('b1', 'u1', {
      items: oneItem,
    });
    expect(out.requestNumber).toBe('PR-0001');
  });
});

describe('quotation numbering', () => {
  it('locks the branch and continues from the highest existing number', async () => {
    const tx = txWithLast('supplierQuotation', { quotationNumber: 'QT-0042' });
    const svc = new SupplierQuotationsService(prismaForTx(tx));
    const out = await svc.createQuotation('b1', 'u1', {
      supplierId: 's1',
      items: oneItem,
    });
    expect(out.quotationNumber).toBe('QT-0043');
    expect(tx.$queryRaw).toHaveBeenCalled();
  });
});

describe('delivery.listDrivers — position exposure', () => {
  const NOW = Date.now();

  function svcWith(drivers: unknown[]) {
    const prisma = {
      user: { findMany: jest.fn(async () => drivers) },
      order: { groupBy: jest.fn(async () => []) },
    } as never;
    return new DeliveryService(prisma, {} as never, {} as never, {} as never);
  }

  it('hides coordinates of an offline rider', async () => {
    const svc = svcWith([
      {
        id: 'd1',
        name: 'Rider',
        phone: '1',
        riderOnline: false,
        riderLat: 37.9,
        riderLng: 23.7,
        riderLocationAt: new Date(NOW - 60_000),
      },
    ]);
    const [d] = await svc.listDrivers('b1');
    expect(d.riderLat).toBeNull();
    expect(d.riderLng).toBeNull();
  });

  it('hides a stale position even for an online rider', async () => {
    const svc = svcWith([
      {
        id: 'd1',
        name: 'Rider',
        phone: '1',
        riderOnline: true,
        riderLat: 37.9,
        riderLng: 23.7,
        riderLocationAt: new Date(NOW - 30 * 60_000),
      },
    ]);
    const [d] = await svc.listDrivers('b1');
    expect(d.riderLat).toBeNull();
  });

  it('shows a fresh position for an online rider', async () => {
    const svc = svcWith([
      {
        id: 'd1',
        name: 'Rider',
        phone: '1',
        riderOnline: true,
        riderLat: 37.9,
        riderLng: 23.7,
        riderLocationAt: new Date(NOW - 30_000),
      },
    ]);
    const [d] = await svc.listDrivers('b1');
    expect(d.riderLat).toBe(37.9);
    expect(d.riderLng).toBe(23.7);
  });
});
