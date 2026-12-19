import { ConflictException } from '@nestjs/common';
import { UsersService } from './users.service';
import type { UpdateStaffDto } from '@estiasipos-restaurant/types';

// Regression spec for BSI-BUGHUNT-2026-12-19 HIGH: update() accepted any
// email while create() enforced restaurant-scoped uniqueness, so an edit
// could create a second account with the same email and make the
// login-by-email scan ambiguous.

const restaurantId = 'r1';
const targetId = 'u2';

const actor = {
  id: 'u1',
  restaurantId,
  name: 'Owner',
  roleId: 'role-owner',
  roleName: 'OWNER',
  // OWNER sees everything the ceiling check asks for, including the
  // target's own permission (mayManageRole requires it).
  permissions: ['staff.manage', 'roles.manage', 'staff.read', 'orders.use'],
};

// The target's persisted shape (role + ceiling subject input).
const existing = {
  id: targetId,
  restaurantId,
  email: 'old@example.com',
  roleId: 'role-waiter',
  role: {
    name: 'WAITER',
    permissions: [{ permission: { key: 'orders.use' } }],
  },
  permissionOverrides: [],
};

function prisma(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    user: {
      findFirst: jest.fn(),
      update: jest.fn().mockResolvedValue({ ...existing }),
    },
    ...overrides,
  };
}

function serviceWith(prismaMock: ReturnType<typeof prisma>) {
  return new UsersService(
    prismaMock as never,
    { record: jest.fn().mockResolvedValue(undefined) } as never,
  );
}

const dto = (email: string | undefined): UpdateStaffDto => ({
  name: 'Waiter',
  ...(email ? { email } : {}),
});

describe('UsersService.update email uniqueness', () => {
  it('rejects an email already held by another account in the restaurant', async () => {
    const prismaMock = prisma();
    prismaMock.user.findFirst
      .mockResolvedValueOnce(existing) // load target
      .mockResolvedValueOnce({ id: 'u3', email: 'dup@example.com' }); // duplicate lookup
    const svc = serviceWith(prismaMock);

    await expect(
      svc.update(
        restaurantId,
        actor.id,
        targetId,
        dto('dup@example.com'),
        actor,
      ),
    ).rejects.toThrow(ConflictException);

    expect(prismaMock.user.findFirst).toHaveBeenLastCalledWith({
      where: { restaurantId, email: 'dup@example.com', id: { not: targetId } },
    });
    // The update itself must never run.
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("allows keeping the target's own email", async () => {
    const prismaMock = prisma();
    prismaMock.user.findFirst
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(null); // only the target itself matches, excluded
    const svc = serviceWith(prismaMock);

    await expect(
      svc.update(
        restaurantId,
        actor.id,
        targetId,
        dto('old@example.com'),
        actor,
      ),
    ).resolves.toBeDefined();
    expect(prismaMock.user.update).toHaveBeenCalled();
  });
});
