/* eslint-disable @typescript-eslint/require-await -- hand-built Prisma fakes */

// setPermissionOverrides must enforce a ceiling on the TARGET account, not only
// on the keys being granted. Before the fix a lower-privileged users.manage +
// roles.manage holder could wipe a live DENY override off a more powerful
// (non-OWNER) account, effectively elevating it.

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { SessionUser } from '@estiasipos-restaurant/types';
import { UsersService } from './users.service';

function actor(perms: string[]): SessionUser {
  return {
    id: 'actor',
    restaurantId: 'r1',
    name: 'Actor',
    roleId: 'role-actor',
    roleName: 'CUSTOM',
    permissions: perms,
  };
}

function prismaWithTarget(target: unknown) {
  return {
    user: {
      findFirst: jest.fn(async () => target),
      // the method returns the refreshed row; the ceiling check fires first
      findFirstOrThrow: jest.fn(async () => ({})),
    },
    permission: { findMany: jest.fn(async () => []) },
    userPermissionOverride: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    $transaction: jest.fn(async (ops: unknown[]) => ops),
  } as never;
}

describe('UsersService.setPermissionOverrides — target ceiling', () => {
  it('refuses when the target holds a permission the actor does not', async () => {
    // Target's role grants a permission the actor lacks (actor holds only
    // users.manage). The actor must not be able to touch this account at all.
    const target = {
      id: 'victim',
      role: {
        name: 'RESTAURANT_MANAGER',
        permissions: [
          { permission: { key: 'users.manage' } },
          { permission: { key: 'refunds.process' } },
        ],
      },
      permissionOverrides: [],
    };
    const svc = new UsersService(prismaWithTarget(target), {
      record: jest.fn(),
    } as never);
    await expect(
      svc.setPermissionOverrides('r1', actor(['users.manage']), 'victim', {
        overrides: [],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows managing a target that is within the actor ceiling', async () => {
    const target = {
      id: 'peer',
      role: {
        name: 'CASHIER',
        permissions: [{ permission: { key: 'users.manage' } }],
      },
      permissionOverrides: [],
    };
    const svc = new UsersService(prismaWithTarget(target), {
      record: jest.fn(),
    } as never);
    await expect(
      svc.setPermissionOverrides('r1', actor(['users.manage']), 'peer', {
        overrides: [],
      }),
    ).resolves.toBeDefined();
  });

  it('still refuses OWNER and self', async () => {
    const owner = {
      id: 'owner',
      role: { name: 'OWNER', permissions: [] },
      permissionOverrides: [],
    };
    const svc = new UsersService(prismaWithTarget(owner), {
      record: jest.fn(),
    } as never);
    await expect(
      svc.setPermissionOverrides(
        'r1',
        actor(['users.manage', 'roles.manage']),
        'owner',
        {
          overrides: [],
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      svc.setPermissionOverrides('r1', actor(['users.manage']), 'actor', {
        overrides: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
