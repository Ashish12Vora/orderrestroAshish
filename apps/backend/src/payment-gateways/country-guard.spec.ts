/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- hand-built prisma/adapter fakes */
import { BadRequestException } from '@nestjs/common';
import { GatewayPaymentsService } from './gateway-payments.service';
import { PaymentGatewaysService } from './payment-gateways.service';

type Row = Record<string, any>;

function paymentsSvc(over: {
  branchCountry: string;
  connCountry: string;
  currency: string;
}) {
  const prisma: any = {
    branch: {
      findFirst: jest.fn(async () => ({
        id: 'b1',
        country: over.branchCountry,
      })),
    },
    restaurant: {
      findUniqueOrThrow: jest.fn(async () => ({
        currency: over.currency,
        name: 'Cafe',
      })),
    },
  };
  const gateways: any = {
    active: jest.fn(async () => ({
      connection: {
        provider: 'openpix',
        mode: 'TEST',
        testKeys: [],
        liveKeys: [],
        country: over.connCountry,
      },
      adapter: { name: 'OpenPix', fields: [], currencies: ['BRL'] },
    })),
  };
  const orders: any = {
    previewBill: jest.fn(async () => ({ balanceDue: 10 })),
  };
  return new GatewayPaymentsService(prisma, gateways, orders);
}

describe('taking a payment is bound to the gateway country and currency', () => {
  it('refuses a branch in another country than the gateway was set up for', async () => {
    const svc = paymentsSvc({
      branchCountry: 'IN',
      connCountry: 'BR',
      currency: 'BRL',
    });
    await expect(svc.create('r1', 'b1', 'o1', 'u1', {})).rejects.toThrow(
      /set up for BR, but this branch is in IN/,
    );
  });

  it('refuses a currency the gateway cannot charge', async () => {
    const svc = paymentsSvc({
      branchCountry: 'BR',
      connCountry: 'BR',
      currency: 'INR',
    });
    await expect(svc.create('r1', 'b1', 'o1', 'u1', {})).rejects.toThrow(
      /can only charge in BRL/,
    );
  });

  it('country comparison ignores case', async () => {
    const svc = paymentsSvc({
      branchCountry: 'br',
      connCountry: 'BR',
      currency: 'INR',
    });
    // passes the country check, then fails on currency: proves case is not the blocker
    await expect(svc.create('r1', 'b1', 'o1', 'u1', {})).rejects.toThrow(
      /can only charge in BRL/,
    );
  });
});

describe('saving credentials is bound to the provider’s countries', () => {
  const entry: Row = {
    restaurantId: null,
    key: 'openpix',
    name: 'OpenPix (Woovi)',
    countries: ['BR'],
    adapter: 'openpix',
  };
  const svc = (branchesInCountry: number) => {
    const prisma: any = {
      paymentGatewayCatalogEntry: { findFirst: jest.fn(async () => entry) },
      branch: { count: jest.fn(async () => branchesInCountry) },
      paymentGatewayConnection: {
        findUnique: jest.fn(async () => null),
        upsert: jest.fn(),
      },
    };
    return { s: new PaymentGatewaysService(prisma), prisma };
  };
  const input = (country: string) => ({
    country,
    mode: 'TEST' as const,
    credentials: { appId: 'x', webhookSecret: 'y' },
  });

  it('rejects a country the provider is not listed for, without storing anything', async () => {
    const { s, prisma } = svc(1);
    await expect(
      s.saveCredentials('r1', 'openpix', input('IN')),
    ).rejects.toThrow(BadRequestException);
    await expect(
      s.saveCredentials('r1', 'openpix', input('IN')),
    ).rejects.toThrow(/not available for India/);
    expect(prisma.paymentGatewayConnection.upsert).not.toHaveBeenCalled();
  });

  it('rejects a listed country where the restaurant has no branch', async () => {
    const { s, prisma } = svc(0);
    await expect(
      s.saveCredentials('r1', 'openpix', input('BR')),
    ).rejects.toThrow(/None of your branches is in Brazil/);
    expect(prisma.paymentGatewayConnection.upsert).not.toHaveBeenCalled();
  });
});
