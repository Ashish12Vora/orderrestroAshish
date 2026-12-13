import {
  dashboardPrefsSchema,
  syncConflictsQuerySchema,
  syncConnectionSchema,
  syncPullQuerySchema,
  syncPushSchema,
  syncResolveSchema,
  syncSettingsSchema,
} from '@nodedr-restaurant/types';

describe('sync schemas', () => {
  it('pull: accepts digits since + device, rejects bad since/device', () => {
    expect(
      syncPullQuerySchema.safeParse({ since: '123', device: 'device-01' })
        .success,
    ).toBe(true);
    expect(
      syncPullQuerySchema.safeParse({ since: 'abc', device: 'device-01' })
        .success,
    ).toBe(false);
    expect(
      syncPullQuerySchema.safeParse({ since: '0', device: 'x' }).success,
    ).toBe(false);
  });

  it('push: accepts a well-formed change, rejects oversized batches', () => {
    const change = {
      tbl: 'orders',
      pk: { id: 'o1' },
      pkKey: 'o1',
      op: 'U' as const,
      row: { total: 10 },
      ts: '2026-12-12T00:00:00.000Z',
    };
    expect(
      syncPushSchema.safeParse({ device: 'device-01', changes: [change] })
        .success,
    ).toBe(true);
    const many = Array.from({ length: 2001 }, () => change);
    expect(
      syncPushSchema.safeParse({ device: 'device-01', changes: many }).success,
    ).toBe(false);
    expect(
      syncPushSchema.safeParse({ device: 'device-01', changes: [{ tbl: 'x' }] })
        .success,
    ).toBe(false);
  });

  it('resolve: enforces action enum and reason length', () => {
    expect(
      syncResolveSchema.safeParse({
        action: 'KEEP_CURRENT',
        reason: 'looks right',
      }).success,
    ).toBe(true);
    expect(
      syncResolveSchema.safeParse({ action: 'MAYBE', reason: 'looks right' })
        .success,
    ).toBe(false);
    expect(
      syncResolveSchema.safeParse({ action: 'KEEP_CURRENT', reason: 'no' })
        .success,
    ).toBe(false);
  });

  it('conflicts query: defaults OPEN, rejects unknown status', () => {
    expect(syncConflictsQuerySchema.safeParse({}).success).toBe(true);
    expect(syncConflictsQuerySchema.safeParse({ status: 'ALL' }).success).toBe(
      true,
    );
    expect(
      syncConflictsQuerySchema.safeParse({ status: 'EVERYTHING' }).success,
    ).toBe(false);
  });

  it('connection/settings: url shape, key length, mode enum', () => {
    expect(
      syncConnectionSchema.safeParse({
        serverUrl: 'https://orders.example.com',
        apiKey: 'x'.repeat(16),
      }).success,
    ).toBe(true);
    expect(
      syncConnectionSchema.safeParse({
        serverUrl: 'not a url',
        apiKey: 'x'.repeat(16),
      }).success,
    ).toBe(false);
    expect(
      syncSettingsSchema.safeParse({
        serverUrl: 'https://orders.example.com',
        apiKey: 'x'.repeat(16),
        mode: 'merge',
      }).success,
    ).toBe(true);
    expect(
      syncSettingsSchema.safeParse({
        serverUrl: 'https://orders.example.com',
        apiKey: 'x'.repeat(16),
        mode: 'replace',
      }).success,
    ).toBe(false);
  });
});

describe('dashboardPrefsSchema', () => {
  it('accepts normal prefs and rejects oversized lists', () => {
    expect(
      dashboardPrefsSchema.safeParse({
        topOrder: ['kpis', 'charts'],
        hidden: [],
        trendDays: 30,
      }).success,
    ).toBe(true);
    expect(
      dashboardPrefsSchema.safeParse({
        topOrder: Array.from({ length: 51 }, () => 'kpis'),
      }).success,
    ).toBe(false);
  });

  it('keeps the tolerant contract: dirty entries reach sanitizePrefs', () => {
    // Regression for dashboard-attention.e2e-spec.ts: the endpoint has
    // always accepted garbage, cleaned it via sanitizePrefs, and returned
    // 200. The boundary schema must not be stricter than that sanitizer.
    expect(
      dashboardPrefsSchema.safeParse({
        topOrder: ['kpis', '<script>', { a: 1 }, 'kpis'],
        hidden: ['tables', 'nope'],
        trendDays: 9999,
        extra: 'ignored',
      }).success,
    ).toBe(true);
  });
});
