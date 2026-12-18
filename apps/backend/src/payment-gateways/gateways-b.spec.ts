import { mollieAdapter } from './adapters/mollie.adapter';
import { moyasarAdapter } from './adapters/moyasar.adapter';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const calls = (spy: jest.SpyInstance) =>
  spy.mock.calls as [string, RequestInit][];
afterEach(() => jest.restoreAllMocks());

describe('Mollie', () => {
  const ctx = {
    mode: 'TEST' as const,
    credentials: { apiKey: 'test_abcdefghij' },
  };

  it('creates a payment with a 2-decimal string amount, our reference in metadata, and returns the checkout link', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json(
        {
          id: 'tr_1',
          status: 'open',
          _links: { checkout: { href: 'https://www.mollie.com/checkout/x' } },
        },
        201,
      ),
    );
    const r = await mollieAdapter.createPayment(ctx, {
      amountMinor: 1050,
      currency: 'EUR',
      reference: 'gp1',
      description: 'Order 7',
      returnUrl: 'https://x/pay/return',
      notifyUrl: 'https://x/hook',
    });
    const [url, init] = calls(spy)[0];
    expect(url).toBe('https://api.mollie.com/v2/payments');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer test_abcdefghij',
    );
    const sent = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(sent.amount).toEqual({ currency: 'EUR', value: '10.50' });
    expect(sent.metadata).toEqual({ gatewayPaymentId: 'gp1' });
    expect(sent.webhookUrl).toBe('https://x/hook');
    expect(r).toEqual({
      providerRef: 'tr_1',
      checkoutUrl: 'https://www.mollie.com/checkout/x',
    });
  });

  it('omits a non-HTTPS webhook URL', async () => {
    const spy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        json(
          { id: 'tr_1', _links: { checkout: { href: 'https://m/c' } } },
          201,
        ),
      );
    await mollieAdapter.createPayment(ctx, {
      amountMinor: 100,
      currency: 'EUR',
      reference: 'gp1',
      description: 'd',
      returnUrl: 'http://lan/pay',
      notifyUrl: 'http://lan/hook',
    });
    expect(JSON.parse(calls(spy)[0][1].body as string)).not.toHaveProperty(
      'webhookUrl',
    );
  });

  it.each([
    ['paid', 'PAID', 1050],
    ['open', 'PENDING', 0],
    ['pending', 'PENDING', 0],
    ['authorized', 'PENDING', 0],
    ['failed', 'FAILED', 0],
    ['canceled', 'FAILED', 0],
    ['expired', 'EXPIRED', 0],
  ])('maps status %s to %s', async (status, state, paid) => {
    jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        id: 'tr_1',
        status,
        amount: { currency: 'EUR', value: '10.50' },
        metadata: { gatewayPaymentId: 'gp1' },
      }),
    );
    expect(await mollieAdapter.fetchStatus(ctx, 'tr_1')).toMatchObject({
      state,
      paidMinor: paid,
      requestedMinor: 1050,
      currency: 'EUR',
      reference: 'gp1',
      providerPaymentId: 'tr_1',
    });
  });

  it('webhook is a form body naming the payment; anything else is rejected', () => {
    const ok = mollieAdapter.verifyWebhook(
      ctx,
      {},
      'id=tr_5B8cwPMGnU6qLbRvo7qEZo',
    );
    expect(ok.providerRef).toBe('tr_5B8cwPMGnU6qLbRvo7qEZo');
    for (const bad of [
      '',
      'id=',
      'id=evil',
      'id=tr_x/../../y',
      '{"id":"tr_1"}',
    ]) {
      expect(() => mollieAdapter.verifyWebhook(ctx, {}, bad)).toThrow();
    }
  });

  it('never deduplicates deliveries, so a later "paid" call is not swallowed', () => {
    const a = mollieAdapter.verifyWebhook(ctx, {}, 'id=tr_1').eventId;
    const b = mollieAdapter.verifyWebhook(ctx, {}, 'id=tr_1').eventId;
    expect(a).not.toBe(b);
  });

  it('refund: partial amount as a string, status mapping, definite failure carries a status', async () => {
    const spy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() => json({ id: 're_1', status: 'queued' }, 201));
    const r = await mollieAdapter.refund!(ctx, {
      providerPaymentId: 'tr_1',
      amountMinor: 250,
      currency: 'EUR',
      reference: 'gr1',
    });
    expect(calls(spy)[0][0]).toBe(
      'https://api.mollie.com/v2/payments/tr_1/refunds',
    );
    expect(JSON.parse(calls(spy)[0][1].body as string)).toMatchObject({
      amount: { currency: 'EUR', value: '2.50' },
    });
    expect(r).toEqual({ providerRefundId: 're_1', state: 'PENDING' });
    spy.mockImplementation(() => json({ id: 're_2', status: 'refunded' }, 201));
    expect(
      (
        await mollieAdapter.refund!(ctx, {
          providerPaymentId: 'tr_1',
          amountMinor: 1,
          currency: 'EUR',
          reference: 'gr2',
        })
      ).state,
    ).toBe('DONE');
    spy.mockImplementation(() => json({ id: 're_3', status: 'failed' }, 201));
    await expect(
      mollieAdapter.refund!(ctx, {
        providerPaymentId: 'tr_1',
        amountMinor: 1,
        currency: 'EUR',
        reference: 'gr3',
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a key of the wrong mode and offers no zero-decimal currency', () => {
    const validate = mollieAdapter.fields[0].validate!;
    expect(validate('live_abcdefghij', 'TEST')).not.toBeNull();
    expect(validate('test_abcdefghij', 'TEST')).toBeNull();
    expect(mollieAdapter.currencies).not.toContain('JPY');
  });
});

describe('Moyasar', () => {
  const ctx = {
    mode: 'TEST' as const,
    credentials: { secretKey: 'sk_test_abc' },
  };
  const id = '11111111-2222-3333-4444-555555555555';

  it('creates an invoice in halalas with Basic auth (key as user, empty password)', async () => {
    const spy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        json({ id, url: 'https://moyasar.com/i/x' }, 201),
      );
    const r = await moyasarAdapter.createPayment(ctx, {
      amountMinor: 2500,
      currency: 'SAR',
      reference: 'gp1',
      description: 'Order 7',
      returnUrl: 'https://x/pay/return',
      notifyUrl: 'https://x/hook',
    });
    const [url, init] = calls(spy)[0];
    expect(url).toBe('https://api.moyasar.com/v1/invoices');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('sk_test_abc:').toString('base64')}`,
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      amount: 2500,
      currency: 'SAR',
      callback_url: 'https://x/hook',
      success_url: 'https://x/pay/return',
    });
    expect(r).toEqual({
      providerRef: id,
      checkoutUrl: 'https://moyasar.com/i/x',
    });
  });

  it('settles only a paid invoice that has a paid or captured payment', async () => {
    const get = (status: string, pay: string) =>
      jest.spyOn(global, 'fetch').mockImplementation(() =>
        json({
          id,
          status,
          amount: 2500,
          currency: 'SAR',
          payments: [{ id: 'p1', status: pay, amount: 2500 }],
        }),
      );
    get('paid', 'paid');
    expect(await moyasarAdapter.fetchStatus(ctx, id)).toMatchObject({
      state: 'PAID',
      paidMinor: 2500,
      requestedMinor: 2500,
      currency: 'SAR',
      providerPaymentId: 'p1',
    });
    jest.restoreAllMocks();
    get('paid', 'authorized'); // authorised but not captured is not money received
    expect((await moyasarAdapter.fetchStatus(ctx, id)).state).toBe('PENDING');
    jest.restoreAllMocks();
    get('failed', 'failed'); // the customer can retry on the same page
    expect((await moyasarAdapter.fetchStatus(ctx, id)).state).toBe('PENDING');
    jest.restoreAllMocks();
    get('expired', 'initiated');
    expect((await moyasarAdapter.fetchStatus(ctx, id)).state).toBe('EXPIRED');
    jest.restoreAllMocks();
    get('refunded', 'refunded');
    expect((await moyasarAdapter.fetchStatus(ctx, id)).paidMinor).toBe(0);
  });

  it('callback is only a hint: it must name a UUID invoice, nothing else is read from it', () => {
    expect(
      moyasarAdapter.verifyWebhook(
        ctx,
        {},
        JSON.stringify({ id, status: 'paid', amount: 1 }),
      ).providerRef,
    ).toBe(id);
    for (const bad of ['', 'nope', '{}', '{"id":"x"}', '{"id":5}']) {
      expect(() => moyasarAdapter.verifyWebhook(ctx, {}, bad)).toThrow();
    }
  });

  it('is SAR only, has no refund, and rejects a key of the wrong mode', () => {
    expect(moyasarAdapter.currencies).toEqual(['SAR']);
    expect('refund' in moyasarAdapter).toBe(false);
    expect(
      moyasarAdapter.fields[0].validate!('pk_test_x', 'TEST'),
    ).not.toBeNull();
    expect(
      moyasarAdapter.fields[0].validate!('sk_live_x', 'TEST'),
    ).not.toBeNull();
  });
});
