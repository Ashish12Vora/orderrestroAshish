// Greece myDATA: turns every paid sale and refund of a Greek (GR) branch into a retail document and reports it
// to AADE in the background. Implemented, NOT certified and never run against AADE: see docs/mydata.md.
// A sale is never blocked by myDATA: a document that cannot be built is stored as REJECTED with the reason,
// so the gap is visible in Settings instead of stopping the till.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MYDATA_BASE,
  TYPE_CREDIT,
  TYPE_SALE,
  buildDetails,
  invoiceXml,
  parseResponse,
  parseVatCategories,
  retryDelayMs,
  type MydataEnvironment,
  type MydataResult,
} from './mydata.domain';

type Tx = Prisma.TransactionClient;
const BATCH = 50;
const MAX_ATTEMPTS = 20;

export type MydataSender = (
  env: MydataEnvironment,
  creds: { userId: string; key: string },
  xml: string,
) => Promise<MydataResult>;

/** Sends one document to AADE's SendInvoices. Never follows redirects, so the key cannot be forwarded. */
export const sendToAade: MydataSender = async (env, creds, xml) => {
  let res: Response;
  try {
    res = await fetch(`${MYDATA_BASE[env]}/SendInvoices`, {
      method: 'POST',
      headers: {
        'aade-user-id': creds.userId,
        'Ocp-Apim-Subscription-Key': creds.key,
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: xml,
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { state: 'RETRY', errorText: 'AADE could not be reached.' };
  }
  return parseResponse(res.status, await res.text());
};

@Injectable()
export class MydataService {
  private readonly logger = new Logger(MydataService.name);
  private sending = false;
  /** Replaced in tests so no network is needed. */
  sender: MydataSender = sendToAade;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  // The subscription key is encrypted at rest (AES-256-GCM) and never returned.
  private get key(): Buffer {
    const material =
      this.config.get<string>('MYDATA_KEY') ??
      this.config.getOrThrow<string>('JWT_SECRET');
    return createHash('sha256').update(`mydata:${material}`).digest();
  }
  private seal(plain: string, aad: string): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    c.setAAD(Buffer.from(aad));
    const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  }
  private open(blob: Uint8Array, aad: string): string {
    const b = Buffer.from(blob);
    const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12));
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString(
      'utf8',
    );
  }

  private async branchOrThrow(restaurantId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      include: { restaurant: true },
    });
    if (!branch) throw new NotFoundException('Branch not found');
    return branch;
  }

  /** The Greek VAT number: nine digits, with an optional EL / GR prefix removed. */
  static vatNumber(taxId: string | null): string {
    return (taxId ?? '')
      .trim()
      .toUpperCase()
      .replace(/^(EL|GR)/, '')
      .replace(/\s+/g, '');
  }

  private problems(
    branch: {
      country: string;
      taxId: string | null;
      restaurant: { legalName: string | null; name: string };
    },
    s: {
      aadeUserId: string | null;
      subscriptionKeyEncrypted: Uint8Array | null;
    } | null,
  ): string[] {
    const out: string[] = [];
    if (branch.country !== 'GR')
      out.push('Set the branch country to Greece (GR).');
    if (!/^\d{9}$/.test(MydataService.vatNumber(branch.taxId)))
      out.push(
        'Enter the branch VAT number (AFM, 9 digits) in branch tax settings.',
      );
    if (!(branch.restaurant.legalName ?? branch.restaurant.name).trim())
      out.push('Set the restaurant legal name.');
    if (!s?.aadeUserId) out.push('Enter your myDATA user id.');
    if (!s?.subscriptionKeyEncrypted)
      out.push('Enter your myDATA subscription key.');
    return out;
  }

  async getSettings(restaurantId: string, branchId: string) {
    const branch = await this.branchOrThrow(restaurantId, branchId);
    const s = await this.prisma.mydataSettings.findUnique({
      where: { branchId },
    });
    const grouped = await this.prisma.mydataRecord.groupBy({
      by: ['status'],
      where: { branchId },
      _count: { _all: true },
    });
    return {
      enabled: s?.enabled ?? false,
      environment: s?.environment ?? 'TEST',
      aadeUserId: s?.aadeUserId ?? '',
      hasSubscriptionKey: !!s?.subscriptionKeyEncrypted,
      seriesPrefix: s?.seriesPrefix ?? 'A',
      nextNumber: s?.nextNumber ?? 1,
      establishment: s?.establishment ?? 0,
      vatCategories: parseVatCategories(s?.vatCategories ?? null),
      problems: this.problems(branch, s),
      counts: Object.fromEntries(grouped.map((g) => [g.status, g._count._all])),
      status: 'implemented-not-certified',
    };
  }

  async saveSettings(
    restaurantId: string,
    userId: string,
    branchId: string,
    dto: {
      enabled: boolean;
      environment: MydataEnvironment;
      aadeUserId: string;
      subscriptionKey?: string;
      seriesPrefix: string;
      establishment: number;
      vatCategories: Record<string, number>;
    },
  ) {
    const branch = await this.branchOrThrow(restaurantId, branchId);
    const prefix = dto.seriesPrefix.trim();
    if (!/^[A-Za-z0-9-]{1,12}$/.test(prefix))
      throw new BadRequestException(
        'The series may use letters, digits and "-" (at most 12 characters).',
      );
    let categories: Record<string, number>;
    try {
      categories = parseVatCategories(dto.vatCategories);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const existing = await this.prisma.mydataSettings.findUnique({
      where: { branchId },
    });
    const key = dto.subscriptionKey?.trim();
    const next = {
      aadeUserId: dto.aadeUserId.trim() || null,
      subscriptionKeyEncrypted: key
        ? new Uint8Array(this.seal(key, branchId))
        : (existing?.subscriptionKeyEncrypted ?? null),
    };
    if (dto.enabled) {
      const problems = this.problems(branch, next);
      if (problems.length) throw new BadRequestException(problems.join(' '));
    }
    if (existing && existing.seriesPrefix !== prefix) {
      const used = await this.prisma.mydataRecord.count({
        where: { branchId },
      });
      if (used > 0)
        throw new ConflictException(
          'The series cannot change once documents exist; it would restart the numbering.',
        );
    }
    const data = {
      enabled: dto.enabled,
      environment: dto.environment,
      seriesPrefix: prefix,
      establishment: dto.establishment,
      vatCategories: categories as Prisma.InputJsonValue,
      ...next,
      subscriptionKeyEncrypted: next.subscriptionKeyEncrypted
        ? new Uint8Array(next.subscriptionKeyEncrypted)
        : null,
    };
    if (existing)
      await this.prisma.mydataSettings.update({ where: { branchId }, data });
    else
      await this.prisma.mydataSettings.create({ data: { branchId, ...data } });
    await this.audit.record({
      userId,
      action: 'mydata.settings_changed',
      entity: 'Branch',
      entityId: branchId,
      metadata: {
        enabled: dto.enabled,
        environment: dto.environment,
        seriesPrefix: prefix,
        keyChanged: !!key,
      },
    });
    return this.getSettings(restaurantId, branchId);
  }

  // ---- documents, created inside the checkout / refund transaction ----
  private cents = (v: Prisma.Decimal | number) => Math.round(Number(v) * 100);

  /** Taxable base of a sale: tips and loyalty tender are outside it. */
  private taxableCents(o: {
    subtotal: Prisma.Decimal | number;
    discountAmount: Prisma.Decimal | number;
    deliveryFee: Prisma.Decimal | number;
    serviceChargeAmount?: Prisma.Decimal | number | null;
  }) {
    return this.cents(
      Math.round(
        (Number(o.subtotal) -
          Number(o.discountAmount) +
          Number(o.deliveryFee) +
          Number(o.serviceChargeAmount ?? 0)) *
          100,
      ) / 100,
    );
  }

  private today(timezone: string, now: Date) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  }

  private async load(tx: Tx, orderId: string) {
    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        items: true,
        payments: true,
        branch: { include: { restaurant: true, mydataSettings: true } },
      },
    });
  }

  private async create(
    tx: Tx,
    order: Awaited<ReturnType<MydataService['load']>>,
    kind: {
      type: typeof TYPE_SALE | typeof TYPE_CREDIT;
      refundId?: string;
      targetCents: number;
      mark?: string;
    },
  ) {
    const s = order.branch.mydataSettings!;
    const sale = kind.type === TYPE_SALE;
    const bumped = await tx.mydataSettings.update({
      where: { branchId: s.branchId },
      data: sale
        ? { nextNumber: { increment: 1 } }
        : { nextRefundNumber: { increment: 1 } },
    });
    const number = (sale ? bumped.nextNumber : bumped.nextRefundNumber) - 1;
    const series = sale ? s.seriesPrefix : `${s.seriesPrefix}R`;
    const issueDate = this.today(order.branch.restaurant.timezone, new Date());
    const currency = order.branch.restaurant.currency;
    const base = {
      restaurantId: order.branch.restaurantId,
      branchId: order.branchId,
      environment: s.environment,
      invoiceType: kind.type,
      series,
      number,
      issueDate,
      currency,
      orderId: order.id,
      refundId: kind.refundId ?? null,
    };
    try {
      const lines = [
        ...order.items.map((i) => ({
          grossCents: this.cents(i.lineTotal),
          ratePercent: Number(i.taxRateSnapshot),
        })),
        ...(Number(order.serviceChargeAmount) > 0
          ? [
              {
                grossCents: this.cents(order.serviceChargeAmount),
                ratePercent: Number(order.items[0]?.taxRateSnapshot ?? 0),
              },
            ]
          : []),
      ];
      const b = buildDetails(
        lines,
        kind.targetCents,
        parseVatCategories(s.vatCategories),
      );
      const biggest = [...order.payments].sort(
        (a, c) => Number(c.amount) - Number(a.amount),
      )[0];
      const xml = invoiceXml({
        vatNumber: MydataService.vatNumber(order.branch.taxId),
        country: 'GR',
        establishment: s.establishment,
        series,
        number,
        issueDate,
        invoiceType: kind.type,
        currency,
        paymentType: biggest?.method === 'CASH' || !biggest ? 3 : 5,
        details: b.details,
        correlatedMark: kind.mark,
      });
      return tx.mydataRecord.create({
        data: {
          ...base,
          totalCents: b.totalCents,
          taxTotalCents: b.vatTotalCents,
          xml,
        },
      });
    } catch (e) {
      this.logger.warn(
        `myDATA document for order ${order.orderNumber} not built: ${(e as Error).message}`,
      );
      return tx.mydataRecord.create({
        data: {
          ...base,
          totalCents: kind.targetCents,
          taxTotalCents: 0,
          xml: '',
          status: 'REJECTED',
          errorText: (e as Error).message,
        },
      });
    }
  }

  /** Records a fully paid sale as a retail receipt (11.1). No-op unless the branch is Greek and myDATA is on. */
  async recordPaidOrder(tx: Tx, orderId: string) {
    const order = await this.load(tx, orderId);
    const s = order.branch.mydataSettings;
    if (!s?.enabled || order.branch.country !== 'GR') return null;
    const dup = await tx.mydataRecord.findFirst({
      where: { orderId, invoiceType: TYPE_SALE, environment: s.environment },
    });
    if (dup) return dup;
    return this.create(tx, order, {
      type: TYPE_SALE,
      targetCents: this.taxableCents(order),
    });
  }

  /** Records a refund as a retail credit note (11.4) correlated to the original receipt's mark. */
  async recordRefund(
    tx: Tx,
    orderId: string,
    refundId: string,
    amount: Prisma.Decimal | number,
  ) {
    const order = await this.load(tx, orderId);
    const s = order.branch.mydataSettings;
    if (!s?.enabled || order.branch.country !== 'GR') return null;
    const dup = await tx.mydataRecord.findFirst({
      where: { refundId, invoiceType: TYPE_CREDIT, environment: s.environment },
    });
    if (dup) return dup;
    const original = await tx.mydataRecord.findFirst({
      where: { orderId, invoiceType: TYPE_SALE, environment: s.environment },
    });
    if (!original) {
      this.logger.warn(
        `Refund ${refundId}: order ${order.orderNumber} has no myDATA receipt to credit.`,
      );
      return null;
    }
    const share = Math.min(
      1,
      Number(amount) /
        Math.max(
          0.01,
          Number(order.totalAmount) - Number(order.loyaltyDiscountAmount),
        ),
    );
    return this.create(tx, order, {
      type: TYPE_CREDIT,
      refundId,
      targetCents: -Math.round(this.taxableCents(order) * share),
      // The mark is only known once AADE accepted the original; a credit note is held until then.
      mark: original.mark ?? undefined,
    });
  }

  async ordersWithRecords(
    orderIds: string[],
    tx: Tx = this.prisma,
  ): Promise<string[]> {
    const rows = await tx.mydataRecord.findMany({
      where: { orderId: { in: orderIds } },
      select: { orderId: true },
      distinct: ['orderId'],
    });
    return rows.map((r) => r.orderId!).filter(Boolean);
  }

  /** The QR AADE returned for this sale, for the receipt, or null. */
  async qrForOrder(orderId: string) {
    const r = await this.prisma.mydataRecord.findFirst({
      where: {
        orderId,
        invoiceType: TYPE_SALE,
        status: 'ACCEPTED',
        qrUrl: { not: null },
      },
    });
    return r?.qrUrl
      ? { url: r.qrUrl, mark: r.mark, invoiceNumber: `${r.series}-${r.number}` }
      : null;
  }

  async records(restaurantId: string, branchId: string, take = 50, skip = 0) {
    await this.branchOrThrow(restaurantId, branchId);
    const where = { restaurantId, branchId };
    const [items, total] = await Promise.all([
      this.prisma.mydataRecord.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(200, Math.max(1, take)),
        skip: Math.max(0, skip),
        select: {
          id: true,
          invoiceType: true,
          series: true,
          number: true,
          issueDate: true,
          totalCents: true,
          taxTotalCents: true,
          currency: true,
          status: true,
          attempts: true,
          mark: true,
          qrUrl: true,
          errorCode: true,
          errorText: true,
          submittedAt: true,
          environment: true,
        },
      }),
      this.prisma.mydataRecord.count({ where }),
    ]);
    return { items, total };
  }

  // ---- reporting to AADE ----
  @Cron(CronExpression.EVERY_MINUTE)
  async tick() {
    try {
      await this.submitAll();
    } catch (e) {
      this.logger.error(
        `myDATA submission run failed: ${(e as Error).message}`,
      );
    }
  }

  async submitAll(branchId?: string): Promise<number> {
    if (this.sending) return 0;
    this.sending = true;
    try {
      const due = await this.prisma.mydataRecord.findMany({
        where: {
          status: { in: ['PENDING', 'ERROR'] },
          nextAttemptAt: { lte: new Date() },
          xml: { not: '' },
          ...(branchId ? { branchId } : {}),
        },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      });
      let sent = 0;
      for (const r of due) if (await this.submit(r.id)) sent += 1;
      return sent;
    } finally {
      this.sending = false;
    }
  }

  private async submit(id: string): Promise<boolean> {
    const r = await this.prisma.mydataRecord.findUnique({ where: { id } });
    if (!r || !['PENDING', 'ERROR'].includes(r.status)) return false;
    const s = await this.prisma.mydataSettings.findUnique({
      where: { branchId: r.branchId },
    });
    if (!s?.aadeUserId || !s.subscriptionKeyEncrypted) return false;
    let xml = r.xml;
    if (
      r.invoiceType === TYPE_CREDIT &&
      !xml.includes('<correlatedInvoices>')
    ) {
      // Fill in the original receipt's mark now that AADE has accepted it.
      const original = await this.prisma.mydataRecord.findFirst({
        where: {
          orderId: r.orderId,
          invoiceType: TYPE_SALE,
          environment: r.environment,
        },
      });
      if (!original?.mark) {
        await this.prisma.mydataRecord.update({
          where: { id },
          data: { nextAttemptAt: new Date(Date.now() + 60_000) },
        });
        return false;
      }
      xml = xml.replace(
        '</invoiceHeader>',
        `<correlatedInvoices>${original.mark}</correlatedInvoices></invoiceHeader>`,
      );
    }
    const result = await this.sender(
      r.environment,
      {
        userId: s.aadeUserId,
        key: this.open(s.subscriptionKeyEncrypted, r.branchId),
      },
      xml,
    );
    const attempts = r.attempts + 1;
    if (result.state === 'ACCEPTED') {
      await this.prisma.mydataRecord.update({
        where: { id },
        data: {
          status: 'ACCEPTED',
          attempts,
          uid: result.uid,
          mark: result.mark,
          qrUrl: result.qrUrl ?? null,
          errorCode: null,
          errorText: null,
          submittedAt: new Date(),
        },
      });
      return true;
    }
    await this.prisma.mydataRecord.update({
      where: { id },
      data:
        result.state === 'REJECTED' || attempts >= MAX_ATTEMPTS
          ? {
              status: 'REJECTED',
              attempts,
              errorCode: result.errorCode,
              errorText: result.errorText,
            }
          : {
              status: 'ERROR',
              attempts,
              errorCode: result.errorCode,
              errorText: result.errorText,
              nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts)),
            },
    });
    return false;
  }

  async sendNow(restaurantId: string, branchId: string) {
    await this.branchOrThrow(restaurantId, branchId);
    await this.prisma.mydataRecord.updateMany({
      where: { branchId, status: { in: ['PENDING', 'ERROR'] } },
      data: { nextAttemptAt: new Date() },
    });
    return { sent: await this.submitAll(branchId) };
  }

  async exportXml(restaurantId: string, branchId: string) {
    await this.branchOrThrow(restaurantId, branchId);
    const rows = await this.prisma.mydataRecord.findMany({
      where: { restaurantId, branchId, xml: { not: '' } },
      orderBy: { createdAt: 'asc' },
      select: { xml: true, series: true, number: true },
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<documents>\n${rows
      .map(
        (r) =>
          `<!-- ${r.series}-${r.number} -->\n${r.xml.replace(/^<\?xml[^>]*\?>/, '')}`,
      )
      .join('\n')}\n</documents>\n`;
  }
}
