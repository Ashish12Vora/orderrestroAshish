import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { BranchTimeService } from '../../common/services/branch-time.service';
import { AccountingController } from './accounting.controller';
import { AccountingService } from './accounting.service';
import { CashMovementsController } from './cash-movements.controller';
import { CashMovementsService } from './cash-movements.service';
import { PeriodClosingController } from './period-closing.controller';
import { PeriodClosingService } from './period-closing.service';
import { PettyCashController } from './petty-cash.controller';
import { PettyCashService } from './petty-cash.service';
import { LedgerController } from './ledger.controller';
import { LedgerService } from './ledger.service';

@Module({
  imports: [AuditModule],
  controllers: [
    AccountingController,
    LedgerController,
    PettyCashController,
    PeriodClosingController,
    CashMovementsController,
  ],
  providers: [
    AccountingService,
    CashMovementsService,
    PeriodClosingService,
    LedgerService,
    PettyCashService,
    BranchAccessService,
    BranchTimeService,
  ],
  exports: [AccountingService],
})
export class AccountingModule {}
