import { createHmac } from 'crypto';
import { iyzicoAdapter, iyzicoHeaders } from './adapters/iyzico.adapter';
import { GatewayPaymentsPublicController } from './gateway-payments.controller';
import { WebhookRejected } from './gateway-payments.service';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const calls = (spy: jest.SpyInstance) =>
  spy.mock.calls as [string, RequestInit][];
afterEach(() => jest.restoreAllMocks());

const creds = {
  apiKey: 'sandbox-key',
  secretKey: 'sandbox-secret',
  buyerIdentityNumber: '12345678901',
  buyerEmail: 'shop@example.com',
  buyerPhone: '+905350000000',
  buyerCity: 'Istanbul',
  buyerAddress: '1 Example Street',
};
const ctx = { mode: 'TEST' as const, credentials: creds };

describe('iyzico request signing (IYZWSv2)', () => {
  it('signs randomKey + path + body with the secret key (hex) and wraps it as documented', () => {
    const h = iyzicoHeaders('K', 'S', '/payment/bin/check', '{"a":1}', 'RND');
    const sig = createHmac('sha256', 'S')
      .update('RND/payment/bin/check{"a":1}')
      .digest('hex');
    expect(h['x-iyzi-rnd']).toBe('RND');
    expect(h.Authorization).toBe(
      `IYZWSv2 ${Buffer.from(`apiKey:K&randomKey:RND&signature:${sig}`).toString('base64')}`,
    );
  });
});

describe('iyzico adapter', () => {
  it('initialises a one-instalment hosted form on the sandbox and returns token + page', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        status: 'success',
        token: 'tok_123456789',
        paymentPageUrl: 'https://sandbox-cpp.iyzipay.com/?token=tok_123456789',
      }),
    );
    const r = await iyzicoAdapter.createPayment(ctx, {
      amountMinor: 12550,
      currency: 'TRY',
      reference: 'gp1',
      description: 'Cafe - order 7',
      returnUrl: 'https://x/pay/return',
      notifyUrl: 'https://x/api/v1/payment-gateways/webhook/r1/iyzico/TEST',
      customer: { name: 'Ayse Yilmaz', phone: '+90 535 111 22 33' },
    });
    const [url, init] = calls(spy)[0];
    expect(url).toBe(
      'https://sandbox-api.iyzipay.com/payment/iyzipos/checkoutform/initialize/auth/ecom',
    );
    const body = JSON.parse(init.body as string) as {
      basketItems: Record<string, unknown>[];
      buyer: Record<string, unknown>;
    };
    expect(body).toMatchObject({
      price: '125.50',
      paidPrice: '125.50',
      currency: 'TRY',
      basketId: 'gp1',
      conversationId: 'gp1',
      enabledInstallments: [1],
      callbackUrl:
        'https://x/api/v1/payment-gateways/webhook/r1/iyzico/TEST?gp=gp1',
    });
    expect(body.basketItems).toHaveLength(1);
    expect(body.basketItems[0]).toMatchObject({
      price: '125.50',
      itemType: 'VIRTUAL',
    });
    expect(body.buyer).toMatchObject({
      name: 'Ayse',
      surname: 'Yilmaz',
      gsmNumber: '+905351112233',
      identityNumber: '12345678901',
      email: 'shop@example.com',
    });
    expect(r.providerRef).toBe('tok_123456789');
  });

  it('uses the configured buyer details when the customer gives none, and the live host in Live mode', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        status: 'success',
        token: 'tok_123456789',
        paymentPageUrl: 'https://p',
      }),
    );
    await iyzicoAdapter.createPayment(
      { ...ctx, mode: 'LIVE' },
      {
        amountMinor: 100,
        currency: 'TRY',
        reference: 'gp1',
        description: 'd',
        returnUrl: 'r',
        notifyUrl: 'https://n',
      },
    );
    expect(calls(spy)[0][0].startsWith('https://api.iyzipay.com/')).toBe(true);
    const body = JSON.parse(calls(spy)[0][1].body as string) as {
      buyer: Record<string, string>;
    };
    expect(body.buyer).toMatchObject({
      name: 'Guest',
      gsmNumber: '+905350000000',
    });
  });

  it('turns a 200 "failure" answer into a definite refusal', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        json({ status: 'failure', errorMessage: 'Invalid identity number' }),
      );
    await expect(
      iyzicoAdapter.createPayment(ctx, {
        amountMinor: 100,
        currency: 'TRY',
        reference: 'g',
        description: 'd',
        returnUrl: 'r',
        notifyUrl: 'https://n',
      }),
    ).rejects.toMatchObject({
      message: 'Invalid identity number',
      status: 400,
    });
  });

  const detail = (over: Record<string, unknown>) =>
    jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        status: 'success',
        paymentStatus: 'SUCCESS',
        fraudStatus: 1,
        price: 125.5,
        paidPrice: 125.5,
        currency: 'TRY',
        basketId: 'gp1',
        paymentId: '99',
        itemTransactions: [{ paymentTransactionId: 777 }],
        ...over,
      }),
    );

  it('settles only SUCCESS with fraudStatus 1, and exposes the transaction id for refunds', async () => {
    detail({});
    expect(await iyzicoAdapter.fetchStatus(ctx, 'tok')).toMatchObject({
      state: 'PAID',
      paidMinor: 12550,
      requestedMinor: 12550,
      currency: 'TRY',
      reference: 'gp1',
      providerPaymentId: '777',
    });
  });

  it.each([
    ['in fraud review', { fraudStatus: 0 }, 'PENDING'],
    ['rejected by fraud', { fraudStatus: -1 }, 'FAILED'],
    ['payment failed', { paymentStatus: 'FAILURE' }, 'PENDING'],
    ['an unrecognised status word', { paymentStatus: 'WEIRD' }, 'PENDING'],
  ])('does not settle when %s', async (_n, over, state) => {
    detail(over);
    const s = await iyzicoAdapter.fetchStatus(ctx, 'tok');
    expect(s.state).toBe(state);
    expect(s.paidMinor).toBe(0);
  });

  it('refunds per transaction with a 2-decimal price; a refusal is definite', async () => {
    const spy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        json({ status: 'success', paymentTransactionId: '777' }),
      );
    const r = await iyzicoAdapter.refund!(ctx, {
      providerPaymentId: '777',
      amountMinor: 500,
      currency: 'TRY',
      reference: 'gr1',
    });
    expect(calls(spy)[0][0]).toBe(
      'https://sandbox-api.iyzipay.com/payment/refund',
    );
    expect(JSON.parse(calls(spy)[0][1].body as string)).toMatchObject({
      paymentTransactionId: '777',
      price: '5.00',
      currency: 'TRY',
    });
    expect(r.state).toBe('DONE');
    spy.mockImplementation(() =>
      json({ status: 'failure', errorMessage: 'too late', retryable: false }),
    );
    await expect(
      iyzicoAdapter.refund!(ctx, {
        providerPaymentId: '777',
        amountMinor: 1,
        currency: 'TRY',
        reference: 'gr2',
      }),
    ).rejects.toMatchObject({ status: 400 });
    spy.mockImplementation(() =>
      json({ status: 'failure', errorMessage: 'busy', retryable: true }),
    );
    await expect(
      iyzicoAdapter.refund!(ctx, {
        providerPaymentId: '777',
        amountMinor: 1,
        currency: 'TRY',
        reference: 'gr3',
      }),
    ).rejects.toMatchObject({ status: undefined });
  });

  it('callback: takes the token from a form or JSON body, nothing else', () => {
    expect(
      iyzicoAdapter.verifyWebhook(ctx, {}, 'token=tok_123456789&status=success')
        .providerRef,
    ).toBe('tok_123456789');
    expect(
      iyzicoAdapter.verifyWebhook(ctx, {}, '{"token":"tok_123456789"}')
        .providerRef,
    ).toBe('tok_123456789');
    for (const bad of [
      '',
      'token=',
      'token=short',
      'token=a/../b/../c1234',
      '{}',
    ]) {
      expect(() => iyzicoAdapter.verifyWebhook(ctx, {}, bad)).toThrow();
    }
  });

  it('test connection refuses keys iyzico rejects as unauthenticated, accepts an "unknown token" answer', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        json({ status: 'failure', errorMessage: 'Invalid signature' }),
      );
    expect((await iyzicoAdapter.testConnection(ctx)).ok).toBe(false);
    jest.restoreAllMocks();
    jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        status: 'failure',
        errorMessage: 'Checkout form token not found',
      }),
    );
    expect((await iyzicoAdapter.testConnection(ctx)).ok).toBe(true);
  });

  it('validates the buyer detail fields', () => {
    const f = (k: string) =>
      iyzicoAdapter.fields.find((x) => x.key === k)!.validate!;
    expect(f('buyerIdentityNumber')('123', 'TEST')).not.toBeNull();
    expect(f('buyerIdentityNumber')('12345678901', 'TEST')).toBeNull();
    expect(f('buyerEmail')('nope', 'TEST')).not.toBeNull();
    expect(f('buyerPhone')('+905350000000', 'TEST')).toBeNull();
  });
});

describe('callback redirect', () => {
  const run = async (opts: {
    accept?: string;
    gp?: string;
    fail?: boolean;
  }) => {
    const svc = {
      webhook: jest.fn(() =>
        opts.fail
          ? Promise.reject(new WebhookRejected())
          : Promise.resolve({ duplicate: false }),
      ),
      returnRedirectFor: jest.fn((gp?: string) =>
        gp && /^[A-Za-z0-9_-]{10,40}$/.test(gp)
          ? `https://pos.example/pay/return?gp=${gp}`
          : null,
      ),
    };
    const res = { redirect: jest.fn() };
    const c = new GatewayPaymentsPublicController(svc as never);
    let out: unknown;
    let err: unknown;
    try {
      out = await c.webhook(
        'r1',
        'iyzico',
        'test',
        { accept: opts.accept },
        { rawBody: Buffer.from('token=tok_123456789') } as never,
        res as never,
        opts.gp,
      );
    } catch (e) {
      err = e;
    }
    return { out, err, res };
  };

  it('sends a browser to the return page on this server', async () => {
    const { res, out } = await run({
      accept: 'text/html,application/xhtml+xml',
      gp: 'cabcdefghij1234',
    });
    expect(res.redirect).toHaveBeenCalledWith(
      303,
      'https://pos.example/pay/return?gp=cabcdefghij1234',
    );
    expect(out).toBeUndefined();
  });

  it('still lands on the return page when the callback is refused', async () => {
    const { res } = await run({
      accept: 'text/html',
      gp: 'cabcdefghij1234',
      fail: true,
    });
    expect(res.redirect).toHaveBeenCalledTimes(1);
  });

  it('never redirects a non-browser caller, or to a crafted target', async () => {
    const a = await run({ accept: 'application/json', gp: 'cabcdefghij1234' });
    expect(a.res.redirect).not.toHaveBeenCalled();
    expect(a.out).toEqual({ duplicate: false });
    const b = await run({ accept: 'text/html', gp: 'https://evil.example' });
    expect(b.res.redirect).not.toHaveBeenCalled();
  });

  it('keeps answering 401 to a refused non-browser call', async () => {
    const { err } = await run({ accept: undefined, fail: true });
    expect(err).toMatchObject({ status: 401 });
  });
});
