import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { AllergensController } from './allergens.controller';
import { AllergenGraphService } from './allergen-graph.service';
import { AllergensService } from './allergens.service';

@Module({
  imports: [AuditModule],
  controllers: [AllergensController],
  providers: [AllergensService, AllergenGraphService, BranchAccessService],
  exports: [AllergensService],
})
export class AllergensModule {}
