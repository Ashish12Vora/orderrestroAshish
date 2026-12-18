import { createHmac } from 'crypto';
import { mercadoPagoAdapter } from './adapters/mercadopago.adapter';
import { openPixAdapter } from './adapters/openpix.adapter';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => jest.restoreAllMocks());

const sentBody = (spy: jest.SpyInstance) =>
  JSON.parse(
    ((spy.mock.calls as [string, RequestInit][])[0][1].body as string) ?? '{}',
  ) as {
    items: { unit_price: number; currency_id: string; quantity: number }[];
    external_reference: string;
    notification_url?: string;
    auto_return?: string;
  };

describe('Mercado Pago', () => {
  const secret = 'mp_secret';
  const ctx = {
    mode: 'LIVE' as const,
    credentials: { accessToken: 'APP_USR-1', webhookSecret: secret },
  };
  const now = () => Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ type: 'payment', data: { id: '123ABC' } });
  const sign = (ts: number, reqId = 'req-1', dataId = '123abc', s = secret) =>
    `ts=${ts},v1=${createHmac('sha256', s)
      .update(`id:${dataId};request-id:${reqId};ts:${ts};`)
      .digest('hex')}`;

  it('accepts a correctly signed webhook (data.id lowercased in the manifest)', () => {
    const r = mercadoPagoAdapter.verifyWebhook(
      ctx,
      { 'x-signature': sign(now()), 'x-request-id': 'req-1' },
      body,
    );
    expect(r.providerRef).toBeNull();
    expect(r.eventId).toHaveLength(64);
  });

  it.each([
    ['wrong secret', () => sign(now(), 'req-1', '123abc', 'other')],
    ['stale timestamp', () => sign(now() - 3600)],
    ['other request id', () => sign(now(), 'req-2')],
  ])('rejects %s', (_n, mk) => {
    expect(() =>
      mercadoPagoAdapter.verifyWebhook(
        ctx,
        { 'x-signature': mk(), 'x-request-id': 'req-1' },
        body,
      ),
    ).toThrow();
  });

  it('rejects a missing signature', () => {
    expect(() => mercadoPagoAdapter.verifyWebhook(ctx, {}, body)).toThrow();
  });

  it('settles only on an approved payment carrying our reference', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        results: [
          {
            id: 1,
            status: 'rejected',
            transaction_amount: 10,
            currency_id: 'BRL',
            external_reference: 'gp1',
          },
          {
            id: 2,
            status: 'approved',
            transaction_amount: '24.50',
            currency_id: 'BRL',
            external_reference: 'gp1',
          },
          {
            id: 3,
            status: 'approved',
            transaction_amount: 99,
            currency_id: 'BRL',
            external_reference: 'someone-else',
          },
        ],
      }),
    );
    const s = await mercadoPagoAdapter.fetchStatus(ctx, 'gp1');
    expect(s).toMatchObject({
      state: 'PAID',
      paidMinor: 2450,
      currency: 'BRL',
      providerPaymentId: '2',
    });
  });

  it('stays pending after a rejected attempt so the customer can retry', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        results: [
          {
            id: 1,
            status: 'rejected',
            transaction_amount: 10,
            currency_id: 'BRL',
            external_reference: 'gp1',
          },
        ],
      }),
    );
    const s = await mercadoPagoAdapter.fetchStatus(ctx, 'gp1');
    expect(s.state).toBe('PENDING');
    expect(s.paidMinor).toBe(0);
  });

  it('maps a webhook payment id back to our reference', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        id: 123,
        status: 'approved',
        transaction_amount: 1,
        currency_id: 'BRL',
        external_reference: 'gp9',
      }),
    );
    await expect(
      mercadoPagoAdapter.resolveWebhookRef!(ctx, body),
    ).resolves.toBe('gp9');
  });

  it('creates a preference in major units with our reference', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        id: 'pref',
        init_point: 'https://mp/pay',
        sandbox_init_point: 'https://mp/sandbox',
      }),
    );
    const r = await mercadoPagoAdapter.createPayment(ctx, {
      amountMinor: 2450,
      currency: 'BRL',
      reference: 'gp1',
      description: 'Order 7',
      returnUrl: 'https://x/pay/return',
      notifyUrl: 'https://x/hook',
    });
    const sent = sentBody(spy);
    expect(sent.items[0]).toMatchObject({
      unit_price: 24.5,
      currency_id: 'BRL',
      quantity: 1,
    });
    expect(sent.external_reference).toBe('gp1');
    expect(r).toEqual({ providerRef: 'gp1', checkoutUrl: 'https://mp/pay' });
  });

  it('uses the sandbox link in Test mode and omits non-HTTPS callbacks', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        id: 'pref',
        init_point: 'https://mp/pay',
        sandbox_init_point: 'https://mp/sandbox',
      }),
    );
    const r = await mercadoPagoAdapter.createPayment(
      { ...ctx, mode: 'TEST' },
      {
        amountMinor: 100,
        currency: 'BRL',
        reference: 'gp1',
        description: 'd',
        returnUrl: 'http://192.168.1.40/pay',
        notifyUrl: 'http://192.168.1.40/hook',
      },
    );
    const sent = sentBody(spy);
    expect(sent.notification_url).toBeUndefined();
    expect(sent.auto_return).toBeUndefined();
    expect(r.checkoutUrl).toBe('https://mp/sandbox');
  });

  it('only declares Latin-American currencies', () => {
    expect(mercadoPagoAdapter.currencies).toEqual([
      'ARS',
      'BRL',
      'CLP',
      'COP',
      'MXN',
      'PEN',
      'UYU',
    ]);
  });
});

describe('OpenPix', () => {
  const secret = 'wh_secret';
  const ctx = {
    mode: 'TEST' as const,
    credentials: { appId: 'APPID', webhookSecret: secret },
  };
  const body = JSON.stringify({
    event: 'OPENPIX:CHARGE_COMPLETED',
    charge: { correlationID: 'gp1' },
  });
  const sig = (b = body, s = secret) =>
    createHmac('sha1', s).update(b).digest('base64');

  it('accepts a valid HMAC and names the charge', () => {
    const r = openPixAdapter.verifyWebhook(
      ctx,
      { 'x-openpix-signature': sig() },
      body,
    );
    expect(r.providerRef).toBe('gp1');
  });

  it('rejects a wrong or missing signature and a tampered body', () => {
    expect(() =>
      openPixAdapter.verifyWebhook(
        ctx,
        { 'x-openpix-signature': sig(body, 'x') },
        body,
      ),
    ).toThrow();
    expect(() => openPixAdapter.verifyWebhook(ctx, {}, body)).toThrow();
    expect(() =>
      openPixAdapter.verifyWebhook(
        ctx,
        { 'x-openpix-signature': sig() },
        body + ' ',
      ),
    ).toThrow();
  });

  it('names no charge for events that are not about one', () => {
    const b = JSON.stringify({
      event: 'OPENPIX:TRANSACTION_RECEIVED',
      charge: { correlationID: 'gp1' },
    });
    expect(
      openPixAdapter.verifyWebhook(ctx, { 'x-openpix-signature': sig(b) }, b)
        .providerRef,
    ).toBeNull();
  });

  it('creates a charge in cents on the sandbox in Test mode, raw AppID header', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        charge: {
          correlationID: 'gp1',
          paymentLinkUrl: 'https://woovi/pay/1',
        },
      }),
    );
    const r = await openPixAdapter.createPayment(ctx, {
      amountMinor: 1500,
      currency: 'BRL',
      reference: 'gp1',
      description: 'Order 7',
      returnUrl: 'x',
      notifyUrl: 'y',
    });
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('api.woovi-sandbox.com/api/v1/charge');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'APPID',
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      correlationID: 'gp1',
      value: 1500,
    });
    expect(r.checkoutUrl).toBe('https://woovi/pay/1');
  });

  it.each([
    ['COMPLETED', 'PAID', 1500],
    ['ACTIVE', 'PENDING', 0],
    ['EXPIRED', 'EXPIRED', 0],
  ])('maps %s to %s', async (status, state, paid) => {
    jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        json({ charge: { status, value: 1500, correlationID: 'gp1' } }),
      );
    const s = await openPixAdapter.fetchStatus(ctx, 'gp1');
    expect(s).toMatchObject({
      state,
      paidMinor: paid,
      requestedMinor: 1500,
      currency: 'BRL',
    });
  });

  it('is BRL only', () => expect(openPixAdapter.currencies).toEqual(['BRL']));
});
