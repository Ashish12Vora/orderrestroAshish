/**
 * mydata.controller.ts — REST endpoints for myDATA (AADE) management (Greece)
 *
 * Endpoints:
 *   GET/PUT /v1/mydata/settings     — Web-UI-Einstellungen (CashBox-ID, Token verschlüsselt, URL)
 *   POST /v1/mydata/test            — Konnektivitätstest (Echo mit gespeicherten Zugangsdaten)
 *   GET  /v1/mydata/health            — CloudCashbox SaaS Echo-Check (ist die API erreichbar?)
 *   GET  /v1/mydata/stats             — Statistik (submitted/pending/failed/cancelled)
 *   POST /v1/mydata/cancel            — Beleg stornieren (CancelInvoice bei myDATA)
 *   GET  /v1/mydata/receipt/:orderId  — Belegdaten für Bon-Druck abrufen
 *
 * License: AGPL-3.0-only (same as EstiasiPOS)
 */

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import type { SessionUser } from '@estiasipos-restaurant/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MyDataService } from './mydata.service';
import { z } from 'zod';

// Order-IDs sind in Prisma cuid2 (z.B. "cmww261z1001lsx01gu8ebi0f"), nicht
// RFC-4122-UUIDs — z.string().uuid() verwarf deshalb JEDE echte Order mit 400.
// Fix 2026-11-25: UUID oder cuid2 akzeptieren.
const orderIdField = z
  .string()
  .refine(
    (v) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        v,
      ) || /^c[a-z0-9]{20,40}$/i.test(v),
    { message: 'orderId must be a UUID or cuid2' },
  );

const cancelSchema = z.object({
  orderId: orderIdField,
  reason: z.string().max(500).optional(),
});

const orderIdSchema = orderIdField;

const settingsSchema = z.object({
  enabled: z.boolean(),
  cashboxId: z.string().min(1).max(100),
  accessToken: z.string().min(1).max(500),
  providerUrl: z.string().max(500).nullable().optional(),
  queueId: z.string().max(100).nullable().optional(),
  vatNumber: z.string().max(50).nullable().optional(),
});

@ApiTags('mydata')
@Controller('v1/mydata')
export class MyDataController {
  constructor(
    private readonly service: MyDataService,
    private readonly branchAccess: BranchAccessService,
    private readonly prisma: PrismaService,
  ) {}

  @Auth('settings.manage')
  @Get('settings')
  @ApiOperation({
    summary:
      'myDATA-Einstellungen (CashBox-ID im Klartext, Token nur maskiert)',
  })
  async settings(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.service.getSettings(user.restaurantId, branchId);
  }

  @Auth('settings.manage')
  @Put('settings')
  @ApiOperation({
    summary:
      'myDATA-Einstellungen speichern (ein neuer AccessToken ersetzt den gespeicherten)',
  })
  async save(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    const parsed = settingsSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException(
        'Invalid myDATA settings: { enabled, cashboxId, accessToken, providerUrl?, queueId?, vatNumber? } required',
      );
    return this.service.saveSettings(
      user.restaurantId,
      user.id,
      branchId,
      parsed.data,
    );
  }

  @Auth('settings.manage')
  @Post('test')
  @ApiOperation({
    summary:
      'Konnektivitätstest gegen die fiskaltrust PosSystem API (Echo-Check mit den gespeicherten Zugangsdaten)',
  })
  async test(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.service.testConnection(user.restaurantId, branchId);
  }

  @Auth('settings.manage')
  @Get('health')
  @ApiOperation({
    summary: 'Prüft, ob die fiskaltrust CloudCashbox SaaS erreichbar ist',
  })
  async health() {
    const ok = await this.service.health();
    return {
      enabled: this.service.isEnabled,
      sandbox: this.service.isSandbox,
      cloudReachable: ok,
    };
  }

  @Auth('reports.access')
  @Get('stats')
  @ApiQuery({ name: 'branchId', required: false })
  @ApiOperation({
    summary: 'Statistik: übermittelte/ausstehende/fehlgeschlagene Belege',
  })
  async stats(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId?: string,
  ) {
    if (branchId) {
      await this.branchAccess.assertAccess(user.restaurantId, branchId);
    }
    return this.service.stats(user.restaurantId, branchId);
  }

  @Auth('settings.manage')
  @Post('cancel')
  @ApiOperation({ summary: 'Storniert einen Beleg bei myDATA (CancelInvoice)' })
  async cancel(@CurrentUser() user: SessionUser, @Body() body: unknown) {
    const parsed = cancelSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        'Invalid cancel request: { orderId: UUID, reason?: string } required',
      );
    }

    // Resolve the order's branchId before asserting access — the order
    // belongs to a branch, and we must check the user has access to THAT
    // branch, not treat the orderId as a branchId (which was the bug).
    // Scoped by restaurant in the query itself: a foreign tenant's order then
    // looks exactly like a missing one (no existence oracle via 403 vs 404).
    const order = await this.prisma.order.findFirst({
      where: {
        id: parsed.data.orderId,
        branch: { restaurantId: user.restaurantId },
      },
      select: { branchId: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    await this.branchAccess.assertAccess(user.restaurantId, order.branchId);

    await this.service.cancelReceipt(parsed.data.orderId, parsed.data.reason);
    return {
      success: true,
      message: 'Receipt cancellation submitted to myDATA',
    };
  }

  @Auth('reports.access')
  @Get('receipt/:orderId')
  @ApiOperation({
    summary: 'Belegdaten für Bon-Druck abrufen (MARK, QR-Code, UID)',
  })
  async receipt(
    @CurrentUser() user: SessionUser,
    @Param('orderId') orderId: string,
  ) {
    const parsedId = orderIdSchema.safeParse(orderId);
    if (!parsedId.success) {
      throw new BadRequestException('Invalid orderId — must be a UUID');
    }
    // Same fix: resolve branchId from the order, then assert access. Scoped by
    // restaurant so a foreign order answers like a missing one.
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, branch: { restaurantId: user.restaurantId } },
      select: { branchId: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    await this.branchAccess.assertAccess(user.restaurantId, order.branchId);

    const data = await this.service.getReceiptData(orderId);
    if (!data) {
      return { submitted: false };
    }
    return { submitted: true, ...data };
  }
}
