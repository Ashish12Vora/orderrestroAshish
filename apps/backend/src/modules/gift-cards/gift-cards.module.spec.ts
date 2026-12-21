import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { GiftCardsModule } from './gift-cards.module';

@Global()
@Module({
  providers: [{ provide: PrismaService, useValue: {} }],
  exports: [PrismaService],
})
class FakeDatabaseModule {}

// @AuditAction pulls AuditService into the controller's module. Hand-built
// controller unit tests cannot see a missing import; the real container can.
describe('GiftCardsModule wiring', () => {
  it('resolves every dependency of its controller', async () => {
    const mod = await Test.createTestingModule({
      imports: [FakeDatabaseModule, GiftCardsModule],
    }).compile();
    expect(mod.get(GiftCardsModule)).toBeDefined();
    await mod.close();
  });
});
