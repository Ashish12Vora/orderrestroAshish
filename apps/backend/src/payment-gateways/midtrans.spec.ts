import { createHash } from 'crypto';
import { midtransAdapter } from './adapters/midtrans.adapter';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const calls = (spy: jest.SpyInstance) =>
  spy.mock.calls as [string, RequestInit][];
afterEach(() => jest.restoreAllMocks());

const KEY = 'SB-Mid-server-abc123';
const ctx = { mode: 'TEST' as const, credentials: { serverKey: KEY } };
const sign = (o: string, c: string, g: string, k = KEY) =>
  createHash('sha512').update(`${o}${c}${g}${k}`).digest('hex');

describe('Midtrans adapter', () => {
  it('creates a Snap transaction on the sandbox with our payment id as order_id', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        token: 't',
        redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/t',
      }),
    );
    const r = await midtransAdapter.createPayment(ctx, {
      amountMinor: 15460000,
      currency: 'IDR',
      reference: 'gp1',
      description: 'Warung - order 7',
      returnUrl: 'https://x/pay/return',
      notifyUrl: 'https://x/hook',
    });
    const [url, init] = calls(spy)[0];
    expect(url).toBe('https://app.sandbox.midtrans.com/snap/v1/transactions');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from(`${KEY}:`).toString('base64')}`,
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      transaction_details: { order_id: 'gp1', gross_amount: 154600 },
      callbacks: { finish: 'https://x/pay/return' },
    });
    expect(r).toEqual({
      providerRef: 'gp1',
      checkoutUrl: 'https://app.sandbox.midtrans.com/snap/v4/redirection/t',
    });
  });

  it('uses the production hosts in LIVE mode', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        redirect_url: 'https://app.midtrans.com/snap/v4/redirection/t',
      }),
    );
    await midtransAdapter.createPayment(
      { mode: 'LIVE', credentials: { serverKey: 'Mid-server-x' } },
      {
        amountMinor: 1000000,
        currency: 'IDR',
        reference: 'gp2',
        description: 'd',
        returnUrl: 'https://x/r',
        notifyUrl: 'https://x/h',
      },
    );
    expect(calls(spy)[0][0]).toBe(
      'https://app.midtrans.com/snap/v1/transactions',
    );
  });

  it('refuses fractional rupiah instead of sending a bill Midtrans would reject', async () => {
    const spy = jest.spyOn(global, 'fetch');
    await expect(
      midtransAdapter.createPayment(ctx, {
        amountMinor: 1050,
        currency: 'IDR',
        reference: 'g',
        description: 'd',
        returnUrl: 'https://x/r',
        notifyUrl: 'https://x/h',
      }),
    ).rejects.toThrow(/whole rupiah/);
    expect(spy).not.toHaveBeenCalled();
  });

  it('maps statuses: settlement and clean capture are paid, challenge is not', async () => {
    const status = (transaction_status: string, fraud_status = 'accept') =>
      jest.spyOn(global, 'fetch').mockImplementation(() =>
        json({
          status_code: '200',
          transaction_status,
          fraud_status,
          gross_amount: '154600.00',
          currency: 'IDR',
          order_id: 'gp1',
          transaction_id: 'tx1',
        }),
      );
    status('settlement');
    expect(await midtransAdapter.fetchStatus(ctx, 'gp1')).toMatchObject({
      state: 'PAID',
      paidMinor: 15460000,
      reference: 'gp1',
      providerPaymentId: 'tx1',
    });
    jest.restoreAllMocks();
    status('capture', 'challenge');
    expect((await midtransAdapter.fetchStatus(ctx, 'gp1')).state).toBe(
      'PENDING',
    );
    jest.restoreAllMocks();
    for (const [t, want] of [
      ['pending', 'PENDING'],
      ['expire', 'EXPIRED'],
      ['deny', 'FAILED'],
      ['cancel', 'FAILED'],
    ] as const) {
      status(t);
      const got = await midtransAdapter.fetchStatus(ctx, 'gp1');
      expect(got.state).toBe(want);
      expect(got.paidMinor).toBe(0);
      jest.restoreAllMocks();
    }
  });

  it('treats an order the customer has not started paying as pending (HTTP 404 and body 404)', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockImplementationOnce(() => json({ status_code: '404' }));
    expect((await midtransAdapter.fetchStatus(ctx, 'gp1')).state).toBe(
      'PENDING',
    );
    jest
      .spyOn(global, 'fetch')
      .mockImplementationOnce(() => json({ status_message: 'x' }, 404));
    expect((await midtransAdapter.fetchStatus(ctx, 'gp1')).state).toBe(
      'PENDING',
    );
  });

  it('accepts a notification signed with SHA512(order_id+status_code+gross_amount+server key)', () => {
    const body = JSON.stringify({
      order_id: 'gp1',
      status_code: '200',
      gross_amount: '154600.00',
      signature_key: sign('gp1', '200', '154600.00'),
      transaction_status: 'settlement',
    });
    const v = midtransAdapter.verifyWebhook(ctx, {}, body);
    expect(v.providerRef).toBe('gp1');
    expect(v.eventId).toMatch(/^midtrans:[0-9a-f]{64}$/);
  });

  it('rejects a wrong signature, another key, a tampered amount and a body without signature fields', () => {
    const mk = (o: Record<string, string>) => JSON.stringify(o);
    const good = {
      order_id: 'gp1',
      status_code: '200',
      gross_amount: '154600.00',
    };
    expect(() =>
      midtransAdapter.verifyWebhook(
        ctx,
        {},
        mk({ ...good, signature_key: 'ab' }),
      ),
    ).toThrow();
    expect(() =>
      midtransAdapter.verifyWebhook(
        ctx,
        {},
        mk({
          ...good,
          signature_key: sign('gp1', '200', '154600.00', 'other'),
        }),
      ),
    ).toThrow();
    expect(() =>
      midtransAdapter.verifyWebhook(
        ctx,
        {},
        mk({
          ...good,
          gross_amount: '1.00',
          signature_key: sign('gp1', '200', '154600.00'),
        }),
      ),
    ).toThrow();
    expect(() => midtransAdapter.verifyWebhook(ctx, {}, mk(good))).toThrow();
    expect(() => midtransAdapter.verifyWebhook(ctx, {}, 'not json')).toThrow();
  });

  it('validates the key prefix per mode and reports a bad key from the test call', async () => {
    const f = midtransAdapter.fields[0];
    expect(f.validate!('SB-Mid-server-x', 'TEST')).toBeNull();
    expect(f.validate!('Mid-server-x', 'TEST')).not.toBeNull();
    expect(f.validate!('Mid-server-x', 'LIVE')).toBeNull();
    jest
      .spyOn(global, 'fetch')
      .mockImplementation(() => json({ error_messages: ['x'] }, 401));
    expect((await midtransAdapter.testConnection(ctx)).ok).toBe(false);
  });
});
