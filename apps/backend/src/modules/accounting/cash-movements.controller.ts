import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  UsePipes,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  cashMovementSchema,
  cashMovementVoidSchema,
  type CashMovementDto,
  type CashMovementVoidDto,
  type SessionUser,
} from '@nodedr-restaurant/types';
import { AuditAction } from '../../audit/audit-action';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { CashMovementsService } from './cash-movements.service';

@ApiTags('accounting')
@Controller('v1/accounting/cash-movements')
export class CashMovementsController {
  constructor(
    private readonly movements: CashMovementsService,
    private readonly branchAccess: BranchAccessService,
  ) {}

  private access(u: SessionUser, branchId: string) {
    return this.branchAccess.assertAccess(u.restaurantId, branchId);
  }

  @Auth('accounting.manage')
  @Header('Cache-Control', 'no-store')
  @Get()
  async list(
    @CurrentUser() u: SessionUser,
    @Query('branchId') branchId: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    await this.access(u, branchId);
    return this.movements.list(branchId, from, to);
  }

  @Auth('accounting.manage')
  @AuditAction('cash.movement_recorded', 'CashMovement')
  @Post()
  @UsePipes(new ZodValidationPipe(cashMovementSchema))
  async create(
    @CurrentUser() u: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: CashMovementDto,
  ) {
    await this.access(u, branchId);
    return this.movements.create(branchId, u.id, body);
  }

  @Auth('accounting.manage')
  @AuditAction('cash.movement_voided', 'CashMovement')
  @Post(':id/void')
  async void(
    @CurrentUser() u: SessionUser,
    @Query('branchId') branchId: string,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cashMovementVoidSchema))
    body: CashMovementVoidDto,
  ) {
    await this.access(u, branchId);
    return this.movements.void(branchId, id, u.id, body.reason);
  }
}
