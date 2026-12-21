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
  periodCloseSchema,
  periodReopenSchema,
  type PeriodCloseDto,
  type PeriodReopenDto,
  type SessionUser,
} from '@nodedr-restaurant/types';
import { AuditAction } from '../../audit/audit-action';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { PeriodClosingService } from './period-closing.service';

@ApiTags('accounting')
@Controller('v1/accounting/periods')
export class PeriodClosingController {
  constructor(
    private readonly periods: PeriodClosingService,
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
  ) {
    await this.access(u, branchId);
    return this.periods.list(branchId);
  }

  @Auth('accounting.manage')
  @Header('Cache-Control', 'no-store')
  @Get('preview')
  async preview(
    @CurrentUser() u: SessionUser,
    @Query('branchId') branchId: string,
    @Query('kind') kind: string,
    @Query('periodStart') periodStart: string,
  ) {
    await this.access(u, branchId);
    const parsed = periodCloseSchema.parse({ kind, periodStart });
    return this.periods.preview(branchId, parsed.kind, parsed.periodStart);
  }

  @Auth('accounting.close')
  @AuditAction('accounting.period_closed', 'PeriodClosing')
  @Post()
  @UsePipes(new ZodValidationPipe(periodCloseSchema))
  async close(
    @CurrentUser() u: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: PeriodCloseDto,
  ) {
    await this.access(u, branchId);
    return this.periods.close(branchId, u.id, body);
  }

  @Auth('accounting.close')
  @AuditAction('accounting.period_reopened', 'PeriodClosing')
  @Post(':id/reopen')
  async reopen(
    @CurrentUser() u: SessionUser,
    @Query('branchId') branchId: string,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(periodReopenSchema)) body: PeriodReopenDto,
  ) {
    await this.access(u, branchId);
    return this.periods.reopen(branchId, id, u.id, body.reason);
  }
}
