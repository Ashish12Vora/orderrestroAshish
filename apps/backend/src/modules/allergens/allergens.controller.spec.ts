import 'reflect-metadata';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AllergensController } from './allergens.controller';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';

describe('allergen API boundaries', () => {
  it('uses separate view, manage and review permissions', () => {
    for (const [method, permission] of [
      ['workspace', 'allergens.view'],
      ['subject', 'allergens.view'],
      ['settings', 'allergens.manage'],
      ['revision', 'allergens.manage'],
      ['review', 'allergens.review'],
    ] as const) {
      expect(
        Reflect.getMetadata(
          PERMISSIONS_KEY,
          // eslint-disable-next-line @typescript-eslint/unbound-method -- Read decorator metadata without invoking the method.
          AllergensController.prototype[method],
        ),
      ).toEqual([permission]);
    }
  });
  it('checks restaurant ownership before reading evidence and validates the subject kind', async () => {
    const service = { subject: jest.fn() };
    const access = {
      assertAccess: jest.fn().mockRejectedValueOnce(new ForbiddenException()),
    };
    const controller = new AllergensController(
      service as never,
      access as never,
    );
    const user = { id: 'staff', restaurantId: 'restaurant' } as never;
    await expect(
      controller.subject(user, 'foreign', 'ingredient', 'id'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.subject).not.toHaveBeenCalled();
    access.assertAccess.mockResolvedValue(undefined);
    await expect(
      controller.subject(user, 'own', 'invalid' as never, 'id'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(service.subject).not.toHaveBeenCalled();
  });
});
