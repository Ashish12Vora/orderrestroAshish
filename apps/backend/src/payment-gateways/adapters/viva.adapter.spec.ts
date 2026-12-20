import { BUILTIN_CATALOG } from '../catalog-data';
import {
  buildSaleDeepLink,
  parseSaleResult,
  vivaAdapter,
} from './viva.adapter';

describe('viva adapter skeleton', () => {
  describe('buildSaleDeepLink', () => {
    it('encodes the documented app-to-app sale parameters', () => {
      const link = buildSaleDeepLink({
        merchantId: 'm-1',
        appId: 'app-1',
        amountMinor: 1250,
        clientTitle: 'EstiasiPOS',
        customerTrns: 'Tisch 4',
        clientTrxRef: 'order-42',
      });
      expect(link.startsWith('vivapayclient://pay/v1?')).toBe(true);
      const qs = new URLSearchParams(
        link.slice('vivapayclient://pay/v1?'.length),
      );
      expect(qs.get('merchantid')).toBe('m-1');
      expect(qs.get('appid')).toBe('app-1');
      expect(qs.get('amount')).toBe('1250'); // minor units, e.g. 12.50 EUR
      expect(qs.get('clientTitle')).toBe('EstiasiPOS');
      expect(qs.get('customerTrns')).toBe('Tisch 4');
      expect(qs.get('clientTrxRef')).toBe('order-42');
      expect(qs.get('showTransaction')).toBe('true');
    });

    it('omits customerTrns when not given', () => {
      const link = buildSaleDeepLink({
        merchantId: 'm-1',
        appId: 'app-1',
        amountMinor: 100,
        clientTitle: 'POS',
        clientTrxRef: 'r1',
      });
      expect(link.includes('customerTrns=')).toBe(false);
    });
  });

  describe('parseSaleResult', () => {
    it('reads success with AADE fiscal fields from the callback', () => {
      const result = parseSaleResult(
        'instoreapp://result?status=success&merchantTrxRef=order-42&amount=1250&aadeTransactionId=400001234567890&aadeProviderSignature=ABCD1234&transactionId=tv-9',
      );
      expect(result.status).toBe('success');
      expect(result.merchantTrxRef).toBe('order-42');
      expect(result.amount).toBe(1250);
      expect(result.aadeTransactionId).toBe('400001234567890');
      expect(result.aadeProviderSignature).toBe('ABCD1234');
      expect(result.providerRef).toBe('tv-9');
    });

    it('treats anything but success as failed and tolerates case', () => {
      const result = parseSaleResult(
        'instoreapp://result?Status=Failed&errorCode=-2',
      );
      expect(result.status).toBe('failed');
      expect(result.errorCode).toBe('-2');
    });

    it('parses a bare query string without the scheme', () => {
      const result = parseSaleResult('?status=success&aadeTransactionId=T1');
      expect(result.status).toBe('success');
      expect(result.aadeTransactionId).toBe('T1');
    });
  });

  describe('adapter declaration', () => {
    it('rejects webhooks until the handshake is implemented', () => {
      expect(() =>
        vivaAdapter.verifyWebhook({ mode: 'TEST', credentials: {} }, {}, '{}'),
      ).toThrow(/noch nicht verarbeitet/);
    });

    it('rejects createPayment until the POS bridge exists', async () => {
      await expect(
        vivaAdapter.createPayment(
          { mode: 'TEST', credentials: {} },
          {
            amountMinor: 100,
            currency: 'EUR',
            reference: 'gw_1',
            description: 'x',
            returnUrl: 'https://x/y',
            notifyUrl: 'https://x/n',
          },
        ),
      ).rejects.toThrow(/noch nicht implementiert/);
    });

    it('is registered for GR only in the catalog', () => {
      const row = BUILTIN_CATALOG.find((r) => r.key === 'viva');
      expect(row?.countries).toEqual(['GR']);
      expect(row?.adapter).toBe('viva');
    });
  });
});
