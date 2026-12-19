import { ForbiddenException } from '@nestjs/common';
import { BackupService } from './backup.service';

// Regression spec for BSI-BUGHUNT-2026-12-19 HIGH: clearConfig() was gated
// only by @InstanceAuth('backup.manage') while setConfig() and restore()
// re-check requireOwner() — an ADMINISTRATOR could silently delete the
// backup config and scheduled offsite backups would stop without notice.

function service() {
  const prisma = {
    backupConfig: {
      findUnique: jest.fn().mockResolvedValue(null),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    // status() probes the last verified and last any backup.
    backup: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
  };
  const svc = new BackupService(
    prisma as never,
    { record: jest.fn().mockResolvedValue(undefined) } as never,
    { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as never,
  );
  return { svc, prisma };
}

const admin = {
  id: 'u-admin',
  restaurantId: 'r1',
  name: 'Admin',
  roleId: 'role-admin',
  roleName: 'ADMINISTRATOR',
  permissions: ['backup.manage'],
} as never;

const owner = {
  id: 'u-owner',
  restaurantId: 'r1',
  name: 'Owner',
  roleId: 'role-owner',
  roleName: 'OWNER',
  permissions: ['backup.manage'],
} as never;

describe('BackupService.clearConfig owner gate', () => {
  it('refuses a non-owner administrator and deletes nothing', async () => {
    const { svc, prisma } = service();
    await expect(svc.clearConfig(admin)).rejects.toThrow(ForbiddenException);
    expect(prisma.backupConfig.deleteMany).not.toHaveBeenCalled();
  });

  it('lets the owner clear the config', async () => {
    const { svc, prisma } = service();
    await expect(svc.clearConfig(owner)).resolves.toBeDefined();
    expect(prisma.backupConfig.deleteMany).toHaveBeenCalled();
  });
});
