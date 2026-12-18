/* eslint-disable @typescript-eslint/require-await -- hand-built prisma fake */
import { MenuService } from './menu.service';

describe('MenuService.deleteItem combo cleanup batching', () => {
  it('clears isCombo with groupBy + updateMany instead of per-parent counts', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const groupBy = jest
      .fn()
      .mockResolvedValue([
        { comboItemId: 'combo-still-has-components', _count: { _all: 2 } },
      ]);
    const menuItemDelete = jest.fn().mockResolvedValue({});
    const tx = {
      comboComponent: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { comboItemId: 'combo-still-has-components' },
            { comboItemId: 'combo-emptied' },
            { comboItemId: 'combo-emptied' },
          ]),
        deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
        groupBy,
        count: jest.fn(),
      },
      menuItem: {
        updateMany,
        delete: menuItemDelete,
      },
    };
    const prisma = {
      menuItem: {
        findFirst: jest.fn().mockResolvedValue({ id: 'item-1' }),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn().mockResolvedValue({}),
      },
      orderItem: { count: jest.fn().mockResolvedValue(0) },
      orderItemComboComponent: { count: jest.fn().mockResolvedValue(0) },
      allergenSubject: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const service = new MenuService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.deleteItem('b1', 'item-1');

    expect(result).toEqual({ ok: true, softDeleted: false });
    // No per-parent counting anymore.
    expect(tx.comboComponent.count).not.toHaveBeenCalled();
    expect(groupBy).toHaveBeenCalledTimes(1);
    // Only the emptied combo gets its flag cleared, in one updateMany.
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['combo-emptied'] } },
      data: { isCombo: false },
    });
    expect(menuItemDelete).toHaveBeenCalledWith({ where: { id: 'item-1' } });
  });
});
