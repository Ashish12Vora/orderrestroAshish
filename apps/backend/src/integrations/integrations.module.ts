import { AllergensModule } from '../modules/allergens/allergens.module';
import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { BranchAccessService } from '../common/services/branch-access.service';
import { IntegrationApiKeyGuard } from '../common/guards/integration-api-key.guard';
import { DeliveryModule } from '../modules/delivery/delivery.module';
import { MenuModule } from '../modules/menu/menu.module';
import { OrdersModule } from '../modules/orders/orders.module';
import { ReferralsModule } from '../modules/referrals/referrals.module';
import { ReservationsModule } from '../modules/reservations/reservations.module';
import { IntegrationApiKeysController } from './integration-api-keys.controller';
import { IntegrationApiKeysService } from './integration-api-keys.service';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';
import { StaffApiKeysController } from './staff-api-keys.controller';
import { StaffApiKeysService } from './staff-api-keys.service';

@Module({
  imports: [
    AllergensModule,
    ReferralsModule,
    OrdersModule,
    MenuModule,
    ReservationsModule,
    DeliveryModule,
    AuditModule,
  ],
  controllers: [
    IntegrationsController,
    IntegrationApiKeysController,
    StaffApiKeysController,
  ],
  providers: [
    IntegrationsService,
    IntegrationApiKeysService,
    StaffApiKeysService,
    IntegrationApiKeyGuard,
    BranchAccessService,
  ],
})
export class IntegrationsModule {}
