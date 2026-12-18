import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UsePipes,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  applyDepositSchema,
  createReservationSchema,
  recordDepositPaymentSchema,
  refundDepositSchema,
  setDepositSchema,
  updateReservationStatusSchema,
  type SessionUser,
} from '@nodedr-restaurant/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { ReservationsService } from './reservations.service';

@ApiTags('reservations')
@Controller('v1/reservations')
export class ReservationsController {
  constructor(
    private readonly reservationsService: ReservationsService,
    private readonly branchAccess: BranchAccessService,
  ) {}

  @Auth('reservations.manage')
  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Query('date') date?: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.reservationsService.list(branchId, date);
  }

  @Auth('reservations.manage')
  @Post()
  @UsePipes(new ZodValidationPipe(createReservationSchema))
  async create(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.reservationsService.create(branchId, body as never);
  }

  // --- Reservation deposits (#198): requested vs received vs refunded --
  // Recording/applying needs reservations.manage; giving money back needs
  // refunds.process, the same permission order refunds use.

  @Auth('reservations.manage')
  @Patch(':id/deposit')
  @UsePipes(new ZodValidationPipe(setDepositSchema))
  async setDeposit(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    const { amount } = body as { amount: number };
    return this.reservationsService.setDeposit(branchId, id, amount);
  }

  @Auth('reservations.manage')
  @Post(':id/deposit/payments')
  @UsePipes(new ZodValidationPipe(recordDepositPaymentSchema))
  async recordDepositPayment(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.reservationsService.recordDepositPayment(
      branchId,
      id,
      body as never,
      user.id,
    );
  }

  @Auth('refunds.process')
  @Post(':id/deposit/refunds')
  @UsePipes(new ZodValidationPipe(refundDepositSchema))
  async refundDeposit(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.reservationsService.refundDeposit(
      branchId,
      id,
      body as never,
      user.id,
    );
  }

  @Auth('reservations.manage')
  @Post(':id/deposit/apply')
  @UsePipes(new ZodValidationPipe(applyDepositSchema))
  async applyDeposit(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.reservationsService.applyDeposit(
      branchId,
      id,
      body as never,
      user.id,
    );
  }

  /**
   * Manually send reminders for one branch's reservations starting within
   * the next 24 hours. The 15-minute cron does the same sweep unscoped;
   * this exists so staff can force a sweep after e.g. a burst of bookings.
   * branchId is required (like every other route here) so the branch
   * access check always scopes the sweep to the caller's own branch.
   */
  @Auth('reservations.manage')
  @Post('reminders/send')
  async sendReminders(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.reservationsService.sendReminderReminders(branchId);
  }

  @Auth('reservations.manage')
  @Patch(':id/status')
  @UsePipes(new ZodValidationPipe(updateReservationStatusSchema))
  async updateStatus(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    const { status } = body as { status: never };
    return this.reservationsService.updateStatus(branchId, id, status);
  }
}
