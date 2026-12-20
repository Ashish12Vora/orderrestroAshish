import { BadRequestException, type ArgumentMetadata } from '@nestjs/common';
import { tableStatusUpdateSchema } from '@nodedr-restaurant/types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { TablesService } from './tables.service';

const meta: ArgumentMetadata = { type: 'body', metatype: Object };

describe('table status update', () => {
  it('rejects an unknown status, strips unknown fields and accepts null waiter', () => {
    const pipe = new ZodValidationPipe(tableStatusUpdateSchema);
    expect(() => pipe.transform({ status: 'NOPE' }, meta)).toThrow(
      BadRequestException,
    );
    expect(pipe.transform({ status: 'OCCUPIED', branchId: 'x' }, meta)).toEqual(
      {
        status: 'OCCUPIED',
      },
    );
    expect(
      pipe.transform({ status: 'OCCUPIED', assignedWaiterId: null }, meta),
    ).toEqual({ status: 'OCCUPIED', assignedWaiterId: null });
  });

  function make(userBranch: { id: string } | null) {
    const prisma = {
      table: {
        findFirst: jest.fn().mockResolvedValue({ id: 't1' }),
        update: jest.fn((arg: { data: Record<string, unknown> }) =>
          Promise.resolve({ id: 't1', ...arg.data }),
        ),
      },
      order: { findFirst: jest.fn().mockResolvedValue(null) },
      tableSession: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      userBranch: { findFirst: jest.fn().mockResolvedValue(userBranch) },
    };
    const realtime = { emitToBranch: jest.fn() };
    return {
      service: new TablesService(prisma as never, realtime as never),
      prisma,
    };
  }

  it('refuses a waiter who does not work at this branch', async () => {
    const { service, prisma } = make(null);
    await expect(
      service.updateTableStatus('b1', 't1', 'OCCUPIED', 'foreign-user'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.table.update).not.toHaveBeenCalled();
  });

  it('assigns a waiter who works at the branch', async () => {
    const { service, prisma } = make({ id: 'ub1' });
    await service.updateTableStatus('b1', 't1', 'OCCUPIED', 'w1');
    expect(prisma.userBranch.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'w1', branchId: 'b1' } }),
    );
    expect(prisma.table.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ assignedWaiterId: 'w1' }) as object,
      }),
    );
  });

  it('clears the waiter with null and leaves it alone when omitted', async () => {
    const cleared = make(undefined as never);
    await cleared.service.updateTableStatus('b1', 't1', 'OCCUPIED', null);
    expect(cleared.prisma.userBranch.findFirst).not.toHaveBeenCalled();
    expect(cleared.prisma.table.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ assignedWaiterId: null }) as object,
      }),
    );

    const untouched = make(undefined as never);
    await untouched.service.updateTableStatus('b1', 't1', 'OCCUPIED');
    // Omitted waiter: the update must not carry the key at all.
    const [[callArg]] = untouched.prisma.table.update.mock.calls;
    expect('assignedWaiterId' in callArg.data).toBe(false);
  });
});
