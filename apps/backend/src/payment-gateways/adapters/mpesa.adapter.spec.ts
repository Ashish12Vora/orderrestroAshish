import { mpesaAdapter, normalizeMpesaPhone } from './mpesa.adapter';
import type { GatewayContext } from './adapter';

const ctx: GatewayContext = {
  mode: 'TEST',
  credentials: {
    consumerKey: 'ck-spec',
    consumerSecret: 'cs-spec',
    passkey: 'pk',
    shortcode: '174379',
    environment: 'sandbox',
  },
} as unknown as GatewayContext;

const urlOf = (u: string | URL | Request): string =>
  typeof u === 'string' ? u : u instanceof URL ? u.href : u.url;

describe('normalizeMpesaPhone', () => {
  it.each([
    ['0712 345 678', '254712345678'],
    ['+254712345678', '254712345678'],
    ['254712345678', '254712345678'],
    ['712345678', '254712345678'],
    ['0112345678', '254112345678'],
    ['00254712345678', '254712345678'],
  ])('%s becomes %s', (raw, want) => {
    expect(normalizeMpesaPhone(raw)).toBe(want);
  });

  it.each(['', undefined, null, '12345', '0912345678', '+1 415 555 0100'])(
    'rejects %p',
    (raw) => {
      expect(normalizeMpesaPhone(raw)).toBeNull();
    },
  );
});

describe('mpesaAdapter', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  const reply = (body: unknown, status = 200) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );

  it('pushes a prompt to the phone and returns no checkout page', async () => {
    const calls: { url: string; body?: string }[] = [];
    global.fetch = jest.fn(
      (url: string | URL | Request, init?: RequestInit) => {
        calls.push({
          url: urlOf(url),
          body: init?.body as string | undefined,
        });
        if (urlOf(url).includes('/oauth/')) {
          return reply({ access_token: 'tok-push', expires_in: '3599' });
        }
        return reply({ ResponseCode: '0', CheckoutRequestID: 'ws_CO_1' });
      },
    );

    const r = await mpesaAdapter.createPayment(ctx, {
      amountMinor: 150_000,
      currency: 'KES',
      reference: 'ORDER-0001-LONGER-THAN-12',
      description: 'Restaurant bill that is long',
      notifyUrl: 'https://example.test/cb',
      customer: { phone: '0712345678' },
    } as never);

    expect(r).toEqual({
      providerRef: 'ws_CO_1',
      checkoutUrl: null,
      type: 'push',
    });
    const push = calls.find((c) => c.url.includes('processrequest'));
    const sent = JSON.parse(push?.body ?? '{}') as {
      Amount: number;
      PhoneNumber: string;
      AccountReference: string;
      TransactionDesc: string;
    };
    expect(sent.Amount).toBe(1500);
    expect(sent.PhoneNumber).toBe('254712345678');
    expect(sent.AccountReference.length).toBeLessThanOrEqual(12);
    expect(sent.TransactionDesc.length).toBeLessThanOrEqual(13);
  });

  it('refuses a non-KES bill and a number that is not Kenyan', async () => {
    global.fetch = jest.fn();
    const base = {
      reference: 'R',
      description: 'D',
      notifyUrl: 'https://example.test/cb',
    };
    await expect(
      mpesaAdapter.createPayment(ctx, {
        ...base,
        amountMinor: 1000,
        currency: 'USD',
        customer: { phone: '0712345678' },
      } as never),
    ).rejects.toThrow('Kenyan shillings');
    await expect(
      mpesaAdapter.createPayment(ctx, {
        ...base,
        amountMinor: 1000,
        currency: 'KES',
        customer: { phone: '+1 415 555 0100' },
      } as never),
    ).rejects.toThrow('Kenyan mobile number');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('reads the outcome from the STK query, never from the callback body', async () => {
    global.fetch = jest.fn((url: string | URL | Request) => {
      if (urlOf(url).includes('/oauth/')) {
        return reply({ access_token: 'tok-query', expires_in: '3599' });
      }
      return reply({ ResponseCode: '0', ResultCode: '1032', ResultDesc: 'x' });
    });
    const cancelled = await mpesaAdapter.fetchStatus(ctx, 'ws_CO_cancel');
    expect(cancelled.state).toBe('EXPIRED');
    expect(cancelled.paidMinor).toBe(0);

    const hook = mpesaAdapter.verifyWebhook(
      ctx,
      {},
      JSON.stringify({
        Body: {
          stkCallback: { CheckoutRequestID: 'ws_CO_cancel', ResultCode: 0 },
        },
      }),
    );
    expect(hook.providerRef).toBe('ws_CO_cancel');
  });

  it('keeps asking while Daraja says the prompt is still being processed', async () => {
    global.fetch = jest.fn((url: string | URL | Request) => {
      if (urlOf(url).includes('/oauth/')) {
        return reply({ access_token: 'tok-wait', expires_in: '3599' });
      }
      return reply(
        { errorCode: '500.001.1001', errorMessage: 'being processed' },
        500,
      );
    });
    const s = await mpesaAdapter.fetchStatus(ctx, 'ws_CO_wait');
    expect(s.state).toBe('PENDING');
  });
});
