import { squareAdapter } from './adapters/square.adapter';
import { xenditAdapter } from './adapters/xendit.adapter';
import { yookassaAdapter } from './adapters/yookassa.adapter';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const calls = (spy: jest.SpyInstance) =>
  spy.mock.calls as [string, RequestInit][];
const hdr = (init: RequestInit) => init.headers as Record<string, string>;
afterEach(() => jest.restoreAllMocks());

const input = (
  o: Partial<Parameters<typeof xenditAdapter.createPayment>[1]> = {},
) => ({
  amountMinor: 15460000,
  currency: 'IDR',
  reference: 'gp1',
  description: 'Cafe - order 7',
  returnUrl: 'https://x/pay/return',
  notifyUrl: 'https://x/hook',
  ...o,
});

describe('Xendit adapter', () => {
  const ctx = {
    mode: 'TEST' as const,
    credentials: { secretKey: 'xnd_development_k', webhookToken: 'tok' },
  };
  it('creates a PAYMENT_LINK session with our id as reference_id', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json(
        {
          payment_session_id: 'ps-1',
          payment_link_url: 'https://checkout.xendit.co/sessions/ps-1',
        },
        201,
      ),
    );
    const r = await xenditAdapter.createPayment(ctx, input());
    const [url, init] = calls(spy)[0];
    expect(url).toBe('https://api.xendit.co/sessions');
    expect(hdr(init).Authorization).toBe(
      `Basic ${Buffer.from('xnd_development_k:').toString('base64')}`,
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      reference_id: 'gp1',
      session_type: 'PAY',
      mode: 'PAYMENT_LINK',
      amount: 154600,
      currency: 'IDR',
      country: 'ID',
      success_return_url: 'https://x/pay/return',
    });
    expect(r).toEqual({
      providerRef: 'ps-1',
      checkoutUrl: 'https://checkout.xendit.co/sessions/ps-1',
    });
  });
  it('refuses fractional rupiah', async () => {
    await expect(
      xenditAdapter.createPayment(ctx, input({ amountMinor: 1050 })),
    ).rejects.toThrow(/whole rupiah/);
  });
  it('maps session status', async () => {
    for (const [status, state, paid] of [
      ['COMPLETED', 'PAID', 15460000],
      ['ACTIVE', 'PENDING', 0],
      ['EXPIRED', 'EXPIRED', 0],
      ['CANCELED', 'FAILED', 0],
    ] as const) {
      jest.spyOn(global, 'fetch').mockImplementationOnce(() =>
        json({
          payment_session_id: 'ps-1',
          reference_id: 'gp1',
          status,
          amount: 154600,
          currency: 'IDR',
          payment_id: 'py-1',
        }),
      );
      expect(await xenditAdapter.fetchStatus(ctx, 'ps-1')).toMatchObject({
        state,
        paidMinor: paid,
        reference: 'gp1',
      });
    }
  });
  it('accepts only the dashboard callback token', () => {
    const body = JSON.stringify({
      event: 'payment_session.completed',
      data: { payment_session_id: 'ps-1' },
    });
    const v = xenditAdapter.verifyWebhook(
      ctx,
      { 'x-callback-token': 'tok' },
      body,
    );
    expect(v.providerRef).toBe('ps-1');
    expect(() =>
      xenditAdapter.verifyWebhook(ctx, { 'x-callback-token': 'nope' }, body),
    ).toThrow();
    expect(() => xenditAdapter.verifyWebhook(ctx, {}, body)).toThrow();
    expect(() =>
      xenditAdapter.verifyWebhook(
        { ...ctx, credentials: { secretKey: 'k' } },
        { 'x-callback-token': '' },
        body,
      ),
    ).toThrow();
  });
  it('checks the key prefix per mode', () => {
    const f = xenditAdapter.fields[0];
    expect(f.validate!('xnd_development_x', 'TEST')).toBeNull();
    expect(f.validate!('xnd_production_x', 'TEST')).not.toBeNull();
    expect(f.validate!('xnd_production_x', 'LIVE')).toBeNull();
  });
});

describe('Square adapter', () => {
  const ctx = {
    mode: 'TEST' as const,
    credentials: { accessToken: 'tok', locationId: 'LOC123' },
  };
  it('creates a payment link for an order carrying our reference', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        payment_link: { order_id: 'ord1', url: 'https://square.link/u/X' },
      }),
    );
    const r = await squareAdapter.createPayment(
      ctx,
      input({ amountMinor: 1250, currency: 'USD' }),
    );
    const [url, init] = calls(spy)[0];
    expect(url).toBe(
      'https://connect.squareupsandbox.com/v2/online-checkout/payment-links',
    );
    expect(hdr(init).Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toMatchObject({
      idempotency_key: 'gp1',
      order: {
        location_id: 'LOC123',
        reference_id: 'gp1',
        line_items: [
          {
            quantity: '1',
            base_price_money: { amount: 1250, currency: 'USD' },
          },
        ],
      },
      checkout_options: { redirect_url: 'https://x/pay/return' },
    });
    expect(r).toEqual({
      providerRef: 'ord1',
      checkoutUrl: 'https://square.link/u/X',
    });
  });
  it('uses the production host in LIVE mode', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        payment_link: { order_id: 'o', url: 'https://square.link/u/Y' },
      }),
    );
    await squareAdapter.createPayment(
      { ...ctx, mode: 'LIVE' },
      input({ currency: 'USD', amountMinor: 100 }),
    );
    expect(calls(spy)[0][0]).toMatch(/^https:\/\/connect\.squareup\.com\//);
  });
  it('is paid only when the order is COMPLETED, nothing is due and tenders cover the total', async () => {
    const order = (o: object) =>
      jest.spyOn(global, 'fetch').mockImplementationOnce(() =>
        json({
          order: {
            reference_id: 'gp1',
            total_money: { amount: 1250, currency: 'USD' },
            ...o,
          },
        }),
      );
    order({
      state: 'COMPLETED',
      net_amount_due_money: { amount: 0 },
      tenders: [{ id: 't1', amount_money: { amount: 1250 } }],
    });
    expect(await squareAdapter.fetchStatus(ctx, 'ord1')).toMatchObject({
      state: 'PAID',
      paidMinor: 1250,
      currency: 'USD',
      reference: 'gp1',
      providerPaymentId: 't1',
    });
    order({ state: 'OPEN' });
    expect((await squareAdapter.fetchStatus(ctx, 'ord1')).state).toBe(
      'PENDING',
    );
    order({
      state: 'COMPLETED',
      net_amount_due_money: { amount: 0 },
      tenders: [],
    });
    expect((await squareAdapter.fetchStatus(ctx, 'ord1')).state).toBe(
      'PENDING',
    );
    order({ state: 'CANCELED' });
    expect((await squareAdapter.fetchStatus(ctx, 'ord1')).state).toBe('FAILED');
  });
  it('takes only an order id from a webhook hint', () => {
    const body = JSON.stringify({
      type: 'payment.updated',
      data: { object: { payment: { order_id: 'ord1' } } },
    });
    expect(squareAdapter.verifyWebhook(ctx, {}, body).providerRef).toBe('ord1');
    expect(() => squareAdapter.verifyWebhook(ctx, {}, '{}')).toThrow();
    expect(() => squareAdapter.verifyWebhook(ctx, {}, 'x')).toThrow();
  });
});

describe('YooKassa adapter', () => {
  const ctx = {
    mode: 'TEST' as const,
    credentials: { shopId: '123456', secretKey: 'test_k' },
  };
  const id = '2c5b8e1a-000f-5000-9000-1f0b1c0a0a0a';
  it('creates a one-stage redirect payment with an idempotence key', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        id,
        status: 'pending',
        confirmation: {
          confirmation_url:
            'https://yoomoney.ru/checkout/payments/v2/contract?orderId=x',
        },
      }),
    );
    const r = await yookassaAdapter.createPayment(
      ctx,
      input({ amountMinor: 10000, currency: 'RUB' }),
    );
    const [url, init] = calls(spy)[0];
    expect(url).toBe('https://api.yookassa.ru/v3/payments');
    expect(hdr(init)['Idempotence-Key']).toBe('gp1');
    expect(hdr(init).Authorization).toBe(
      `Basic ${Buffer.from('123456:test_k').toString('base64')}`,
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      amount: { value: '100.00', currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: 'https://x/pay/return' },
      metadata: { gatewayPaymentId: 'gp1' },
    });
    expect(r.providerRef).toBe(id);
  });
  it('is paid only when succeeded and paid; a held payment is pending', async () => {
    const p = (o: object) =>
      jest.spyOn(global, 'fetch').mockImplementationOnce(() =>
        json({
          id,
          amount: { value: '100.00', currency: 'RUB' },
          metadata: { gatewayPaymentId: 'gp1' },
          ...o,
        }),
      );
    p({ status: 'succeeded', paid: true });
    expect(await yookassaAdapter.fetchStatus(ctx, id)).toMatchObject({
      state: 'PAID',
      paidMinor: 10000,
      currency: 'RUB',
      reference: 'gp1',
    });
    p({ status: 'waiting_for_capture', paid: true });
    expect((await yookassaAdapter.fetchStatus(ctx, id)).state).toBe('PENDING');
    p({ status: 'canceled', paid: false });
    expect((await yookassaAdapter.fetchStatus(ctx, id)).state).toBe('FAILED');
  });
  it('takes only a payment id from a notification hint', () => {
    const v = yookassaAdapter.verifyWebhook(
      ctx,
      {},
      JSON.stringify({
        type: 'notification',
        event: 'payment.succeeded',
        object: { id },
      }),
    );
    expect(v.providerRef).toBe(id);
    expect(() =>
      yookassaAdapter.verifyWebhook(ctx, {}, '{"object":{"id":"../x"}}'),
    ).toThrow();
  });
});
