import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  CashClosingDto,
  CashMovementDto,
  ExpenseDto,
} from '@estiasipos-restaurant/types';
import { zonedRange } from '../../common/time';
import { BranchTimeService } from '../../common/services/branch-time.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MyDataService } from '../mydata/mydata.service';
import { MonthlyLockService, monthBounds } from './monthly-lock.service';
import { expectedCash, gstSummary, round2 } from './accounting.calc';

const dayStart = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dayAfter = (d: string) => new Date(dayStart(d).getTime() + 86_400_000);

@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly time: BranchTimeService,
    private readonly mydata: MyDataService,
    private readonly monthlyLock: MonthlyLockService,
  ) {}

  // --- Expenses ------------------------------------------------------------

  listExpenses(branchId: string, from: string, to: string) {
    return this.prisma.expense.findMany({
      where: { branchId, spentOn: { gte: dayStart(from), lte: dayStart(to) } },
      orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
  }

  async createExpense(branchId: string, userId: string, dto: ExpenseDto) {
    // A closed month is frozen: its snapshot promised the expense total, so a
    // later booking would silently diverge snapshot and books.
    await this.monthlyLock.assertDayOpen(branchId, dto.spentOn);
    if (dto.paidFromCash) {
      const closed = await this.prisma.cashClosing.findUnique({
        where: {
          branchId_businessDate: {
            branchId,
            businessDate: dayStart(dto.spentOn),
          },
        },
      });
      if (closed)
        throw new BadRequestException(
          'That day is already closed - the cash count includes its expenses',
        );
    }
    return this.prisma.expense.create({
      data: {
        branchId,
        createdById: userId,
        spentOn: dayStart(dto.spentOn),
        category: dto.category,
        amount: dto.amount,
        note: dto.note,
        paidFromCash: dto.paidFromCash,
      },
    });
  }

  async deleteExpense(branchId: string, id: string) {
    const expense = await this.prisma.expense.findFirst({
      where: { id, branchId },
    });
    if (!expense) throw new NotFoundException('Expense not found');
    // spentOn is stored as a UTC-midnight Date; the lock speaks YYYY-MM-DD.
    await this.monthlyLock.assertDayOpen(
      branchId,
      expense.spentOn.toISOString().slice(0, 10),
    );
    const closed = await this.prisma.cashClosing.findUnique({
      where: {
        branchId_businessDate: { branchId, businessDate: expense.spentOn },
      },
    });
    if (closed && expense.paidFromCash)
      throw new BadRequestException(
        'That day is already closed — the cash count includes this expense',
      );
    await this.prisma.expense.delete({ where: { id } });
    return { ok: true };
  }

  // --- Cash movements (no sale) --------------------------------------------

  /** Float top-ups, cash to safe/bank, owner withdrawals — all signed by direction. */
  listMovements(branchId: string, from: string, to: string) {
    return this.prisma.cashMovement.findMany({
      where: {
        branchId,
        occurredOn: { gte: dayStart(from), lte: dayStart(to) },
      },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
  }

  async createMovement(branchId: string, userId: string, dto: CashMovementDto) {
    // Same freeze as expenses: the monthly snapshot carries the signed
    // movement total of the month.
    await this.monthlyLock.assertDayOpen(branchId, dto.occurredOn);
    const occurredOn = dayStart(dto.occurredOn);
    const closed = await this.prisma.cashClosing.findUnique({
      where: {
        branchId_businessDate: { branchId, businessDate: occurredOn },
      },
    });
    if (closed)
      throw new BadRequestException(
        'That day is already closed — its cash count no longer accepts movements',
      );
    // A movement must not run through a day whose closing exists on either
    // side silently; the day-close balance only counts movements recorded
    // before the closing, so rejects happen at record time, not audit time.
    const data = {
      branchId,
      occurredOn,
      direction: dto.direction,
      amount: dto.amount,
      reason: dto.reason,
      note: dto.note,
      createdById: userId,
      clientRequestId: dto.clientRequestId,
    };
    if (dto.clientRequestId) {
      const existing = await this.prisma.cashMovement.findUnique({
        where: { clientRequestId: dto.clientRequestId },
      });
      if (existing) return existing;
    }
    // Writing the fiscal record in the same transaction as the movement gives
    // the same guarantee as a sale: money may not move without a fiscal record.
    // The receipt itself is queued (PENDING) and sent by the myDATA cron.
    const created = await this.prisma.$transaction(async (tx) => {
      const movement = await tx.cashMovement.create({ data });
      await this.mydata.recordCashMovement(
        tx,
        branchId,
        movement.id,
        dto.direction,
        dto.amount,
        dto.reason,
        movement.createdAt,
      );
      return movement;
    });
    return created;
  }

  /** Cash-movement total (signed) for a business date — feeds the day close. */
  async movementsTotal(branchId: string, date: string): Promise<number> {
    const rows = await this.prisma.cashMovement.findMany({
      where: { branchId, occurredOn: dayStart(date) },
      select: { direction: true, amount: true },
    });
    return round2(
      rows.reduce(
        (sum, m) =>
          sum + (m.direction === 'IN' ? Number(m.amount) : -Number(m.amount)),
        0,
      ),
    );
  }

  // --- Daily cash closing --------------------------------------------------

  /** What the till should hold for a day, before anyone counts it. */
  async closingPreview(branchId: string, date: string, openingFloat = 0) {
    const from = dayStart(date); // @db.Date column: a plain calendar date
    const range = zonedRange(date, date, await this.time.tzForBranch(branchId));
    const [sales, refunds, expenses, movementsTotal] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          method: 'CASH',
          createdAt: range,
          order: { branchId },
        },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: {
          method: 'CASH',
          createdAt: range,
          order: { branchId },
        },
        _sum: { amount: true },
      }),
      this.prisma.expense.aggregate({
        where: { branchId, spentOn: from, paidFromCash: true },
        _sum: { amount: true },
      }),
      this.movementsTotal(branchId, date),
    ]);
    const cashSales = Number(sales._sum.amount ?? 0);
    const cashRefunds = Number(refunds._sum.amount ?? 0);
    const cashExpenses = Number(expenses._sum.amount ?? 0);
    const cashMovements = movementsTotal;
    return {
      businessDate: date,
      openingFloat,
      cashSales: round2(cashSales - cashRefunds),
      cashExpenses: round2(cashExpenses),
      cashMovements,
      expectedCash: round2(
        expectedCash(openingFloat, cashSales, cashRefunds, cashExpenses) +
          cashMovements,
      ),
    };
  }

  async closeDay(branchId: string, userId: string, dto: CashClosingDto) {
    // BSI-BUGHUNT-2026-12-19 (Medium): a cash closing is a fiscal booking and
    // must honor the monthly lock like every other booking service call here.
    await this.monthlyLock.assertDayOpen(branchId, dto.businessDate);
    const existing = await this.prisma.cashClosing.findUnique({
      where: {
        branchId_businessDate: {
          branchId,
          businessDate: dayStart(dto.businessDate),
        },
      },
    });
    if (existing) throw new BadRequestException('This day is already closed');
    const p = await this.closingPreview(
      branchId,
      dto.businessDate,
      dto.openingFloat,
    );
    // The fiscal closing receipt is queued in the same transaction as the cash
    // count: fiskaltrust expects a daily closing from the POS, and a closed day
    // that never reached the queue is a compliance gap, not a reporting gap.
    return this.prisma.$transaction(async (tx) => {
      const closing = await tx.cashClosing.create({
        data: {
          branchId,
          businessDate: dayStart(dto.businessDate),
          openingFloat: dto.openingFloat,
          cashSales: p.cashSales,
          cashExpenses: p.cashExpenses,
          cashMovements: p.cashMovements,
          expectedCash: p.expectedCash,
          countedCash: dto.countedCash,
          variance: round2(dto.countedCash - p.expectedCash),
          note: dto.note,
          closedById: userId,
        },
      });
      await this.mydata.recordDailyClosing(
        tx,
        branchId,
        closing.id,
        dto.businessDate,
      );
      return closing;
    });
  }

  listClosings(branchId: string) {
    return this.prisma.cashClosing.findMany({
      where: { branchId },
      orderBy: { businessDate: 'desc' },
      take: 60,
    });
  }

  /**
   * The last 60 closed days with the state of their fiscal closing receipt,
   * so a FAILED closing is visible where the cash count is, not only in a log.
   */
  async listClosingsWithFiscal(branchId: string) {
    const closings = await this.listClosings(branchId);
    if (closings.length === 0) return [];
    const receipts = await this.prisma.myDataReceipt.findMany({
      where: {
        cashClosingId: { in: closings.map((c) => c.id) },
      },
      select: {
        cashClosingId: true,
        status: true,
        ftReceiptNumber: true,
        lastError: true,
      },
    });
    const byClosing = new Map(receipts.map((r) => [r.cashClosingId, r]));
    return closings.map((c) => {
      const r = byClosing.get(c.id);
      return {
        ...c,
        fiscal: r
          ? {
              status: r.status,
              receiptNumber: r.ftReceiptNumber,
              error: r.lastError,
            }
          : null,
      };
    });
  }

  // --- Monthly closing -----------------------------------------------------

  /**
   * Closes a calendar month: writes the frozen snapshot and locks the month.
   * Afterwards expenses, cash movements and refunds booked into the month are
   * refused (MonthlyLockService guards) and the snapshot keeps the month's
   * figures identical even when rows underneath are corrected later.
   *
   * fiskaltrust order: every day of the month must first have its (submitted)
   * daily closing receipt. The check runs only while the fiscal integration is
   * enabled — without it there are no closing receipts to wait for.
   */
  async closeMonth(
    branchId: string,
    userId: string,
    month: string,
    note?: string,
  ) {
    const { from, to } = monthBounds(month);
    const existing = await this.prisma.monthlyClosing.findUnique({
      where: { branchId_month: { branchId, month } },
    });
    if (existing) throw new BadRequestException('This month is already closed');

    if (this.mydata.isEnabled) {
      const closings = await this.prisma.myDataReceipt.findMany({
        where: {
          branchId,
          documentType: 'CLOSING',
          closingDate: { gte: dayStart(from), lte: dayStart(to) },
        },
        select: { closingDate: true, status: true },
      });
      // Days with an out-of-order closing block the month. A day with neither
      // closing nor fiscal activity does not: the queue was silent, there is
      // nothing a daily closing would conclude (and the auto backstop only
      // queues closings for days with activity).
      const byDate = new Map(
        closings.map((r) => [
          (r.closingDate ?? new Date(0)).toISOString().slice(0, 10),
          r.status,
        ]),
      );
      const openDays: string[] = [];
      for (const [date, status] of byDate) {
        if (status !== 'SUBMITTED') openDays.push(`${date} (${status})`);
      }
      if (openDays.length > 0) {
        throw new BadRequestException(
          `Cannot close ${month}: the daily fiscal closing is not submitted for ` +
            `${openDays.length} day(s): ${openDays.slice(0, 10).join(', ')}` +
            (openDays.length > 10 ? ' …' : ''),
        );
      }
    }

    // Same aggregation the P&L report uses — the snapshot must equal what the
    // operator saw when they decided to close.
    const p = await this.profitAndLoss(branchId, from, to);
    const cash = await this.prisma.cashClosing.aggregate({
      where: {
        branchId,
        businessDate: { gte: dayStart(from), lte: dayStart(to) },
      },
      _sum: { cashSales: true, cashMovements: true, cashExpenses: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const closing = await tx.monthlyClosing.create({
        data: {
          branchId,
          month,
          snapshotOrders: p.orders,
          snapshotGross: p.grossCollected,
          snapshotTax: p.taxCollected,
          snapshotRefunds: p.refunds,
          snapshotNetSales: p.netSales,
          snapshotExpenses: p.totalExpenses,
          snapshotPayroll: p.payrollCost,
          snapshotNetProfit: p.netProfit,
          snapshotExpenseLines: JSON.stringify(p.expenses),
          snapshotCashSales: round2(Number(cash._sum.cashSales ?? 0)),
          snapshotCashMovements: round2(Number(cash._sum.cashMovements ?? 0)),
          closedById: userId,
          note,
        },
      });
      await this.mydata.recordMonthlyClosing(tx, branchId, month);
      return closing;
    });
  }

  listMonthlyClosings(branchId: string) {
    return this.prisma.monthlyClosing.findMany({
      where: { branchId },
      orderBy: { month: 'desc' },
      take: 24,
    });
  }

  /**
   * The frozen month, re-rendered the way the P&L tab shows it: category
   * lines come from the stored snapshot, so the tab never mixes frozen and
   * live numbers.
   */
  async monthlySnapshot(branchId: string, month: string) {
    const row = await this.prisma.monthlyClosing.findUnique({
      where: { branchId_month: { branchId, month } },
    });
    if (!row) return null;
    return {
      month: row.month,
      closedAt: row.closedAt,
      note: row.note,
      orders: row.snapshotOrders,
      grossCollected: Number(row.snapshotGross),
      taxCollected: Number(row.snapshotTax),
      refunds: Number(row.snapshotRefunds),
      netSales: Number(row.snapshotNetSales),
      expenses: JSON.parse(row.snapshotExpenseLines) as {
        category: string;
        amount: number;
      }[],
      totalExpenses: Number(row.snapshotExpenses),
      payrollCost: Number(row.snapshotPayroll),
      netProfit: Number(row.snapshotNetProfit),
      cashSales: Number(row.snapshotCashSales),
      cashMovements: Number(row.snapshotCashMovements),
    };
  }

  // --- Yearly closing ------------------------------------------------------

  /**
   * First and last local calendar day (YYYY-MM-DD) of the fiscal year that
   * starts in month `startMonth` (1-12) and is identified by the calendar year
   * of its start. fiscalYearStartMonth=1 (default) keeps the plain calendar
   * year; =4 closes April-to-March like the Indian company year.
   */
  fiscalYearBounds(
    year: string,
    startMonth: number,
  ): { from: string; to: string } {
    if (!/^\d{4}$/.test(year))
      throw new BadRequestException('Year must look like 2026');
    if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12)
      throw new BadRequestException('fiscalYearStartMonth must be 1-12');
    const y = Number(year);
    const e = new Date(Date.UTC(y, startMonth - 1, 1)); // first day of window
    if (startMonth === 1) return { from: `${y}-01-01`, to: `${y}-12-31` };
    const ey = new Date(Date.UTC(y + 1, startMonth - 1, 0)); // day before start next year
    const f2 = (d: Date) => d.toISOString().slice(0, 10);
    return { from: f2(e), to: f2(ey) };
  }

  /**
   * Closes a fiscal year: the frozen snapshot plus the year lock. Before
   * closing, every month of the fiscal window must already be closed —
   * fiskaltrust's day → month → year order — so the snapshot is provably the
   * sum of frozen months, not a moving target. A month counts as closed when
   * the MonthlyClosing row exists for the branch, regardless of the calendar
   * year the month label carries (a fiscal year spans two calendar years).
   */
  async closeYear(
    branchId: string,
    userId: string,
    year: string,
    note?: string,
  ) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { restaurant: { select: { fiscalYearStartMonth: true } } },
    });
    const startMonth = branch?.restaurant?.fiscalYearStartMonth ?? 1;
    const { from, to } = this.fiscalYearBounds(year, startMonth);

    const existing = await this.prisma.yearlyClosing.findUnique({
      where: { branchId_year: { branchId, year } },
    });
    if (existing) throw new BadRequestException('This year is already closed');

    // Every calendar month touched by the fiscal window must be closed. The
    // year label of the lock row is just "YYYY-MM", so enumerate months by
    // their own label.
    const months: string[] = [];
    for (
      let d = new Date(`${from}T00:00:00.000Z`);
      d <= new Date(`${to}T00:00:00.000Z`);
      d.setUTCMonth(d.getUTCMonth() + 1)
    ) {
      months.push(d.toISOString().slice(0, 7));
    }
    const closed = await this.prisma.monthlyClosing.findMany({
      where: { branchId, month: { in: months } },
      select: { month: true },
    });
    const closedSet = new Set(closed.map((c) => c.month));
    const open = months.filter((m) => !closedSet.has(m));
    if (open.length > 0) {
      throw new BadRequestException(
        `Cannot close ${year}: the following months are not closed yet: ` +
          `${open.slice(0, 12).join(', ')}${open.length > 12 ? ' …' : ''}`,
      );
    }

    // The snapshot sums the frozen months, so rounding cannot drift from what
    // the operator saw on the monthly tabs.
    const monthly = await this.prisma.monthlyClosing.findMany({
      where: { branchId, month: { in: months } },
    });
    const add = (pick: (m: (typeof monthly)[number]) => unknown) =>
      round2(monthly.reduce((acc, m) => acc + Number(pick(m) ?? 0), 0));
    const expenseLines = new Map<string, number>();
    for (const m of monthly) {
      for (const l of JSON.parse(m.snapshotExpenseLines) as {
        category: string;
        amount: number;
      }[]) {
        expenseLines.set(
          l.category,
          round2((expenseLines.get(l.category) ?? 0) + l.amount),
        );
      }
    }
    const cash = await this.prisma.cashClosing.aggregate({
      where: {
        branchId,
        businessDate: { gte: dayStart(from), lte: dayStart(to) },
      },
      _sum: { cashSales: true, cashMovements: true, cashExpenses: true },
    });

    return this.prisma.$transaction(async (tx) => {
      const closing = await tx.yearlyClosing.create({
        data: {
          branchId,
          year,
          snapshotOrders: monthly.reduce((a, m) => a + m.snapshotOrders, 0),
          snapshotGross: add((m) => m.snapshotGross),
          snapshotTax: add((m) => m.snapshotTax),
          snapshotRefunds: add((m) => m.snapshotRefunds),
          snapshotNetSales: add((m) => m.snapshotNetSales),
          snapshotExpenses: add((m) => m.snapshotExpenses),
          snapshotPayroll: add((m) => m.snapshotPayroll),
          snapshotNetProfit: add((m) => m.snapshotNetProfit),
          snapshotExpenseLines: JSON.stringify(
            [...expenseLines.entries()]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([category, amount]) => ({ category, amount })),
          ),
          snapshotCashSales: round2(Number(cash._sum.cashSales ?? 0)),
          snapshotCashMovements: round2(Number(cash._sum.cashMovements ?? 0)),
          closedById: userId,
          note,
          windowFrom: dayStart(from),
          windowTo: dayStart(to),
        },
      });
      await this.mydata.recordYearlyClosing(tx, branchId, year, from);
      return closing;
    });
  }

  listYearlyClosings(branchId: string) {
    return this.prisma.yearlyClosing.findMany({
      where: { branchId },
      orderBy: { year: 'desc' },
      take: 10,
    });
  }

  /** The frozen fiscal year, re-rendered like the P&L tab. */
  async yearlySnapshot(branchId: string, year: string) {
    const row = await this.prisma.yearlyClosing.findUnique({
      where: { branchId_year: { branchId, year } },
    });
    if (!row) return null;
    return {
      year: row.year,
      windowFrom: row.windowFrom,
      windowTo: row.windowTo,
      closedAt: row.closedAt,
      note: row.note,
      orders: row.snapshotOrders,
      grossCollected: Number(row.snapshotGross),
      taxCollected: Number(row.snapshotTax),
      refunds: Number(row.snapshotRefunds),
      netSales: Number(row.snapshotNetSales),
      expenses: JSON.parse(row.snapshotExpenseLines) as {
        category: string;
        amount: number;
      }[],
      totalExpenses: Number(row.snapshotExpenses),
      payrollCost: Number(row.snapshotPayroll),
      netProfit: Number(row.snapshotNetProfit),
      cashSales: Number(row.snapshotCashSales),
      cashMovements: Number(row.snapshotCashMovements),
    };
  }

  // --- Reports -------------------------------------------------------------

  /** Profit & loss for a period (cash-basis on bills paid in the period). */
  async profitAndLoss(branchId: string, from: string, to: string) {
    const f = dayStart(from); // date columns (expenses, payroll periods)
    const t = dayAfter(to);
    const range = zonedRange(from, to, await this.time.tzForBranch(branchId));
    const [orders, refunds, expenses, runs] = await Promise.all([
      this.prisma.order.aggregate({
        where: { branchId, status: 'PAID', billedAt: range },
        _sum: { totalAmount: true, tipAmount: true, taxAmount: true },
        _count: { _all: true },
      }),
      this.prisma.refund.aggregate({
        where: { createdAt: range, order: { branchId } },
        _sum: { amount: true },
      }),
      this.prisma.expense.groupBy({
        by: ['category'],
        where: { branchId, spentOn: { gte: f, lt: t } },
        _sum: { amount: true },
        orderBy: { category: 'asc' },
      }),
      this.prisma.payrollRun.findMany({
        where: {
          branchId,
          // A run disappears from the P&L the moment it is paid if only
          // FINALIZED is selected. Approved runs stay a cost after payment.
          status: { in: ['FINALIZED', 'PAID'] },
          periodEnd: { gte: f, lt: t },
        },
        include: { lines: true },
      }),
    ]);

    // Tips belong to staff, not the restaurant, so they are excluded from
    // revenue (and from payroll cost below).
    const collected =
      Number(orders._sum.totalAmount ?? 0) - Number(orders._sum.tipAmount ?? 0);
    const tax = Number(orders._sum.taxAmount ?? 0);
    const refunded = Number(refunds._sum.amount ?? 0);
    const netSales = round2(collected - tax - refunded);
    const expenseRows = expenses.map((e) => ({
      category: e.category,
      amount: round2(Number(e._sum.amount ?? 0)),
    }));
    const totalExpenses = round2(expenseRows.reduce((s, e) => s + e.amount, 0));
    const payrollCost = round2(
      runs
        .flatMap((r) => r.lines)
        .reduce(
          // netPay is the authoritative figure after approved allowances,
          // bonus, late/absence and other deductions. Tips are staff money,
          // already excluded from revenue above, so exclude them here too.
          (s, l) => s + Number(l.netPay) - Number(l.tipShare),
          0,
        ),
    );
    return {
      from,
      to,
      orders: orders._count._all,
      grossCollected: round2(collected),
      taxCollected: round2(tax),
      refunds: round2(refunded),
      netSales,
      expenses: expenseRows,
      totalExpenses,
      payrollCost,
      netProfit: round2(netSales - totalExpenses - payrollCost),
    };
  }

  async gstReport(branchId: string, from: string, to: string) {
    const range = zonedRange(from, to, await this.time.tzForBranch(branchId));
    const [orders, refunds] = await Promise.all([
      this.prisma.order.findMany({
        where: { branchId, status: 'PAID', billedAt: range },
        select: {
          id: true,
          totalAmount: true,
          subtotal: true,
          discountAmount: true,
          loyaltyDiscountAmount: true,
          items: { select: { lineTotal: true, taxRateSnapshot: true } },
        },
      }),
      this.prisma.refund.groupBy({
        by: ['orderId'],
        where: { createdAt: range, order: { branchId } },
        _sum: { amount: true },
      }),
    ]);
    const refunded = new Map(
      refunds.map((r) => [r.orderId, Number(r._sum.amount ?? 0)]),
    );
    const lines = orders.flatMap((o) => {
      const subtotal = Number(o.subtotal);
      const charged =
        subtotal - Number(o.discountAmount) - Number(o.loyaltyDiscountAmount);
      // A refund reverses the taxable sale for GST purposes just as it does
      // for P&L. Prorate every line by how much of this bill was refunded.
      const refundRatio = Math.min(
        1,
        (refunded.get(o.id) ?? 0) / Math.max(Number(o.totalAmount), 0.01),
      );
      const factor =
        (subtotal > 0 ? Math.max(0, charged) / subtotal : 1) *
        (1 - refundRatio);
      return o.items.map((i) => ({
        lineTotal: Number(i.lineTotal),
        taxRatePercent: Number(i.taxRateSnapshot),
        factor,
      }));
    });
    return { from, to, orders: orders.length, ...gstSummary(lines) };
  }

  /** Cross-branch snapshot for the whole restaurant. */
  async branchOverview(restaurantId: string, from: string, to: string) {
    const range = zonedRange(
      from,
      to,
      await this.time.tzForRestaurant(restaurantId),
    );
    const branches = await this.prisma.branch.findMany({
      where: { restaurantId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return Promise.all(
      branches.map(async (b) => {
        const [sales, open, ingredients] = await Promise.all([
          this.prisma.order.aggregate({
            where: {
              branchId: b.id,
              status: 'PAID',
              billedAt: range,
            },
            _sum: { totalAmount: true },
            _count: { _all: true },
          }),
          this.prisma.order.count({
            where: { branchId: b.id, status: 'OPEN' },
          }),
          this.prisma.ingredient.findMany({
            where: { branchId: b.id },
            select: {
              currentStock: true,
              reorderLevel: true,
              costPerUnit: true,
            },
          }),
        ]);
        return {
          branchId: b.id,
          name: b.name,
          orders: sales._count._all,
          sales: round2(Number(sales._sum.totalAmount ?? 0)),
          openOrders: open,
          lowStockItems: ingredients.filter(
            (i) =>
              Number(i.reorderLevel) > 0 &&
              Number(i.currentStock) <= Number(i.reorderLevel),
          ).length,
          inventoryValue: round2(
            ingredients.reduce(
              (s, i) => s + Number(i.currentStock) * Number(i.costPerUnit),
              0,
            ),
          ),
        };
      }),
    );
  }
}
