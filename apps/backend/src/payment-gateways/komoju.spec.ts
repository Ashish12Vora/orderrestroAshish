import { createHmac } from 'crypto';
import { komojuAdapter } from './adapters/komoju.adapter';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const calls = (spy: jest.SpyInstance) =>
  spy.mock.calls as [string, RequestInit][];
afterEach(() => jest.restoreAllMocks());

const ctx = {
  mode: 'TEST' as const,
  credentials: { secretKey: 'sk_test_x', webhookSecret: 'whsec' },
};
const sign = (body: string, key = 'whsec') =>
  createHmac('sha256', key).update(body).digest('hex');

describe('KOMOJU adapter', () => {
  it('creates a payment-mode session carrying our reference', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() =>
      json({
        id: 'sess1',
        session_url: 'https://komoju.com/en/sessions/sess1',
      }),
    );
    const r = await komojuAdapter.createPayment(ctx, {
      amountMinor: 1500,
      currency: 'JPY',
      reference: 'gp1',
      description: 'Cafe - order 7',
      returnUrl: 'https://x/pay/return',
      notifyUrl: 'https://x/hook',
    });
    const [url, init] = calls(spy)[0];
    expect(url).toBe('https://komoju.com/api/v1/sessions');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('sk_test_x:').toString('base64')}`,
    );
    expect(JSON.parse(init.body as string)).toMatchObject({
      mode: 'payment',
      amount: 1500,
      currency: 'JPY',
      return_url: 'https://x/pay/return',
      metadata: { gatewayPaymentId: 'gp1' },
      payment_data: { capture: 'auto', external_order_num: 'gp1' },
    });
    expect(r).toEqual({
      providerRef: 'sess1',
      checkoutUrl: 'https://komoju.com/en/sessions/sess1',
    });
  });

  it('is paid only when the payment is captured; authorized (konbini instructions) is pending', async () => {
    const sess = (payment: object | null, extra: object = {}) =>
      jest.spyOn(global, 'fetch').mockImplementationOnce(() =>
        json({
          id: 'sess1',
          amount: 1500,
          currency: 'JPY',
          metadata: { gatewayPaymentId: 'gp1' },
          payment,
          ...extra,
        }),
      );
    sess({ id: 'pay1', status: 'captured', amount: 1500, currency: 'JPY' });
    expect(await komojuAdapter.fetchStatus(ctx, 'sess1')).toMatchObject({
      state: 'PAID',
      paidMinor: 1500,
      currency: 'JPY',
      reference: 'gp1',
      providerPaymentId: 'pay1',
    });
    sess({ id: 'pay1', status: 'authorized', amount: 1500, currency: 'JPY' });
    expect((await komojuAdapter.fetchStatus(ctx, 'sess1')).state).toBe(
      'PENDING',
    );
    sess(null);
    expect((await komojuAdapter.fetchStatus(ctx, 'sess1')).state).toBe(
      'PENDING',
    );
    sess({ id: 'pay1', status: 'expired', amount: 1500, currency: 'JPY' });
    expect((await komojuAdapter.fetchStatus(ctx, 'sess1')).state).toBe(
      'EXPIRED',
    );
    sess({ id: 'pay1', status: 'failed', amount: 1500, currency: 'JPY' });
    expect((await komojuAdapter.fetchStatus(ctx, 'sess1')).state).toBe(
      'FAILED',
    );
    sess(null, { cancelled_at: '2026-12-12T00:00:00Z' });
    expect((await komojuAdapter.fetchStatus(ctx, 'sess1')).state).toBe(
      'FAILED',
    );
    sess(null, { expired: true });
    expect((await komojuAdapter.fetchStatus(ctx, 'sess1')).state).toBe(
      'EXPIRED',
    );
  });

  it('verifies the HMAC-SHA256 signature and names the session', () => {
    const body = JSON.stringify({
      type: 'payment.captured',
      data: { id: 'pay1', session: 'sess1' },
    });
    const v = komojuAdapter.verifyWebhook(
      ctx,
      { 'x-komoju-signature': sign(body) },
      body,
    );
    expect(v.providerRef).toBe('sess1');
    expect(v.eventId).toMatch(/^komoju:[0-9a-f]{64}$/);
  });

  it('rejects a missing, wrong, other-key or tampered signature', () => {
    const body = JSON.stringify({
      type: 'payment.captured',
      data: { session: 'sess1' },
    });
    const v =
      (h: Record<string, string>, b = body) =>
      () =>
        komojuAdapter.verifyWebhook(ctx, h, b);
    expect(v({})).toThrow();
    expect(v({ 'x-komoju-signature': 'abc' })).toThrow();
    expect(v({ 'x-komoju-signature': sign(body, 'other') })).toThrow();
    expect(v({ 'x-komoju-signature': sign(body) }, body + ' ')).toThrow();
    expect(() =>
      komojuAdapter.verifyWebhook(
        { ...ctx, credentials: { secretKey: 'k' } },
        { 'x-komoju-signature': sign(body, '') },
        body,
      ),
    ).toThrow();
  });
});
