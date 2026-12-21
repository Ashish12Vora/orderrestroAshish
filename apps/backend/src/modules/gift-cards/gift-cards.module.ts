import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { GiftCardsController } from './gift-cards.controller';
import { GiftCardsService } from './gift-cards.service';

@Module({
  imports: [AuditModule],
  controllers: [GiftCardsController],
  providers: [GiftCardsService, BranchAccessService],
  exports: [GiftCardsService],
})
export class GiftCardsModule {}
