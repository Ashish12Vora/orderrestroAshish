import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { MydataController } from './mydata.controller';
import { MydataService } from './mydata.service';

@Module({
  imports: [AuditModule],
  controllers: [MydataController],
  providers: [MydataService, BranchAccessService],
  exports: [MydataService],
})
export class MydataModule {}
