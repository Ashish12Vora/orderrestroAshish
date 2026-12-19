// Bill and settlement arithmetic, kept free of I/O so the exact figures a
// cashier sees, the printed bill and the checkout charge all come from one
// place and can be unit-tested. Prices here are tax-INCLUSIVE (see pricing.ts).
//
// Discount and tax: a discount is given on the tax-inclusive price, so it
// reduces the taxable value too. The tax breakup shown on the bill is scaled
// by (subtotal - discount) / subtotal, i.e. the discount is spread pro-rata
// over the lines. Loyalty points are a form of tender, not a price reduction,
// so redeeming them does not change the tax. Tips and delivery fees are
// outside the taxable subtotal.

import { BadRequestException } from '@nestjs/common';
import { computeOrderTotals, round2, type PricedLine } from './pricing';

export interface BillInput {
  lines: PricedLine[];
  /** Manual percentage discount entered by the cashier. */
  discountPercent?: number;
  /** Manual flat discount entered by the cashier. */
  discountFlat?: number;
  /** Coupon / happy-hour discount resolved by the server. */
  autoDiscount?: number;
  /** Currency value of the loyalty points the guest wants to redeem. */
  loyaltyDiscountRequested?: number;
  tip?: number;
  deliveryFee?: number;
}

export interface Bill {
  subtotal: number;
  /** Manual + coupon/promotion discount, never more than the subtotal. */
  discountAmount: number;
  /** discountAmount as a percentage of the subtotal (0 when there is none). */
  discountPercent: number;
  /** Tax breakup after the discount. */
  taxAmount: number;
  loyaltyDiscountAmount: number;
  tipAmount: number;
  deliveryFee: number;
  /** What the guest owes: subtotal - discounts - loyalty + tip + delivery. */
  totalDue: number;
}

export function computeBill(input: BillInput): Bill {
  const totals = computeOrderTotals(
    input.lines,
    input.discountPercent ?? 0,
    (input.discountFlat ?? 0) + (input.autoDiscount ?? 0),
  );
  const loyaltyDiscountAmount = round2(
    Math.min(
      Math.max(input.loyaltyDiscountRequested ?? 0, 0),
      totals.totalAmount,
    ),
  );
  const tipAmount = round2(input.tip ?? 0);
  const deliveryFee = round2(input.deliveryFee ?? 0);
  const taxAmount =
    totals.subtotal > 0
      ? round2(
          (totals.taxAmount * (totals.subtotal - totals.discountAmount)) /
            totals.subtotal,
        )
      : 0;
  return {
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    discountPercent: discountPercentOf(totals.subtotal, totals.discountAmount),
    taxAmount,
    loyaltyDiscountAmount,
    tipAmount,
    deliveryFee,
    totalDue: round2(
      totals.totalAmount - loyaltyDiscountAmount + tipAmount + deliveryFee,
    ),
  };
}

/** The percentage equivalent of a currency discount, to 2 decimals. */
export function discountPercentOf(
  subtotal: number,
  discountAmount: number,
): number {
  if (subtotal <= 0 || discountAmount <= 0) return 0;
  return round2((discountAmount / subtotal) * 100);
}

/** How the manual discount was entered, for the audit trail and the bill. */
export function manualDiscountEntry(
  percent: number,
  flat: number,
): { type: 'PERCENT' | 'FIXED'; value: number } | null {
  if (percent > 0) return { type: 'PERCENT', value: round2(percent) };
  if (flat > 0) return { type: 'FIXED', value: round2(flat) };
  return null;
}

export interface PaymentLineInput {
  method: string;
  /** Applied to the bill. */
  amount: number;
  /** Cash handed over, if more than `amount`. */
  tendered?: number;
  reference?: string;
  /** Greek interconnected-terminal data (provider signature + AADE txn id). */
  aadeSignatureData?: {
    aadeProviderSignature: string;
    aadeTransactionId: string;
  };
}

export interface SettledPayment {
  method: string;
  amount: number;
  tendered: number | null;
  changeGiven: number | null;
  reference?: string;
  /** Greek interconnected-terminal data (provider signature + AADE txn id). */
  aadeSignatureData?: {
    aadeProviderSignature: string;
    aadeTransactionId: string;
  };
}

export interface Settlement {
  payments: SettledPayment[];
  /** Applied by these payments, including any gift card. */
  paidNow: number;
  /** Still owed after these payments. */
  balanceAfter: number;
  /** Change to hand back across the cash lines. */
  changeDue: number;
  fullyPaid: boolean;
}

/**
 * Validates and normalises a set of payments against what is still owed.
 *
 * `amount` on a stored payment is what was applied to the bill, so revenue and
 * the till stay right. Handing over more cash than due is recorded as
 * `tendered` with the difference as `changeGiven`. For older clients that
 * simply send an `amount` above the balance, the excess is treated as change
 * on the cash lines (last first); an excess no cash line can absorb is an
 * error, never a silent overpayment.
 */
export function settlePayments(args: {
  balance: number;
  payments: PaymentLineInput[];
  /** Already applied from a gift card in this same settlement. */
  giftCardApplied?: number;
  allowPartial?: boolean;
}): Settlement {
  const balance = round2(args.balance);
  const giftCardApplied = round2(args.giftCardApplied ?? 0);

  const lines: SettledPayment[] = args.payments.map((p) => {
    const amount = round2(p.amount);
    if (!(amount > 0)) {
      throw new BadRequestException('Each payment must be more than zero');
    }
    if (p.tendered !== undefined) {
      if (p.method !== 'CASH') {
        throw new BadRequestException(
          'Only a cash payment can have an amount received',
        );
      }
      const tendered = round2(p.tendered);
      if (tendered < amount) {
        throw new BadRequestException(
          'The amount received cannot be less than the payment',
        );
      }
      return {
        method: p.method,
        amount,
        tendered,
        changeGiven: round2(tendered - amount),
        reference: p.reference,
        aadeSignatureData: p.aadeSignatureData,
      };
    }
    return {
      method: p.method,
      amount,
      tendered: null,
      changeGiven: null,
      reference: p.reference,
      aadeSignatureData: p.aadeSignatureData,
    };
  });

  let excess = round2(
    lines.reduce((sum, l) => sum + l.amount, 0) + giftCardApplied - balance,
  );
  if (excess > 0) {
    for (let i = lines.length - 1; i >= 0 && excess > 0; i--) {
      const line = lines[i];
      if (line.method !== 'CASH') continue;
      const take = Math.min(excess, line.amount);
      const handedOver = line.tendered ?? line.amount;
      line.amount = round2(line.amount - take);
      line.tendered = handedOver;
      line.changeGiven = round2(handedOver - line.amount);
      excess = round2(excess - take);
    }
    if (excess > 0) {
      throw new BadRequestException(
        `Payments exceed the amount due (${balance}) - only cash can be over-tendered`,
      );
    }
  }

  // A cash line the excess absorbed down to 0 still carries real till data
  // (tendered / changeGiven): dropping it from the result loses the change
  // handed back and the drawer never balances. Keep it when it holds change.
  const kept = lines.filter((l) => l.amount > 0 || (l.changeGiven ?? 0) > 0);
  const paidNow = round2(
    kept.reduce((sum, l) => sum + l.amount, 0) + giftCardApplied,
  );
  const balanceAfter = round2(balance - paidNow);
  const fullyPaid = balanceAfter <= 0;

  if (!fullyPaid && !args.allowPartial) {
    throw new BadRequestException(
      `Payments (${paidNow}) do not cover the total due (${balance})`,
    );
  }
  if (!fullyPaid && paidNow <= 0) {
    throw new BadRequestException('Enter a payment to record');
  }

  return {
    payments: kept,
    paidNow,
    balanceAfter: Math.max(balanceAfter, 0),
    changeDue: round2(kept.reduce((sum, l) => sum + (l.changeGiven ?? 0), 0)),
    fullyPaid,
  };
}

/**
 * The POS tells the server which amount it showed the cashier as "the amount
 * to pay". The recorded payments must add up to exactly that, otherwise the
 * screen promised one sum and the till booked another — the way a
 * "Complete payment · €21.39" button silently booked €10.69 as a part payment.
 *
 * Deliberately compares the money being taken, not the bill balance: that is
 * independent of discounts, gift cards, split groups and prior part payments,
 * all of which legitimately make balance and payment differ.
 */
export function assertEnteredAmountMatches(
  amountShown: number | undefined,
  payments: PaymentLineInput[],
): void {
  if (amountShown === undefined) return;
  const entered = round2(
    payments.reduce((sum, p) => sum + Number(p.amount), 0),
  );
  const shown = round2(amountShown);
  if (Math.abs(shown - entered) >= 0.01) {
    throw new BadRequestException(
      `The amount on screen (${shown.toFixed(2)}) does not match the payment being recorded (${entered.toFixed(2)}). ` +
        'If this really is a part payment, type the amount explicitly before completing.',
    );
  }
}

/**
 * Discount guardrails for a manual (cashier-entered) discount.
 *
 * The cap is a share of the bill subtotal, so a flat amount is compared by its
 * percentage equivalent. Coupons and happy hour are rule-driven, not typed in,
 * and are not subject to the cap. Throws when the discount is over the cap for
 * someone without the override, or when a reason is required but missing.
 */
export function assertManualDiscountAllowed(args: {
  subtotal: number;
  discountPercent?: number;
  discountFlat?: number;
  /** Restaurant cap in percent; 100 means no cap. */
  maxPercent: number;
  requireReason: boolean;
  reason?: string;
  /** discounts.unlimited, or an owner/administrator. */
  mayExceedCap: boolean;
}): void {
  const entry = manualDiscountEntry(
    args.discountPercent ?? 0,
    args.discountFlat ?? 0,
  );
  if (!entry) return;
  // Both fields are independent optional inputs: percent=5 + flat=1000 on a
  // 500 subtotal would pass a percent-only cap check at 5% and then clamp the
  // bill to 0.00 (computeOrderTotals adds the two). Measure the COMBINED
  // effective percentage of the subtotal instead.
  const percent = discountPercentOf(
    args.subtotal,
    round2(
      round2((args.subtotal * (args.discountPercent ?? 0)) / 100) +
        (args.discountFlat ?? 0),
    ),
  );
  if (!args.mayExceedCap && percent > args.maxPercent) {
    throw new BadRequestException(
      `Discounts above ${args.maxPercent}% need a manager - this one is ${percent}%`,
    );
  }
  if (args.requireReason && !args.reason?.trim()) {
    throw new BadRequestException('Enter a reason for the discount');
  }
}

// ---------------------------------------------------------------------------
// Bill split
// ---------------------------------------------------------------------------

/** One guest's group of order lines, as stored. */
export interface SplitGroupInput {
  id: string;
  label: string;
  /** Sum of the group's lines (tax-inclusive), computed by the caller. */
  lineSum: number;
}

export interface SplitGroupShare {
  id: string;
  label: string;
  /** Sum of this group's lines. */
  groupTotal: number;
  /** This group's share of the discounts on the whole bill. */
  shareOfDiscounts: number;
  /** This group's share of the tip. */
  shareOfTip: number;
  /** What the group still owes: its pro-rata slice of totalDue minus what it has paid. */
  balance: number;
}

/**
 * Splits a bill's figures over its groups.
 *
 * Every figure with an order-wide scope — the discount, the tip and the total
 * due — is spread pro-rata over the groups by their share of the *subtotal*,
 * exactly the way the tax breakup on the printed bill is spread (see the note
 * at the top of this file). That keeps the per-group slices adding up to the
 * whole bill: no cent is invented and none disappears.
 *
 * Rounding: each slice is rounded to 2 decimals, then any leftover cents
 * (rounding never distributes a total exactly) are added to the LAST group, so
 * the sum of the shares equals the bill total to the cent. `amountPaidByGroup`
 * is what has actually been recorded against each group; the balance subtracts
 * it, and is never negative (an over-payment on one group cannot make it owe
 * less than zero).
 */
export function splitBillShares(args: {
  groups: SplitGroupInput[];
  subtotal: number;
  discountAmount: number;
  tipAmount: number;
  totalDue: number;
  /** Already recorded payments, keyed by split group id. */
  amountPaidByGroup?: Record<string, number>;
}): SplitGroupShare[] {
  const subtotal = round2(args.subtotal);
  if (args.groups.length === 0) return [];

  // A group's slice of the bill is its share of the subtotal. When the
  // subtotal is zero (a free bill) there is nothing to split by, so every
  // amount is also zero.
  const shareOf = (value: number, lineSum: number) =>
    subtotal > 0 ? round2((value * lineSum) / subtotal) : 0;

  const paidByGroup = args.amountPaidByGroup ?? {};
  const result: SplitGroupShare[] = args.groups.map((g) => {
    const groupTotal = round2(g.lineSum);
    const balance = round2(
      groupTotal === 0 ? 0 : shareOf(args.totalDue, groupTotal),
    );
    const paid = round2(paidByGroup[g.id] ?? 0);
    return {
      id: g.id,
      label: g.label,
      groupTotal,
      shareOfDiscounts: shareOf(args.discountAmount, groupTotal),
      shareOfTip: shareOf(args.tipAmount, groupTotal),
      balance: round2(Math.max(balance - paid, 0)),
    };
  });

  // The shares of the total due must add up to the total due. Rounding each
  // one separately can leave the sum a few cents short (or over, though never
  // by more than the number of groups). Hand the difference to the last group
  // so the per-group balances reconcile with the order's own total to the
  // cent, which is what the checkout's final-group trigger compares against.
  if (subtotal > 0 && result.length > 0) {
    const totalExpected = round2(args.totalDue);
    const distributed = round2(
      result.reduce(
        (sum, r) =>
          sum +
          (r.groupTotal > 0
            ? round2((totalExpected * r.groupTotal) / subtotal)
            : 0),
        0,
      ),
    );
    const diff = round2(totalExpected - distributed);
    if (diff !== 0) {
      const last = result[result.length - 1];
      const paid = round2(paidByGroup[last.id] ?? 0);
      const rawBalance = round2(
        (last.groupTotal > 0
          ? round2((totalExpected * last.groupTotal) / subtotal)
          : 0) +
          diff -
          paid,
      );
      last.balance = round2(Math.max(rawBalance, 0));
    }
  }

  return result;
}

/**
 * Whether the split bill as a whole is settled: there is at least one group,
 * every group owes nothing (its share minus its own payments), AND no line is
 * left unassigned. An unassigned line is part of the order total but belongs
 * to no group's balance, so a split cannot be "complete" while one is loose —
 * it would close the order having charged less than the bill.
 */
export function isSplitBillSettled(args: {
  shares: SplitGroupShare[];
  unassignedItemCount: number;
}): boolean {
  if (args.shares.length === 0) return false;
  if (args.unassignedItemCount > 0) return false;
  return args.shares.every((s) => round2(s.balance) <= 0);
}

/**
 * The equal "Split between N guests" helper (no saved groups): what THIS
 * guest's card charge should take. It is the bill's remaining balance divided
 * by how many of the N guests are still to pay, so money already collected as
 * part-payments (or earlier equal shares) is respected and the LAST guest's
 * charge always takes exactly what is left — rounding drift and earlier
 * shortfalls land on the final share instead of being lost or re-charged.
 * The result is capped at the bill's remaining balance so an intent can never
 * exceed what the order as a whole still owes.
 */
export function equalShareCharge(args: {
  /** The order's remaining unpaid balance, from the server-side bill. */
  balanceDue: number;
  /** Guests the bill is being split between (>= 1). */
  shareCount: number;
  /** Equal-share payments already recorded against this bill. */
  sharesAlreadyRecorded?: number;
}): number {
  const balanceDue = round2(Math.max(args.balanceDue, 0));
  const shareCount = Math.floor(args.shareCount);
  if (!(shareCount > 0)) return balanceDue;
  const recorded = Math.max(Math.floor(args.sharesAlreadyRecorded ?? 0), 0);
  const outstandingShares = Math.max(shareCount - recorded, 1);
  return Math.min(round2(balanceDue / outstandingShares), balanceDue);
}
