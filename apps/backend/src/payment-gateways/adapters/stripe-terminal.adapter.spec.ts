import { createHmac } from 'crypto';
import { stripeTerminalAdapter as a } from './stripe-terminal.adapter';
import type { GatewayContext } from './adapter';

const ctx = {
  mode: 'TEST',
  credentials: {
    secretKey: 'sk_test_x',
    readerId: 'tmr_123',
    webhookSecret: 'whsec_x',
  },
} as unknown as GatewayContext;

const urlOf = (u: string | URL | Request): string =>
  typeof u === 'string' ? u : u instanceof URL ? u.href : u.url;

const json = (b: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(b), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

describe('stripeTerminalAdapter', () => {
  const real = global.fetch;
  afterEach(() => {
    global.fetch = real;
  });

  it('creates a card_present intent, sends it to the reader and returns a push payment', async () => {
    const calls: { url: string; body?: string }[] = [];
    global.fetch = jest.fn((u: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(u);
      calls.push({ url, body: init?.body as string });
      return json(
        url.endsWith('/payment_intents') ? { id: 'pi_1' } : { id: 'tmr_123' },
      );
    }) as typeof fetch;
    const r = await a.createPayment(ctx, {
      amountMinor: 1250,
      currency: 'EUR',
      reference: 'gp1',
      description: 'Bill',
      returnUrl: '',
      notifyUrl: '',
    });
    expect(r).toEqual({ providerRef: 'pi_1', checkoutUrl: null, type: 'push' });
    expect(calls[0].body).toContain('amount=1250');
    expect(calls[0].body).toContain('currency=eur');
    expect(calls[0].body).toContain('card_present');
    expect(calls[1].url).toContain(
      '/v1/terminal/readers/tmr_123/process_payment_intent',
    );
    expect(calls[1].body).toBe('payment_intent=pi_1');
  });

  it('cancels the intent when the reader refuses it', async () => {
    const urls: string[] = [];
    global.fetch = jest.fn((u: string | URL | Request) => {
      const url = urlOf(u);
      urls.push(url);
      if (url.endsWith('/payment_intents')) return json({ id: 'pi_2' });
      if (url.includes('process_payment_intent'))
        return json({ error: { message: 'Reader offline' } }, 400);
      return json({ id: 'pi_2' });
    }) as typeof fetch;
    await expect(
      a.createPayment(ctx, {
        amountMinor: 100,
        currency: 'USD',
        reference: 'gp2',
        description: 'x',
        returnUrl: '',
        notifyUrl: '',
      }),
    ).rejects.toThrow();
    expect(urls.some((u) => u.endsWith('/payment_intents/pi_2/cancel'))).toBe(
      true,
    );
  });

  const status = (pi: object, reader: object = {}) => {
    global.fetch = jest.fn((u: string | URL | Request) =>
      json(urlOf(u).includes('/terminal/readers/') ? reader : pi),
    ) as typeof fetch;
    return a.fetchStatus(ctx, 'pi_1');
  };
  const base = {
    id: 'pi_1',
    amount: 500,
    currency: 'eur',
    metadata: { gatewayPaymentId: 'gp1' },
  };

  it('maps intent states', async () => {
    expect(
      (await status({ ...base, status: 'succeeded', amount_received: 500 }))
        .state,
    ).toBe('PAID');
    expect(
      (await status({ ...base, status: 'succeeded', amount_received: 500 }))
        .paidMinor,
    ).toBe(500);
    expect((await status({ ...base, status: 'canceled' })).state).toBe(
      'FAILED',
    );
    expect(
      (
        await status({
          ...base,
          status: 'requires_payment_method',
          last_payment_error: { message: 'declined' },
        })
      ).state,
    ).toBe('FAILED');
    expect(
      (
        await status(
          { ...base, status: 'requires_payment_method' },
          { action: { status: 'in_progress' } },
        )
      ).state,
    ).toBe('PENDING');
  });

  it('fails when the customer cancelled on the reader', async () => {
    const s = await status(
      { ...base, status: 'requires_payment_method' },
      {
        action: {
          status: 'failed',
          process_payment_intent: { payment_intent: 'pi_1' },
        },
      },
    );
    expect(s.state).toBe('FAILED');
  });

  it('never reports paid for an unpaid intent', async () => {
    const s = await status({ ...base, status: 'requires_action' });
    expect(s.paidMinor).toBe(0);
  });

  it('verifies webhooks and names the payment intent', () => {
    const body = JSON.stringify({
      id: 'evt_1',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_1', object: 'payment_intent' } },
    });
    const t = String(Math.floor(Date.now() / 1000));
    const sig = createHmac('sha256', 'whsec_x')
      .update(`${t}.${body}`)
      .digest('hex');
    expect(
      a.verifyWebhook(ctx, { 'stripe-signature': `t=${t},v1=${sig}` }, body),
    ).toEqual({ eventId: 'evt_1', providerRef: 'pi_1' });
    expect(() =>
      a.verifyWebhook(ctx, { 'stripe-signature': `t=${t},v1=bad` }, body),
    ).toThrow();
  });

  it('validates reader id and key mode', () => {
    const f = (k: string) => a.fields.find((x) => x.key === k)!;
    expect(f('readerId').validate!('abc', 'TEST')).not.toBeNull();
    expect(f('readerId').validate!('tmr_abc1', 'TEST')).toBeNull();
    expect(f('secretKey').validate!('sk_live_x', 'TEST')).not.toBeNull();
    expect(f('webhookSecret').required).toBe(false);
  });
});
