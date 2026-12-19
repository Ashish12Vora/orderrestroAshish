import { demoRestricted } from './demo.module';

describe('demo restrictions', () => {
  it('blocks API-key and MCP issuance for demo visitors', () => {
    expect(demoRestricted('/v1/staff-api-keys', 'POST')).toBe(true);
    expect(demoRestricted('/v1/integration-api-keys', 'POST')).toBe(true);
    expect(demoRestricted('/v1/mcp', 'POST')).toBe(true);
  });

  it('still allows ordinary reads and checkout', () => {
    expect(demoRestricted('/v1/menu', 'GET')).toBe(false);
    expect(demoRestricted('/v1/orders', 'POST')).toBe(false);
    expect(demoRestricted('/v1/mcp', 'GET')).toBe(false);
  });

  it('never hands a demo visitor a database dump', () => {
    // The demo owner has every right, so the GET exemption must not apply to
    // endpoints whose answer is the data itself.
    expect(demoRestricted('/v1/backups/export', 'GET')).toBe(true);
    expect(demoRestricted('/v1/backups/abc123/download', 'GET')).toBe(true);
    expect(demoRestricted('/v1/backups/export', 'POST')).toBe(true);
  });

  it('blocks the self-update route the anchored list misses', () => {
    expect(demoRestricted('/v1/system/update/apply', 'POST')).toBe(true);
    expect(demoRestricted('/v1/system/update/apply', 'GET')).toBe(true);
    // progress/check stay visible for the demo landing page
    expect(demoRestricted('/v1/system/update/progress', 'GET')).toBe(false);
  });
});
