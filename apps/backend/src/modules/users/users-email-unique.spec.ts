/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/require-await -- hand-built Prisma fakes */
import { ConflictException } from '@nestjs/common';
import { UsersService } from './users.service';

function setup(otherHolder: boolean) {
  const findFirst = jest.fn();
  // 1st call loads the account being edited, 2nd looks for an email clash.
  findFirst.mockResolvedValueOnce({
    id: 'u2',
    email: 'old@example.com',
    role: {
      name: 'WAITER',
      permissions: [{ permission: { key: 'orders.create' } }],
    },
    permissionOverrides: [],
  });
  findFirst.mockResolvedValueOnce(otherHolder ? { id: 'u3' } : null);
  const update = jest.fn().mockResolvedValue({ id: 'u2' });
  const svc: any = Object.create(UsersService.prototype);
  svc.prisma = { user: { findFirst, update, count: jest.fn() } };
  svc.audit = { record: jest.fn(async () => ({})) };
  svc.assertDepartmentInRestaurant = jest.fn(async () => undefined);
  return { svc, update, findFirst };
}

const actor = {
  id: 'u1',
  restaurantId: 'r1',
  roleName: 'OWNER',
  permissions: ['users.manage', 'orders.create'],
};

describe('staff email uniqueness on edit', () => {
  it('refuses an email another account in the restaurant already uses', async () => {
    const { svc, update, findFirst } = setup(true);
    await expect(
      svc.update('r1', 'u1', 'u2', { email: 'taken@example.com' }, actor),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
    expect(findFirst.mock.calls[1][0].where).toMatchObject({
      restaurantId: 'r1',
      email: 'taken@example.com',
      id: { not: 'u2' },
    });
  });

  it('allows a free email', async () => {
    const { svc, update } = setup(false);
    await svc.update('r1', 'u1', 'u2', { email: 'new@example.com' }, actor);
    expect(update).toHaveBeenCalled();
  });
});
