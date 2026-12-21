import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
} from '@nodedr-restaurant/types';
import { HrController } from '../modules/hr/hr.controller';

describe('payroll permission', () => {
  it('is a separate permission from schedule management', () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(keys).toContain('payroll.manage');
    expect(keys).toContain('staff.manage');
  });

  it('is held by owners, administrators and managers, not by shift staff', () => {
    expect(DEFAULT_ROLE_PERMISSIONS.OWNER).toContain('payroll.manage');
    expect(DEFAULT_ROLE_PERMISSIONS.ADMINISTRATOR).toContain('payroll.manage');
    expect(DEFAULT_ROLE_PERMISSIONS.RESTAURANT_MANAGER).toContain(
      'payroll.manage',
    );
    for (const role of ['CASHIER', 'WAITER', 'ACCOUNTANT'] as const)
      expect(DEFAULT_ROLE_PERMISSIONS[role]).not.toContain('payroll.manage');
  });

  it('no pay or payroll route is reachable with only staff.manage', () => {
    const proto = HrController.prototype as unknown as Record<string, unknown>;
    const routes = Object.getOwnPropertyNames(proto).filter(
      (n) => n !== 'constructor',
    );
    const payRoutes = [
      'pay',
      'setPay',
      'runs',
      'run',
      'createRun',
      'finalize',
      'adjustLine',
      'payRun',
      'reopen',
      'exportCsv',
      'slip',
      'deleteRun',
    ];
    for (const name of payRoutes) {
      expect(routes).toContain(name);
      const handler = proto[name] as object;
      const metas = Reflect.getMetadataKeys(handler).map((k: unknown) =>
        JSON.stringify(Reflect.getMetadata(k as string, handler)),
      );
      expect(metas.join(' ')).toContain('payroll.manage');
      expect(metas.join(' ')).not.toContain('staff.manage');
    }
  });
});
