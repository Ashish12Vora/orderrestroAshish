import { BadRequestException } from '@nestjs/common';
import { round2 } from './pricing';
import { priceLine } from './pricing';
import {
  assertEnteredAmountMatches,
  assertManualDiscountAllowed,
  computeBill,
  discountPercentOf,
  equalShareCharge,
  isSplitBillSettled,
  manualDiscountEntry,
  settlePayments,
  splitBillShares,
} from './settlement';

const line = (price: number, qty = 1, tax = 0) =>
  priceLine({ quantity: qty, unitPriceInclusive: price, taxRatePercent: tax });

// Local 2-decimal rounding for the spec's own assertions, so a sum compared
// against an exact total is not thrown off by binary float noise (0.1 + 0.2).
const round2Test = (n: number) => Math.round(n * 100) / 100;

describe('computeBill', () => {
  it('has no discount, tax-inclusive total equals subtotal', () => {
    const b = computeBill({ lines: [line(118, 1, 18)] });
    expect(b).toMatchObject({
      subtotal: 118,
      discountAmount: 0,
      discountPercent: 0,
      taxAmount: 18,
      totalDue: 118,
    });
  });

  it('shows a percentage discount as both percent and amount', () => {
    const b = computeBill({ lines: [line(200, 1, 0)], discountPercent: 10 });
    expect(b.discountAmount).toBe(20);
    expect(b.discountPercent).toBe(10);
    expect(b.totalDue).toBe(180);
  });

  it('shows a flat discount with its percentage equivalent', () => {
    const b = computeBill({ lines: [line(300, 1, 0)], discountFlat: 45 });
    expect(b.discountAmount).toBe(45);
    expect(b.discountPercent).toBe(15);
    expect(b.totalDue).toBe(255);
  });

  it('adds a coupon on top of the manual discount without applying it twice', () => {
    const b = computeBill({
      lines: [line(1000, 1, 0)],
      discountPercent: 10,
      autoDiscount: 50,
    });
    expect(b.discountAmount).toBe(150);
    expect(b.discountPercent).toBe(15);
    expect(b.totalDue).toBe(850);
  });

  it('never discounts below zero', () => {
    const b = computeBill({ lines: [line(100)], discountFlat: 500 });
    expect(b.discountAmount).toBe(100);
    expect(b.discountPercent).toBe(100);
    expect(b.totalDue).toBe(0);
  });

  it('reduces the tax breakup pro-rata with the discount', () => {
    // 118 incl. 18% -> 18 tax; 50% off leaves 59 incl. 9 tax.
    const b = computeBill({ lines: [line(118, 1, 18)], discountPercent: 50 });
    expect(b.taxAmount).toBe(9);
    expect(b.totalDue).toBe(59);
  });

  it('adds tip and delivery fee outside the taxable subtotal', () => {
    const b = computeBill({
      lines: [line(118, 1, 18)],
      discountPercent: 10,
      tip: 12.5,
      deliveryFee: 30,
    });
    expect(b.discountAmount).toBe(11.8);
    expect(b.taxAmount).toBe(16.2);
    expect(b.totalDue).toBe(148.7); // 118 - 11.8 + 12.5 + 30
  });

  it('caps loyalty redemption at the discounted total and leaves tax alone', () => {
    const b = computeBill({
      lines: [line(118, 1, 18)],
      loyaltyDiscountRequested: 500,
    });
    expect(b.loyaltyDiscountAmount).toBe(118);
    expect(b.taxAmount).toBe(18);
    expect(b.totalDue).toBe(0);
  });

  it('rounds to 2 decimals consistently', () => {
    const b = computeBill({ lines: [line(33.33, 3, 5)], discountPercent: 7.5 });
    expect(b.subtotal).toBe(99.99);
    expect(b.discountAmount).toBe(7.5);
    expect(b.totalDue).toBe(92.49);
  });

  it('handles an empty bill', () => {
    expect(computeBill({ lines: [] }).totalDue).toBe(0);
  });
});

describe('discount helpers', () => {
  it('computes the percentage equivalent', () => {
    expect(discountPercentOf(200, 20)).toBe(10);
    expect(discountPercentOf(0, 20)).toBe(0);
    expect(discountPercentOf(200, 0)).toBe(0);
  });
  it('remembers how the manual discount was entered', () => {
    expect(manualDiscountEntry(10, 0)).toEqual({ type: 'PERCENT', value: 10 });
    expect(manualDiscountEntry(0, 40)).toEqual({ type: 'FIXED', value: 40 });
    expect(manualDiscountEntry(0, 0)).toBeNull();
  });
});

describe('settlePayments', () => {
  it('settles an exact single payment', () => {
    const s = settlePayments({
      balance: 100,
      payments: [{ method: 'UPI', amount: 100 }],
    });
    expect(s).toMatchObject({
      fullyPaid: true,
      paidNow: 100,
      balanceAfter: 0,
      changeDue: 0,
    });
  });

  it('records cash handed over and the change given back', () => {
    const s = settlePayments({
      balance: 180,
      payments: [{ method: 'CASH', amount: 180, tendered: 200 }],
    });
    expect(s.payments[0]).toMatchObject({
      amount: 180,
      tendered: 200,
      changeGiven: 20,
    });
    expect(s.changeDue).toBe(20);
    expect(s.fullyPaid).toBe(true);
  });

  it('treats an over-sized cash amount from an older client as change', () => {
    const s = settlePayments({
      balance: 180,
      payments: [{ method: 'CASH', amount: 200 }],
    });
    expect(s.payments[0]).toMatchObject({
      amount: 180,
      tendered: 200,
      changeGiven: 20,
    });
    expect(s.paidNow).toBe(180);
  });

  it('supports several methods that add up to the balance', () => {
    const s = settlePayments({
      balance: 500,
      payments: [
        { method: 'CASH', amount: 200 },
        { method: 'CARD', amount: 300 },
      ],
    });
    expect(s.fullyPaid).toBe(true);
    expect(s.payments).toHaveLength(2);
  });

  it('takes change out of the cash line when a card line already covers part', () => {
    const s = settlePayments({
      balance: 500,
      payments: [
        { method: 'CARD', amount: 300 },
        { method: 'CASH', amount: 250, tendered: 250 },
      ],
    });
    expect(s.payments[1]).toMatchObject({
      amount: 200,
      tendered: 250,
      changeGiven: 50,
    });
  });

  it('keeps a cash line the excess absorbed to zero, with its change', () => {
    // Two cash lines: the later one is fully absorbed by the over-payment,
    // so its amount drops to 0 — but its changeGiven is real money that must
    // still reach changeDue and the stored payments (regression:
    // kept = amount > 0 dropped it, the change was never booked).
    const s = settlePayments({
      balance: 100,
      payments: [
        { method: 'CASH', amount: 100, tendered: 100 },
        { method: 'CASH', amount: 40, tendered: 40 },
      ],
    });
    expect(s.paidNow).toBe(100);
    expect(s.fullyPaid).toBe(true);
    const absorbed = s.payments.find((l) => l.amount === 0);
    expect(absorbed).toBeDefined();
    expect(absorbed!.changeGiven).toBe(40);
    expect(s.changeDue).toBe(40);
  });

  it('refuses an overpayment that cash cannot absorb', () => {
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CARD', amount: 150 }],
      }),
    ).toThrow(BadRequestException);
  });

  it('refuses a short payment unless partial is allowed', () => {
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CASH', amount: 40 }],
      }),
    ).toThrow(/do not cover/);
    const s = settlePayments({
      balance: 100,
      payments: [{ method: 'CASH', amount: 40 }],
      allowPartial: true,
    });
    expect(s).toMatchObject({
      fullyPaid: false,
      paidNow: 40,
      balanceAfter: 60,
    });
  });

  it('refuses a partial settlement with no payment in it', () => {
    expect(() =>
      settlePayments({ balance: 100, payments: [], allowPartial: true }),
    ).toThrow(/Enter a payment/);
  });

  it('counts a gift card toward the balance', () => {
    const s = settlePayments({
      balance: 100,
      giftCardApplied: 60,
      payments: [{ method: 'UPI', amount: 40 }],
    });
    expect(s).toMatchObject({ fullyPaid: true, paidNow: 100 });
  });

  it('allows a zero balance with no payments (fully covered by points)', () => {
    expect(settlePayments({ balance: 0, payments: [] }).fullyPaid).toBe(true);
  });

  it('rejects tendered on a non-cash payment or below the amount', () => {
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CARD', amount: 100, tendered: 120 }],
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CASH', amount: 100, tendered: 90 }],
      }),
    ).toThrow(BadRequestException);
  });

  it('survives binary-float cents', () => {
    const s = settlePayments({
      balance: 0.3,
      payments: [
        { method: 'CASH', amount: 0.1 },
        { method: 'UPI', amount: 0.2 },
      ],
    });
    expect(s.fullyPaid).toBe(true);
  });

  it('carries terminal signature data through unchanged', () => {
    const aade = {
      aadeProviderSignature: 'MEUCIDuAb04dX6PTi1eI1LY=',
      aadeTransactionId: '400012345678901',
    };
    const s = settlePayments({
      balance: 174,
      payments: [
        { method: 'CARD', amount: 124, aadeSignatureData: aade },
        { method: 'IRIS', amount: 50, aadeSignatureData: aade },
      ],
    });
    expect(s.payments[0].aadeSignatureData).toEqual(aade);
    expect(s.payments[1].aadeSignatureData).toEqual(aade);

    // A payment without terminal data keeps the field absent — the myDATA
    // submit must not attach an empty ftPayItemCaseData to it.
    const plain = settlePayments({
      balance: 10,
      payments: [{ method: 'CASH', amount: 10 }],
    });
    expect(plain.payments[0].aadeSignatureData).toBeUndefined();
  });
});

describe('billing scenarios from the field (350 / 300 / 400, 500 less 50)', () => {
  const bill350 = () => computeBill({ lines: [line(350)] }).totalDue;

  it('exact cash: paid, stored payment is the full 350', () => {
    const s = settlePayments({
      balance: bill350(),
      payments: [{ method: 'CASH', amount: 350 }],
    });
    expect(s.fullyPaid).toBe(true);
    expect(s.payments.map((p) => p.amount)).toEqual([350]);
    expect(s.balanceAfter).toBe(0);
  });

  it('short cash: records 300, never 350, leaves 50 due and is not paid', () => {
    const s = settlePayments({
      balance: bill350(),
      payments: [{ method: 'CASH', amount: 300 }],
      allowPartial: true,
    });
    expect(s.fullyPaid).toBe(false);
    expect(s.paidNow).toBe(300);
    expect(s.payments.map((p) => p.amount)).toEqual([300]);
    expect(s.balanceAfter).toBe(50);
  });

  it('short cash without the partial flag is refused, not silently marked paid', () => {
    expect(() =>
      settlePayments({
        balance: bill350(),
        payments: [{ method: 'CASH', amount: 300 }],
      }),
    ).toThrow(BadRequestException);
  });

  it('excess cash: stores 350 applied, 400 tendered, 50 change, nothing due', () => {
    const s = settlePayments({
      balance: bill350(),
      payments: [{ method: 'CASH', amount: 350, tendered: 400 }],
    });
    expect(s.payments[0]).toMatchObject({
      amount: 350,
      tendered: 400,
      changeGiven: 50,
    });
    expect(s.changeDue).toBe(50);
    expect(s.balanceAfter).toBe(0);
    expect(s.fullyPaid).toBe(true);
  });

  it('second part-payment settles only what is left', () => {
    const s = settlePayments({
      balance: 50,
      payments: [{ method: 'UPI', amount: 50 }],
    });
    expect(s.fullyPaid).toBe(true);
  });

  it('500 with a 50 cash discount is 450 payable', () => {
    const b = computeBill({ lines: [line(500)], discountFlat: 50 });
    expect(b.subtotal).toBe(500);
    expect(b.discountAmount).toBe(50);
    expect(b.totalDue).toBe(450);
  });
});

describe('assertManualDiscountAllowed', () => {
  const base = {
    subtotal: 500,
    maxPercent: 10,
    requireReason: false,
    mayExceedCap: false,
  };

  it('allows a discount at or under the cap', () => {
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountPercent: 10 }),
    ).not.toThrow();
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountFlat: 50 }),
    ).not.toThrow();
  });

  it('refuses a percentage over the cap', () => {
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountPercent: 11 }),
    ).toThrow(/above 10%/);
  });

  it('measures a flat discount by its percentage of the subtotal', () => {
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountFlat: 51 }),
    ).toThrow(BadRequestException);
  });

  it('measures percent and flat COMBINED, not the percent field alone', () => {
    // Regression: the cap only saw discountPercent, so percent=5 + flat=1000
    // on a 500 subtotal passed at 5% and computeOrderTotals clamped the bill
    // to 0.00. The combined effective discount here is 205%.
    expect(() =>
      assertManualDiscountAllowed({
        ...base,
        discountPercent: 5,
        discountFlat: 1000,
      }),
    ).toThrow(/above 10%/);
    // percent 5% (25) + flat 25 = 50 on 500 = exactly 10%: at the cap, allowed.
    expect(() =>
      assertManualDiscountAllowed({
        ...base,
        discountPercent: 5,
        discountFlat: 25,
      }),
    ).not.toThrow();
  });

  it('lets an owner / unlimited grant go past the cap', () => {
    expect(() =>
      assertManualDiscountAllowed({
        ...base,
        discountPercent: 100,
        mayExceedCap: true,
      }),
    ).not.toThrow();
  });

  it('default cap of 100 changes nothing', () => {
    expect(() =>
      assertManualDiscountAllowed({
        ...base,
        maxPercent: 100,
        discountPercent: 100,
      }),
    ).not.toThrow();
  });

  it('requires a reason only when configured and a discount is given', () => {
    const req = { ...base, maxPercent: 100, requireReason: true };
    expect(() =>
      assertManualDiscountAllowed({ ...req, discountPercent: 5 }),
    ).toThrow(/reason/);
    expect(() =>
      assertManualDiscountAllowed({ ...req, discountPercent: 5, reason: '  ' }),
    ).toThrow(/reason/);
    expect(() =>
      assertManualDiscountAllowed({
        ...req,
        discountPercent: 5,
        reason: 'Regular guest',
      }),
    ).not.toThrow();
    expect(() => assertManualDiscountAllowed({ ...req })).not.toThrow();
  });
});

describe('splitBillShares', () => {
  const groups = [
    { id: 'g1', label: 'Anna', lineSum: 60 },
    { id: 'g2', label: 'Ben', lineSum: 40 },
  ];

  it('splits the total due pro-rata over the groups without discount or tip', () => {
    const shares = splitBillShares({
      groups,
      subtotal: 100,
      discountAmount: 0,
      tipAmount: 0,
      totalDue: 100,
    });
    expect(shares.map((s) => [s.id, s.groupTotal, s.balance])).toEqual([
      ['g1', 60, 60],
      ['g2', 40, 40],
    ]);
  });

  it("spreads a discount and the tip by each group's share of the subtotal", () => {
    // 100 subtotal, 20 discount, 10 tip -> 90 due; 60%/40% share.
    const shares = splitBillShares({
      groups,
      subtotal: 100,
      discountAmount: 20,
      tipAmount: 10,
      totalDue: 90,
    });
    expect(shares[0]).toMatchObject({
      groupTotal: 60,
      shareOfDiscounts: 12,
      shareOfTip: 6,
      balance: 54,
    });
    expect(shares[1]).toMatchObject({
      groupTotal: 40,
      shareOfDiscounts: 8,
      shareOfTip: 4,
      balance: 36,
    });
    expect(shares[0].balance + shares[1].balance).toBe(90);
  });

  it('gives a rounding remainder to the last group so the shares sum to the total', () => {
    // Three groups of 10 over a 33.33 subtotal and a 33.33 total: each share
    // rounds to 11.11 and sums to 33.33, so use an amount whose thirds do not
    // come out even — a 10.00 total over three equal lines: 3.33 x 3 = 9.99,
    // leaving 0.01 that must land somewhere for the balances to add up.
    const three = [
      { id: 'a', label: 'A', lineSum: 100 },
      { id: 'b', label: 'B', lineSum: 100 },
      { id: 'c', label: 'C', lineSum: 100 },
    ];
    const shares = splitBillShares({
      groups: three,
      subtotal: 300,
      discountAmount: 0,
      tipAmount: 0,
      totalDue: 10,
    });
    const sum = round2Test(shares.reduce((t, s) => t + s.balance, 0));
    expect(sum).toBe(10);
    // 10/3 = 3.33; the last group absorbs the leftover cent.
    expect(shares.map((s) => s.balance)).toEqual([3.33, 3.33, 3.34]);
  });

  it('never drops or invents a cent when the division does not come out even', () => {
    // 7 split over three equal groups: 2.33 x 3 = 6.99.
    const three = [
      { id: 'a', label: 'A', lineSum: 1 },
      { id: 'b', label: 'B', lineSum: 1 },
      { id: 'c', label: 'C', lineSum: 1 },
    ];
    const shares = splitBillShares({
      groups: three,
      subtotal: 3,
      discountAmount: 0,
      tipAmount: 0,
      totalDue: 7,
    });
    expect(round2Test(shares.reduce((t, s) => t + s.balance, 0))).toBe(7);
  });

  it("subtracts each group's own payments from its balance only", () => {
    const shares = splitBillShares({
      groups,
      subtotal: 100,
      discountAmount: 0,
      tipAmount: 0,
      totalDue: 100,
      amountPaidByGroup: { g1: 25 },
    });
    expect(shares[0].balance).toBe(35); // 60 - 25
    expect(shares[1].balance).toBe(40); // untouched by g1's payment
  });

  it('does not let an over-payment leave a negative balance', () => {
    const shares = splitBillShares({
      groups,
      subtotal: 100,
      discountAmount: 0,
      tipAmount: 0,
      totalDue: 100,
      amountPaidByGroup: { g1: 80 },
    });
    expect(shares[0].balance).toBe(0);
  });

  it('returns nothing for no groups', () => {
    expect(
      splitBillShares({
        groups: [],
        subtotal: 100,
        discountAmount: 0,
        tipAmount: 0,
        totalDue: 100,
      }),
    ).toEqual([]);
  });
});

describe('isSplitBillSettled', () => {
  const paid = [
    {
      id: 'g1',
      label: 'A',
      groupTotal: 60,
      shareOfDiscounts: 0,
      shareOfTip: 0,
      balance: 0,
    },
    {
      id: 'g2',
      label: 'B',
      groupTotal: 40,
      shareOfDiscounts: 0,
      shareOfTip: 0,
      balance: 0,
    },
  ];

  it('is settled when every group owes nothing and no line is unassigned', () => {
    expect(isSplitBillSettled({ shares: paid, unassignedItemCount: 0 })).toBe(
      true,
    );
  });

  it('is not settled while one group still owes a cent', () => {
    const shares = [{ ...paid[0], balance: 0.01 }, paid[1]];
    expect(isSplitBillSettled({ shares, unassignedItemCount: 0 })).toBe(false);
  });

  it('is not settled while a line belongs to no group', () => {
    expect(isSplitBillSettled({ shares: paid, unassignedItemCount: 1 })).toBe(
      false,
    );
  });

  it('is not settled with no groups at all', () => {
    expect(isSplitBillSettled({ shares: [], unassignedItemCount: 0 })).toBe(
      false,
    );
  });
});

describe('assertEnteredAmountMatches (screen must equal the till)', () => {
  it('accepts a checkout with no stated amount (old clients)', () => {
    expect(() =>
      assertEnteredAmountMatches(undefined, [{ method: 'CASH', amount: 100 }]),
    ).not.toThrow();
  });

  it('accepts a payment that adds up to the amount shown', () => {
    expect(() =>
      assertEnteredAmountMatches(21.39, [
        { method: 'CASH', amount: 10 },
        { method: 'CARD', amount: 11.39 },
      ]),
    ).not.toThrow();
  });

  it('rejects the 21.39-shown / 10.69-booked case', () => {
    expect(() =>
      assertEnteredAmountMatches(21.39, [{ method: 'CARD', amount: 10.69 }]),
    ).toThrow(/does not match the payment being recorded/);
  });

  it('tolerates sub-cent float noise only', () => {
    expect(() =>
      assertEnteredAmountMatches(0.3, [{ method: 'CASH', amount: 0.1 }]),
    ).toThrow(BadRequestException);
    expect(() =>
      assertEnteredAmountMatches(0.3, [
        { method: 'CASH', amount: 0.1 },
        { method: 'CASH', amount: 0.2 },
      ]),
    ).not.toThrow();
  });
});

describe('equalShareCharge', () => {
  it('takes one of N shares of the full balance', () => {
    expect(equalShareCharge({ balanceDue: 31, shareCount: 2 })).toBe(15.5);
  });

  it('splits uneven amounts across first shares with rounding', () => {
    expect(round2(10.01 / 3)).toBe(3.34);
    expect(equalShareCharge({ balanceDue: 10.01, shareCount: 3 })).toBe(3.34);
  });

  it('gives the last share the whole remainder', () => {
    // Two shares already recorded: the last guest pays what is left, not a
    // fixed third (the caller passes the balance EXCLUDING what was paid).
    expect(
      equalShareCharge({
        balanceDue: 3.33,
        shareCount: 3,
        sharesAlreadyRecorded: 2,
      }),
    ).toBe(3.33);
  });

  it('never charges more than the remaining balance', () => {
    // Two guests already paid 9 of a 13 balance: the third share (13/3 = 4.33)
    // stays well under the 4 that is actually left, and any share could never
    // exceed the remaining balance either way.
    expect(
      equalShareCharge({
        balanceDue: 4,
        shareCount: 3,
        sharesAlreadyRecorded: 2,
      }),
    ).toBe(4);
  });

  it('falls back to the whole balance without a share count', () => {
    expect(equalShareCharge({ balanceDue: 12.34, shareCount: 0 })).toBe(12.34);
  });
});
