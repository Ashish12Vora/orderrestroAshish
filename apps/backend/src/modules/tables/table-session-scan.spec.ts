import { createHash } from 'node:crypto';
import { TableSessionsService } from './table-sessions.service';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

function setup(over: Record<string, unknown> = {}) {
  const session = {
    id: 's1',
    branchId: 'b1',
    tableId: 't1',
    status: 'ACTIVE',
    expiresAt: new Date(Date.now() + 3_600_000),
    joinSecret: 'a'.repeat(64),
    codeHash: 'x',
    lockedUntil: null,
    ...over,
  };
  const grants: Record<string, unknown>[] = [];
  const prisma = {
    tableSession: {
      findMany: jest
        .fn()
        .mockResolvedValue(session.status === 'ACTIVE' ? [session] : []),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    tableSessionGrant: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
        grants.push(data);
        return Promise.resolve(data);
      }),
      findMany: jest.fn(() => Promise.resolve([...grants])),
      findUnique: jest.fn(({ where }: { where: { tokenHash: string } }) => {
        const g = grants.find((x) => x.tokenHash === where.tokenHash);
        return Promise.resolve(g ? { ...g, session } : null);
      }),
    },
    order: { count: jest.fn().mockResolvedValue(0) },
    table: {
      findUnique: jest.fn().mockResolvedValue({ qrToken: 'qr1', number: '4' }),
    },
  };
  const svc = new TableSessionsService(
    prisma as never,
    { record: jest.fn() } as never,
  );
  return { svc, prisma, grants };
}

const IP = '192.168.1.50';
const UA = 'Mozilla/5.0 (Phone)';
const DEVICE = 'device-abc';

describe('seated-table scan join (printed QR, no code)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('first scan on a seated table issues a device-bound grant', async () => {
    const { svc, grants } = setup();
    const { token } = await svc.joinByScan('t1', IP, UA, DEVICE);
    expect(token).toBeTruthy();
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      sessionId: 's1',
      ipHash: sha(IP),
      uaHash: sha(UA),
      deviceId: DEVICE,
    });
    expect(grants[0]).not.toMatchObject({ tokenHash: token });
  });

  it('the same phone scanning again reuses its own pass slot (no lockout)', async () => {
    const { svc } = setup();
    await svc.joinByScan('t1', IP, UA, DEVICE);
    const again = await svc.joinByScan('t1', IP, UA, DEVICE);
    expect(again.token).toBeTruthy();
  });

  it('a second, different phone is refused while the first holds the pass', async () => {
    const { svc } = setup();
    await svc.joinByScan('t1', IP, UA, DEVICE);
    await expect(
      svc.joinByScan('t1', '10.0.0.9', 'OtherPhone/1', 'device-xyz'),
    ).rejects.toMatchObject({
      response: { code: 'TABLE_SESSION_LOCKED' },
    });
  });

  it('a table that is not seated (no live session) refuses scan joins', async () => {
    const { svc } = setup({ status: 'CLOSED' });
    await expect(svc.joinByScan('t1', IP, UA, DEVICE)).rejects.toMatchObject({
      response: { code: 'TABLE_SESSION_EXPIRED' },
    });
  });

  it('a scan-issued pass is rejected when presented by another device', async () => {
    const { svc } = setup();
    const { token } = await svc.joinByScan('t1', IP, UA, DEVICE);
    await svc.assertGrant('t1', token, {
      ip: IP,
      userAgent: UA,
      deviceId: DEVICE,
    });
    await expect(
      svc.assertGrant('t1', token, {
        ip: '203.0.113.7',
        userAgent: 'OtherPhone/1',
        deviceId: 'device-xyz',
      }),
    ).rejects.toMatchObject({
      response: { code: 'TABLE_SESSION_REQUIRED' },
    });
  });

  it('code-issued grants (no binding columns) keep working from anywhere', async () => {
    const { svc, grants } = setup();
    const raw = 'code-grant-token';
    grants.push({
      sessionId: 's1',
      tokenHash: sha(raw),
      ipHash: null,
      uaHash: null,
      deviceId: null,
    });
    await svc.assertGrant('t1', raw, {
      ip: '203.0.113.7',
      userAgent: 'Whatever/9',
      deviceId: 'someone-else',
    });
  });
});
