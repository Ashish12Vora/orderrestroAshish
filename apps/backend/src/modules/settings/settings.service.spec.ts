import { NotFoundException } from '@nestjs/common';
import { SettingsService } from './settings.service';

/**
 * BSI-BUGHUNT-2026-12-19 (Medium): get() must not SELECT * the whole
 * Restaurant/Branch rows. It returns an allow-listed projection, so a future
 * sensitive column cannot silently appear in the settings.manage response.
 * kioskToken and printerHost stay readable on purpose: the settings UI needs
 * them (kiosk URL card, printer diagnostics) and this endpoint is
 * settings.manage-only.
 */

type SelectArgs = { where: unknown; select?: Record<string, boolean> };

const branchAllowList = [
  'id',
  'name',
  'address',
  'phone',
  'gstNumber',
  'country',
  'taxRegime',
  'taxMode',
  'taxLabel',
  'taxId',
  'autoConfirmOrders',
  'autoConfirmReservations',
  'kioskToken',
  'kioskDineInEnabled',
  'kioskTakeawayEnabled',
  'printerPaperWidthMm',
  'printerCodepage',
  'printerColumns',
  'printerConnection',
  'printerHost',
  'printerPort',
];

const restaurantAllowList = [
  'id',
  'name',
  'legalName',
  'logoUrl',
  'currency',
  'timezone',
  'fiscalYearStartMonth',
  'upiVpa',
  'upiPayeeName',
  'loyaltyPointValue',
  'loyaltyEarnPerCurrency',
  'referralEnabled',
  'referralSharerPoints',
  'referralReferredPoints',
  'referralMinPurchase',
  'onlineMinOrderAmount',
  'onlinePriceAdjustKind',
  'onlinePriceAdjustValue',
  'maxManualDiscountPercent',
  'requireDiscountReason',
  'giftCardMaxValue',
];

const captured: { restaurant: SelectArgs; branch: SelectArgs } = {
  restaurant: { where: null },
  branch: { where: null },
};

const makePrisma = (branchRow: unknown) => {
  return {
    restaurant: {
      findUnique: (args: unknown) => {
        captured.restaurant = args as SelectArgs;
        return Promise.resolve({ id: 'r1' });
      },
    },
    branch: {
      findFirst: (args: unknown) => {
        captured.branch = args as SelectArgs;
        return Promise.resolve(branchRow);
      },
    },
  };
};

const svc = new SettingsService(
  makePrisma({ id: 'b1' }) as never,
  undefined as never,
);

describe('settings.get() projection (BSI-BUGHUNT-2026-12-19 Medium)', () => {
  it('queries with an explicit select', async () => {
    await svc.get('r1', 'b1');
    expect(captured.restaurant.select).toBeDefined();
    expect(captured.branch.select).toBeDefined();
  });

  it('allow-lists exactly the fields the settings UI consumes', async () => {
    await svc.get('r1', 'b1');
    expect(Object.keys(captured.restaurant.select ?? {}).sort()).toEqual(
      [...restaurantAllowList].sort(),
    );
    expect(Object.keys(captured.branch.select ?? {}).sort()).toEqual(
      [...branchAllowList].sort(),
    );
  });

  it('still 404s when the branch is missing', async () => {
    const s = new SettingsService(
      makePrisma(null) as never,
      undefined as never,
    );
    await expect(s.get('r1', 'b1')).rejects.toThrow(NotFoundException);
  });
});
