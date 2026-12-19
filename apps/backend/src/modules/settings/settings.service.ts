import { randomBytes } from 'crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  TAX_REGIME_PRESETS,
  type BranchSettingsDto,
  type RestaurantSettingsDto,
} from '@estiasipos-restaurant/types';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // Read-only slice for every signed-in role (shell branding, checkout UPI QR,
  // tax label, discount rules). Deliberately an allow-list: no kiosk token,
  // printer connection, integration or sync settings.
  async getDisplay(restaurantId: string, branchId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        legalName: true,
        logoUrl: true,
        currency: true,
        timezone: true,
        upiVpa: true,
        upiPayeeName: true,
        loyaltyPointValue: true,
        loyaltyEarnPerCurrency: true,
        maxManualDiscountPercent: true,
        requireDiscountReason: true,
        giftCardMaxValue: true,
      },
    });
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      select: {
        id: true,
        name: true,
        address: true,
        phone: true,
        gstNumber: true,
        country: true,
        taxRegime: true,
        taxMode: true,
        taxLabel: true,
        taxId: true,
      },
    });
    if (!restaurant || !branch) {
      throw new NotFoundException('Restaurant or branch not found');
    }
    return { restaurant, branch };
  }

  async get(restaurantId: string, branchId: string) {
    // BSI-BUGHUNT-2026-12-19 (Medium): allow-listed projection instead of
    // SELECT * so future sensitive columns cannot silently appear under
    // settings.manage. kioskToken/printerHost stay on purpose — the settings
    // UI needs them (kiosk URL card, printer diagnostics).
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        legalName: true,
        logoUrl: true,
        currency: true,
        timezone: true,
        fiscalYearStartMonth: true,
        upiVpa: true,
        upiPayeeName: true,
        loyaltyPointValue: true,
        loyaltyEarnPerCurrency: true,
        referralEnabled: true,
        referralSharerPoints: true,
        referralReferredPoints: true,
        referralMinPurchase: true,
        onlineMinOrderAmount: true,
        onlinePriceAdjustKind: true,
        onlinePriceAdjustValue: true,
        maxManualDiscountPercent: true,
        requireDiscountReason: true,
        giftCardMaxValue: true,
      },
    });
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      select: {
        id: true,
        name: true,
        address: true,
        phone: true,
        gstNumber: true,
        country: true,
        taxRegime: true,
        taxMode: true,
        taxLabel: true,
        taxId: true,
        autoConfirmOrders: true,
        autoConfirmReservations: true,
        kioskToken: true,
        kioskDineInEnabled: true,
        kioskTakeawayEnabled: true,
        printerPaperWidthMm: true,
        printerCodepage: true,
        printerColumns: true,
        printerConnection: true,
        printerHost: true,
        printerPort: true,
      },
    });
    if (!restaurant || !branch) {
      throw new NotFoundException('Restaurant or branch not found');
    }
    return { restaurant, branch };
  }

  async updateRestaurant(
    restaurantId: string,
    userId: string,
    dto: RestaurantSettingsDto,
  ) {
    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: dto,
    });
    await this.audit.record({
      userId,
      action: 'settings.restaurant_updated',
      entity: 'Restaurant',
      entityId: restaurantId,
      metadata: { changes: dto },
    });
    return updated;
  }

  async updateBranch(branchId: string, userId: string, dto: BranchSettingsDto) {
    if (
      dto.kioskDineInEnabled !== undefined ||
      dto.kioskTakeawayEnabled !== undefined
    ) {
      const current = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { kioskDineInEnabled: true, kioskTakeawayEnabled: true },
      });
      const dineIn = dto.kioskDineInEnabled ?? current?.kioskDineInEnabled;
      const takeaway =
        dto.kioskTakeawayEnabled ?? current?.kioskTakeawayEnabled;
      if (!dineIn && !takeaway) {
        throw new BadRequestException(
          'The kiosk needs at least one of dine-in or takeaway',
        );
      }
    }
    if (dto.printerConnection === 'NETWORK' || dto.printerHost !== undefined) {
      const current = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { printerConnection: true, printerHost: true },
      });
      const connection = dto.printerConnection ?? current?.printerConnection;
      const host =
        dto.printerHost !== undefined ? dto.printerHost : current?.printerHost;
      if (connection === 'NETWORK' && !host) {
        throw new BadRequestException(
          'Enter the printer address (IP or host name) for network printing',
        );
      }
    }
    // Picking a new regime without also stating a mode gets that regime's
    // own default (INDIA_GST/EU_VAT/ES_IVA -> inclusive, US_SALES_TAX ->
    // exclusive) — a picker that silently kept the old mode across a
    // regime switch would quietly mis-price every item on that branch.
    const data =
      dto.taxRegime && dto.taxMode === undefined
        ? { ...dto, taxMode: TAX_REGIME_PRESETS[dto.taxRegime].defaultMode }
        : dto;
    // The issuer tax id is the chain root of every Veri*Factu invoice: it
    // lands on each record as issuerNif and feeds the hash chain. Changing
    // it with records on file would start a second chain at seq 1 while
    // refunds of old sales still hang off the old chain (both drawing from
    // one number counter — gaps in every chain). Freeze it once invoices
    // exist; AEAT registration changes are an operator process, not a
    // settings edit.
    if (dto.taxId) {
      const existing = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { taxId: true },
      });
      if (
        existing &&
        existing.taxId !== dto.taxId &&
        (await this.prisma.verifactuRecord.count({ where: { branchId } })) > 0
      ) {
        throw new BadRequestException(
          'This branch has VERI*FACTU invoices — the tax id cannot change afterwards. Contact support to migrate the fiscal chain.',
        );
      }
    }
    const updated = await this.prisma.branch.update({
      where: { id: branchId },
      data,
    });
    await this.audit.record({
      userId,
      action: 'settings.branch_updated',
      entity: 'Branch',
      entityId: branchId,
      metadata: { changes: dto },
    });
    return updated;
  }

  /**
   * Kiosk URL credential. 'enable' keeps an existing token (idempotent),
   * 'rotate' replaces it (the old URL stops working immediately — use when a
   * kiosk is lost or the link leaked), 'disable' removes it entirely.
   */
  async setKioskToken(
    branchId: string,
    userId: string,
    action: 'enable' | 'rotate' | 'disable',
  ) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { kioskToken: true },
    });
    if (!branch) throw new NotFoundException('Branch not found');
    const kioskToken =
      action === 'disable'
        ? null
        : action === 'enable' && branch.kioskToken
          ? branch.kioskToken
          : randomBytes(16).toString('hex');
    await this.prisma.branch.update({
      where: { id: branchId },
      data: { kioskToken },
    });
    await this.audit.record({
      userId,
      action: `settings.kiosk_${action}`,
      entity: 'Branch',
      entityId: branchId,
      // Never log the token itself.
      metadata: { enabled: kioskToken !== null },
    });
    return { kioskToken };
  }
}
