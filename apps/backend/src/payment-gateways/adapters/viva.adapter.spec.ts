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
      // Canonical parameter names per the Viva Sale request doc:
      // appId, action=sale, amount, clientTransactionId, callback, ISV_merchantId.
      expect(qs.get('appId')).toBe('app-1');
      expect(qs.get('action')).toBe('sale');
      expect(qs.get('ISV_merchantId')).toBe('m-1');
      expect(qs.get('amount')).toBe('1250'); // minor units, e.g. 12.50 EUR
      expect(qs.get('clientTitle')).toBe('EstiasiPOS');
      expect(qs.get('customerTrns')).toBe('Tisch 4');
      expect(qs.get('clientTransactionId')).toBe('order-42');
      expect(qs.get('callback')).toBe('estiasipos://viva-result');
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

    it('builds the deep link from merchantId and keeps checkoutUrl null', async () => {
      const r = await vivaAdapter.createPayment(
        { mode: 'TEST', credentials: { merchantId: '1234567890' } },
        {
          amountMinor: 1250,
          currency: 'EUR',
          reference: 'gp_1',
          description: 'Taverna - order 42',
          returnUrl: 'https://x/y',
          notifyUrl: 'https://x/n',
        },
      );
      expect(r.checkoutUrl).toBeNull();
      expect(r.providerRef).toBe('gp_1');
      expect(r.deepLink).toContain('vivapayclient://pay/v1');
      expect(r.deepLink).toContain('action=sale');
      expect(r.deepLink).toContain('ISV_merchantId=1234567890');
      expect(r.deepLink).toContain('amount=1250');
      expect(r.deepLink).toContain('clientTransactionId=gp_1');
    });

    it('rejects createPayment without a merchantId', async () => {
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
      ).rejects.toThrow(/Merchant ID/);
    });

    it('is registered for GR only in the catalog', () => {
      const row = BUILTIN_CATALOG.find((r) => r.key === 'viva');
      expect(row?.countries).toEqual(['GR']);
      expect(row?.adapter).toBe('viva');
    });
  });

  // Viva splits services across hosts: the portal host accepts TCP but never
  // answers an API call, so pointing the token/webhook calls at it looks like a
  // network outage. These pin the hosts that actually answer.
  describe('host routing', () => {
    const ctx = {
      mode: 'TEST' as const,
      credentials: { clientId: 'id', clientSecret: 'secret' },
    };
    let fetchSpy: jest.SpyInstance<
      Promise<Response>,
      [RequestInfo | URL, RequestInit?]
    >;

    const reply = (body: unknown, status = 200) =>
      Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        text: () => Promise.resolve(JSON.stringify(body)),
      } as Response);

    beforeEach(() => {
      fetchSpy = jest.spyOn(global, 'fetch');
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it('asks the accounts host for the OAuth2 token', async () => {
      fetchSpy.mockReturnValue(reply({ access_token: 'tok' }));
      const out = await vivaAdapter.testConnection(ctx);
      expect(out.ok).toBe(true);
      expect(fetchSpy.mock.calls[0][0]).toBe(
        'https://demo-accounts.vivapayments.com/connect/token',
      );
      const init = fetchSpy.mock.calls[0][1] as RequestInit;
      expect(init.method).toBe('POST');
      expect(init.body).toBe('grant_type=client_credentials');
      expect((init.headers as Record<string, string>).Authorization).toBe(
        `Basic ${Buffer.from('id:secret').toString('base64')}`,
      );
    });

    it('reports a wrong secret as the provider message, not as unreachable', async () => {
      fetchSpy.mockReturnValue(reply({ error: 'invalid_client' }, 400));
      const out = await vivaAdapter.testConnection(ctx);
      expect(out.ok).toBe(false);
      expect(out.message).not.toMatch(/could not be reached/);
    });

    it('fetches the webhook key from the api host and echoes it', async () => {
      fetchSpy.mockReturnValue(reply({ Key: 'B3248222FDCD' }));
      const out = await vivaAdapter.webhookHandshake!(ctx);
      expect(out).toEqual({ Key: 'B3248222FDCD' });
      expect(fetchSpy.mock.calls[0][0]).toBe(
        'https://demo-api.vivapayments.com/acquiring/v1/webhooks/token',
      );
    });

    it('rejects a handshake answer without a key', async () => {
      fetchSpy.mockReturnValue(reply({}));
      await expect(vivaAdapter.webhookHandshake!(ctx)).rejects.toThrow(
        /keinen Webhook-Verifikationsschlüssel/,
      );
    });

    it('uses the live hosts in LIVE mode', async () => {
      fetchSpy.mockReturnValue(reply({ access_token: 'tok' }));
      await vivaAdapter.testConnection({ ...ctx, mode: 'LIVE' });
      expect(fetchSpy.mock.calls[0][0]).toBe(
        'https://accounts.vivapayments.com/connect/token',
      );
    });
  });

  // Outcome proof for terminal sales: what the app's callback URL claims is
  // stored but never trusted — /refresh resolves the reference server-side
  // against Viva's transaction API, so only a confirmed statusId F books a bill.
  describe('fetchStatus (server-side verification)', () => {
    const ctx = {
      mode: 'TEST' as const,
      credentials: {
        clientId: 'id2',
        clientSecret: 'secret2',
        merchantId: '1234567890',
      },
    };
    let fetchSpy: jest.SpyInstance<
      Promise<Response>,
      [RequestInfo | URL, RequestInit?]
    >;

    const reply = (body: unknown, status = 200) =>
      Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        text: () => Promise.resolve(JSON.stringify(body)),
      } as Response);

    beforeEach(() => {
      fetchSpy = jest.spyOn(global, 'fetch');
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it('resolves a finished transaction to PAID via the api host', async () => {
      fetchSpy
        .mockReturnValueOnce(reply({ access_token: 'tok' }))
        .mockReturnValueOnce(
          reply({
            transactionId: 'TRX-9',
            statusId: 'F',
            amount: 1250,
            currencyCode: 978,
          }),
        );
      const out = await vivaAdapter.fetchStatus(ctx, 'TRX-9');
      expect(out.state).toBe('PAID');
      expect(out.paidMinor).toBe(1250);
      expect(out.currency).toBe('EUR');
      expect(out.providerPaymentId).toBe('TRX-9');
      expect(fetchSpy.mock.calls[1][0]).toBe(
        'https://demo-api.vivapayments.com/checkout/v2/transactions/TRX-9',
      );
      const init = fetchSpy.mock.calls[1][1] as RequestInit;
      expect((init.headers as Record<string, string>).Authorization).toBe(
        'Bearer tok',
      );
    });

    it('rejects an unfinished transaction instead of reporting PAID', async () => {
      fetchSpy
        .mockReturnValueOnce(reply({ access_token: 'tok' }))
        .mockReturnValueOnce(
          reply({
            transactionId: 'TRX-8',
            statusId: 'E',
            amount: 100,
            currencyCode: 978,
          }),
        );
      await expect(vivaAdapter.fetchStatus(ctx, 'TRX-8')).rejects.toThrow(
        /nicht abgeschlossen/,
      );
    });
  });
});
